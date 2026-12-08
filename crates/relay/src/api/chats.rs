use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use evo_pet_protocol::{ChatMessage, Sender};
use serde::{Deserialize, Serialize};
use sqlx::Row;

use crate::auth::Caller;
use crate::error::{ApiError, ApiResult};
use crate::hub::Event;
use crate::push::PushJob;
use crate::store::{self, bump_seq, NewDelivery, StoredMessage};
use crate::util::{now_ms, parse_rfc3339, rfc3339};
use crate::validate::{parse_json, typed};
use crate::AppState;

#[derive(Serialize)]
pub struct Posted {
    seq: i64,
    message: ChatMessage,
}

pub async fn post_message(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<(StatusCode, Json<Posted>)> {
    let message: ChatMessage = typed(&s.validators.chat_message, parse_json(&bytes)?)?;
    if parse_rfc3339(&message.sent_at).is_none() {
        return Err(ApiError::invalid("/sent_at: not an RFC 3339 date-time"));
    }
    let owner = caller.owner();
    let sender = caller.source_id();
    let expected = if sender.is_some() {
        Sender::Source
    } else {
        Sender::Owner
    };
    if message.from != expected {
        return Err(ApiError::invalid(match expected {
            Sender::Source => "/from: a source or CLI token sends from \"source\"",
            Sender::Owner => "/from: a device token sends from \"owner\"",
        }));
    }
    let now = now_ms();
    let mut tx = s.db.begin().await?;
    let seq = bump_seq(&mut tx, owner).await?;
    let chat = sqlx::query(
        "SELECT c.source_id, s.name, s.inbound_url FROM chats c \
         LEFT JOIN sources s ON s.id = c.source_id WHERE c.owner_id = $1 AND c.id = $2",
    )
    .bind(owner)
    .bind(&message.chat)
    .fetch_optional(&mut *tx)
    .await?;
    let (source_id, source_name, inbound_url) = match (chat, sender) {
        (Some(row), _) => {
            let source_id: String = row.try_get("source_id")?;
            if sender.is_some_and(|s| s != source_id) {
                return Err(ApiError::Conflict(format!(
                    "chat {} belongs to another source",
                    message.chat
                )));
            }
            let name: Option<String> = row.try_get("name")?;
            let inbound: Option<String> = row.try_get("inbound_url")?;
            (source_id, name, inbound)
        }
        (None, Some(source)) => {
            sqlx::query(
                "INSERT INTO chats (owner_id, id, source_id, created_at) VALUES ($1, $2, $3, $4)",
            )
            .bind(owner)
            .bind(&message.chat)
            .bind(source)
            .bind(now)
            .execute(&mut *tx)
            .await?;
            let row = sqlx::query("SELECT name, inbound_url FROM sources WHERE id = $1")
                .bind(source)
                .fetch_one(&mut *tx)
                .await?;
            (
                source.to_string(),
                row.try_get("name")?,
                row.try_get("inbound_url")?,
            )
        }
        (None, None) => {
            return Err(ApiError::NotFound(format!("no chat {}", message.chat)));
        }
    };
    let existing =
        sqlx::query("SELECT seq, data FROM messages WHERE owner_id = $1 AND chat = $2 AND id = $3")
            .bind(owner)
            .bind(&message.chat)
            .bind(&message.id)
            .fetch_optional(&mut *tx)
            .await?;
    if let Some(row) = existing {
        let data: String = row.try_get("data")?;
        let stored: ChatMessage = serde_json::from_str(&data)
            .map_err(|e| ApiError::Internal(anyhow::anyhow!("corrupt message: {e}")))?;
        if stored != message {
            return Err(ApiError::Conflict(format!(
                "message {} exists with other content",
                message.id
            )));
        }
        return Ok((
            StatusCode::OK,
            Json(Posted {
                seq: row.try_get("seq")?,
                message: stored,
            }),
        ));
    }
    let data = serde_json::to_string(&message).expect("serializable");
    sqlx::query(
        "INSERT INTO messages (owner_id, chat, id, seq, data, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(owner)
    .bind(&message.chat)
    .bind(&message.id)
    .bind(seq)
    .bind(&data)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    let deliver = message.from == Sender::Owner && inbound_url.is_some();
    if let (true, Some(url)) = (deliver, &inbound_url) {
        store::enqueue_delivery(
            &mut tx,
            NewDelivery {
                owner_id: owner,
                source_id: &source_id,
                event: "message",
                note_key: None,
                url,
                body: data,
                seq,
            },
        )
        .await?;
    }
    tx.commit().await?;
    if deliver {
        s.wake_deliveries.notify_one();
    }
    s.hub.publish(
        owner,
        Event::Message {
            seq,
            source_id: source_id.clone(),
            message: message.clone(),
        },
    );
    if message.from == Sender::Source {
        s.push.send(PushJob::Message {
            owner_id: owner.to_string(),
            message: message.clone(),
            source_name,
        });
    }
    Ok((StatusCode::CREATED, Json(Posted { seq, message })))
}

#[derive(Serialize)]
pub struct Chat {
    id: String,
    source: store::SourceRef,
    created_at: String,
}

pub async fn list_chats(State(s): State<AppState>, caller: Caller) -> ApiResult<Json<Vec<Chat>>> {
    let owner = caller.owner_level()?;
    let rows = sqlx::query(
        "SELECT c.id, c.source_id, s.name, c.created_at FROM chats c \
         LEFT JOIN sources s ON s.id = c.source_id WHERE c.owner_id = $1 ORDER BY c.created_at, c.id",
    )
    .bind(owner)
    .fetch_all(&s.db)
    .await?;
    let chats = rows
        .iter()
        .map(|r| {
            let name: Option<String> = r.try_get("name")?;
            Ok(Chat {
                id: r.try_get("id")?,
                source: store::SourceRef {
                    id: r.try_get("source_id")?,
                    name: name.unwrap_or_default(),
                },
                created_at: rfc3339(r.try_get("created_at")?),
            })
        })
        .collect::<ApiResult<Vec<_>>>()?;
    Ok(Json(chats))
}

#[derive(Deserialize)]
pub struct MessagesQuery {
    #[serde(default)]
    since: i64,
    #[serde(default)]
    limit: Option<i64>,
}

pub async fn list_messages(
    State(s): State<AppState>,
    caller: Caller,
    Path(chat): Path<String>,
    Query(q): Query<MessagesQuery>,
) -> ApiResult<Json<Vec<StoredMessage>>> {
    let owner = caller.owner();
    if let Caller::Source { source, .. } = &caller {
        let row = sqlx::query("SELECT source_id FROM chats WHERE owner_id = $1 AND id = $2")
            .bind(owner)
            .bind(&chat)
            .fetch_optional(&s.db)
            .await?;
        let owns = match row {
            Some(r) => r.try_get::<String, _>("source_id")? == *source,
            None => false,
        };
        if !owns {
            return Err(ApiError::NotFound(format!("no chat {chat}")));
        }
    }
    let limit = q.limit.unwrap_or(200).clamp(1, 1000);
    Ok(Json(
        store::messages_since(&s.db, owner, Some(&chat), q.since, limit).await?,
    ))
}
