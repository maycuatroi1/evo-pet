use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Query, State};
use axum::http::request::Parts;
use axum::response::Response;
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use tokio::sync::broadcast::error::RecvError;

use crate::auth::{self, Caller};
use crate::error::{ApiError, ApiResult};
use crate::hub::Event;
use crate::store;
use crate::util::now_ms;
use crate::AppState;

const PING_EVERY: Duration = Duration::from_secs(25);
const BACKLOG_MESSAGES: i64 = 1000;

#[derive(Deserialize)]
pub struct WsQuery {
    #[serde(default)]
    token: Option<String>,
    #[serde(default)]
    since: i64,
}

pub async fn connect(
    State(s): State<AppState>,
    Query(q): Query<WsQuery>,
    parts: Parts,
    upgrade: WebSocketUpgrade,
) -> ApiResult<Response> {
    let token = auth::bearer(&parts)
        .map(str::to_string)
        .or(q.token)
        .ok_or(ApiError::Unauthorized)?;
    let caller = auth::resolve(&s.db, &token).await?;
    caller.owner_level()?;
    Ok(upgrade.on_upgrade(move |socket| async move {
        if let Err(e) = session(s, caller, q.since, socket).await {
            tracing::debug!(error = %e, "websocket session ended");
        }
    }))
}

fn text(event: &Event) -> Message {
    Message::Text(serde_json::to_string(event).expect("serializable").into())
}

async fn touch(s: &AppState, caller: &Caller) {
    if let Caller::Device { device, .. } = caller {
        let _ = sqlx::query("UPDATE devices SET last_seen_at = $1 WHERE id = $2")
            .bind(now_ms())
            .bind(device)
            .execute(&s.db)
            .await;
    }
}

async fn session(s: AppState, caller: Caller, since: i64, socket: WebSocket) -> anyhow::Result<()> {
    let owner = caller.owner().to_string();
    let mut events = s.hub.subscribe(&owner);
    touch(&s, &caller).await;
    let (mut tx, mut rx) = socket.split();

    let mut sent = since;
    let mut backlog: Vec<Event> = store::notes_since(&s.db, &owner, since, since > 0)
        .await?
        .into_iter()
        .map(|row| Event::Note {
            seq: row.seq,
            note: Box::new(row.view()),
        })
        .collect();
    if since > 0 {
        backlog.extend(
            store::messages_since(&s.db, &owner, None, since, BACKLOG_MESSAGES)
                .await?
                .into_iter()
                .map(|m| Event::Message {
                    seq: m.seq,
                    source_id: m.source_id,
                    message: m.message,
                }),
        );
    }
    backlog.sort_by_key(Event::seq);
    for event in &backlog {
        tx.send(text(event)).await?;
        sent = sent.max(event.seq());
    }
    let replayed = sent;
    let current = sqlx::query_scalar::<_, i64>("SELECT seq FROM owners WHERE id = $1")
        .bind(&owner)
        .fetch_one(&s.db)
        .await?;
    tx.send(text(&Event::Ready {
        seq: current.max(sent),
    }))
    .await?;

    let mut ping = tokio::time::interval(PING_EVERY);
    ping.tick().await;
    loop {
        tokio::select! {
            event = events.recv() => match event {
                Ok(event) => {
                    if event.seq() > replayed {
                        tx.send(text(&event)).await?;
                    }
                }
                Err(RecvError::Lagged(_)) => {
                    tx.send(Message::Close(None)).await?;
                    break;
                }
                Err(RecvError::Closed) => break,
            },
            incoming = rx.next() => match incoming {
                Some(Ok(Message::Close(_))) | None => break,
                Some(Ok(_)) => {}
                Some(Err(e)) => return Err(e.into()),
            },
            _ = ping.tick() => {
                tx.send(Message::Ping(Default::default())).await?;
                touch(&s, &caller).await;
            }
        }
    }
    Ok(())
}
