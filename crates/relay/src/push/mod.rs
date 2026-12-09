pub mod apns;
pub mod fcm;
pub mod live;
pub mod payload;

use std::sync::Arc;

use anyhow::Result;
use evo_pet_protocol::{ChatMessage, Kind};
use sqlx::{AnyPool, Row};
use tokio::sync::mpsc::{self, UnboundedReceiver, UnboundedSender};
use tokio::task::JoinHandle;

use crate::config::Config;
use crate::store::{NoteView, ANSWERED, CLOSED, DONE, OPEN};
use crate::util::now_ms;
use crate::AppState;
use apns::{Apns, PushType};
use fcm::Fcm;
use live::{Batcher, LiveEvent, LiveSend, LiveUpdate};

#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    Sent,
    Unregistered,
    Failed(String),
}

#[derive(Clone, Debug)]
pub enum PushJob {
    Note {
        owner_id: String,
        view: Box<NoteView>,
        created: bool,
        alert: bool,
    },
    Message {
        owner_id: String,
        message: ChatMessage,
        source_name: Option<String>,
    },
}

#[derive(Clone, Default)]
pub struct Push {
    tx: Option<UnboundedSender<PushJob>>,
}

impl Push {
    pub fn send(&self, job: PushJob) {
        if let Some(tx) = &self.tx {
            let _ = tx.send(job);
        }
    }

    pub fn channel(config: &Config) -> Result<(Self, Option<Dispatcher>)> {
        let apns = config
            .apns
            .clone()
            .map(Apns::new)
            .transpose()?
            .map(Arc::new);
        let fcm = config.fcm.clone().map(Fcm::new).transpose()?.map(Arc::new);
        if apns.is_none() && fcm.is_none() {
            return Ok((Self::default(), None));
        }
        let (tx, rx) = mpsc::unbounded_channel();
        Ok((
            Self { tx: Some(tx) },
            Some(Dispatcher {
                rx,
                apns,
                fcm,
                interval: config.live_activity_interval,
                high_interval: config.live_activity_high_priority_interval,
            }),
        ))
    }
}

pub struct Dispatcher {
    rx: UnboundedReceiver<PushJob>,
    apns: Option<Arc<Apns>>,
    fcm: Option<Arc<Fcm>>,
    interval: std::time::Duration,
    high_interval: std::time::Duration,
}

struct DeviceTokens {
    id: String,
    apns: Option<String>,
    fcm: Option<String>,
    live_start: Option<String>,
}

pub fn spawn(state: AppState, mut d: Dispatcher) -> Vec<JoinHandle<()>> {
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<LiveSend>();
    let batcher = Batcher::new(out_tx, d.interval, d.high_interval);
    let mut tasks = Vec::new();
    if let Some(apns) = d.apns.clone() {
        let db = state.db.clone();
        tasks.push(tokio::spawn(async move {
            while let Some(send) = out_rx.recv().await {
                let outcome = apns
                    .send(
                        &send.token,
                        PushType::LiveActivity,
                        send.priority,
                        None,
                        &send.payload,
                    )
                    .await;
                match outcome {
                    Outcome::Unregistered => forget_live_token(&db, &send.token).await,
                    Outcome::Failed(e) => tracing::warn!(error = %e, "Live Activity push failed"),
                    Outcome::Sent => {}
                }
            }
        }));
    }
    tasks.push(tokio::spawn(async move {
        while let Some(job) = d.rx.recv().await {
            if let Err(e) = handle(&state.db, &d, &batcher, job).await {
                tracing::warn!(error = %e, "push dispatch failed");
            }
        }
    }));
    tasks
}

async fn forget_live_token(db: &AnyPool, token: &str) {
    for sql in [
        "DELETE FROM live_activities WHERE token = $1",
        "UPDATE devices SET live_start_token = NULL WHERE live_start_token = $1",
    ] {
        if let Err(e) = sqlx::query(sql).bind(token).execute(db).await {
            tracing::warn!(error = %e, "forgetting a Live Activity token");
        }
    }
}

async fn devices(db: &AnyPool, owner_id: &str) -> Result<Vec<DeviceTokens>> {
    let rows = sqlx::query(
        "SELECT id, apns_token, fcm_token, live_start_token FROM devices WHERE owner_id = $1",
    )
    .bind(owner_id)
    .fetch_all(db)
    .await?;
    rows.iter()
        .map(|r| {
            Ok(DeviceTokens {
                id: r.try_get("id")?,
                apns: r.try_get("apns_token")?,
                fcm: r.try_get("fcm_token")?,
                live_start: r.try_get("live_start_token")?,
            })
        })
        .collect()
}

async fn alert(
    db: &AnyPool,
    d: &Dispatcher,
    devices: &[DeviceTokens],
    collapse: &str,
    urgent: bool,
    apns_payload: &serde_json::Value,
    fcm_message: impl Fn(&str) -> serde_json::Value,
) {
    for device in devices {
        if let (Some(apns), Some(token)) = (&d.apns, &device.apns) {
            let priority = if urgent { 10 } else { 5 };
            match apns
                .send(
                    token,
                    PushType::Alert,
                    priority,
                    Some(collapse),
                    apns_payload,
                )
                .await
            {
                Outcome::Unregistered => clear(db, "apns_token", &device.id).await,
                Outcome::Failed(e) => tracing::warn!(error = %e, "APNs push failed"),
                Outcome::Sent => {}
            }
        }
        if let (Some(fcm), Some(token)) = (&d.fcm, &device.fcm) {
            match fcm.send(fcm_message(token)).await {
                Outcome::Unregistered => clear(db, "fcm_token", &device.id).await,
                Outcome::Failed(e) => tracing::warn!(error = %e, "FCM push failed"),
                Outcome::Sent => {}
            }
        }
    }
}

async fn clear(db: &AnyPool, column: &str, device_id: &str) {
    let sql = format!("UPDATE devices SET {column} = NULL WHERE id = $1");
    if let Err(e) = sqlx::query(&sql).bind(device_id).execute(db).await {
        tracing::warn!(error = %e, "clearing a push token");
    }
}

async fn handle(db: &AnyPool, d: &Dispatcher, batcher: &Batcher, job: PushJob) -> Result<()> {
    match job {
        PushJob::Note {
            owner_id,
            view,
            created,
            alert: wants_alert,
        } => {
            let devices = devices(db, &owner_id).await?;
            let urgent = view.note.urgent == Some(true);
            if wants_alert && view.state == OPEN {
                let apns_payload = payload::apns_note(&view);
                alert(
                    db,
                    d,
                    &devices,
                    &view.note.key,
                    urgent,
                    &apns_payload,
                    |token| payload::fcm_note(token, &view),
                )
                .await;
            }
            if d.apns.is_none() {
                return Ok(());
            }
            let now = now_ms() / 1000;
            if created && view.note.kind == Kind::Step && view.state == OPEN {
                for token in devices.iter().filter_map(|dev| dev.live_start.clone()) {
                    batcher.submit(LiveUpdate {
                        token,
                        event: LiveEvent::Start,
                        urgent,
                        payload: payload::live(&view, LiveEvent::Start, now),
                    });
                }
            }
            let ending = matches!(view.state.as_str(), DONE | CLOSED | ANSWERED);
            let event = if ending {
                LiveEvent::End
            } else {
                LiveEvent::Update
            };
            let rows = sqlx::query(
                "SELECT la.token FROM live_activities la JOIN devices dv ON dv.id = la.device_id \
                 WHERE dv.owner_id = $1 AND la.note_key = $2",
            )
            .bind(&owner_id)
            .bind(&view.note.key)
            .fetch_all(db)
            .await?;
            for row in &rows {
                batcher.submit(LiveUpdate {
                    token: row.try_get("token")?,
                    event,
                    urgent,
                    payload: payload::live(&view, event, now),
                });
            }
            if ending && !rows.is_empty() {
                sqlx::query(
                    "DELETE FROM live_activities WHERE note_key = $1 AND device_id IN \
                     (SELECT id FROM devices WHERE owner_id = $2)",
                )
                .bind(&view.note.key)
                .bind(&owner_id)
                .execute(db)
                .await?;
            }
        }
        PushJob::Message {
            owner_id,
            message,
            source_name,
        } => {
            let devices = devices(db, &owner_id).await?;
            let apns_payload = payload::apns_message(&message, source_name.as_deref());
            alert(
                db,
                d,
                &devices,
                &message.id,
                false,
                &apns_payload,
                |token| payload::fcm_message(token, &message, source_name.as_deref()),
            )
            .await;
        }
    }
    Ok(())
}
