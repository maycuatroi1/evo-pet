use std::time::Duration;

use futures_util::future::join_all;
use reqwest::StatusCode;
use sqlx::Row;

use crate::error::ApiResult;
use crate::store::{self, bump_seq, load_note, save_note};
use crate::util::{now_ms, sign};
use crate::AppState;

pub const HEADER_EVENT: &str = "x-evo-pet-event";
pub const HEADER_DELIVERY: &str = "x-evo-pet-delivery";
pub const HEADER_TIMESTAMP: &str = "x-evo-pet-timestamp";
pub const HEADER_SIGNATURE: &str = "x-evo-pet-signature";

const BATCH: i64 = 64;

struct Due {
    id: String,
    owner_id: String,
    source_id: String,
    event: String,
    note_key: Option<String>,
    url: String,
    body: String,
    attempts: i64,
    created_at: i64,
}

enum Outcome {
    Delivered,
    Retry(String),
    Failed(String),
}

pub fn backoff(base: Duration, max: Duration, attempts: i64) -> Duration {
    let exp = attempts.clamp(1, 30) as u32 - 1;
    base.checked_mul(2u32.saturating_pow(exp))
        .unwrap_or(max)
        .min(max)
}

pub async fn run(s: AppState) {
    loop {
        if let Err(e) = deliver_due(&s).await {
            tracing::warn!(error = %e, "delivery pass failed");
        }
        tokio::select! {
            _ = s.wake_deliveries.notified() => {}
            _ = tokio::time::sleep(s.config.tick) => {}
        }
    }
}

async fn deliver_due(s: &AppState) -> ApiResult<()> {
    let rows = sqlx::query(
        "SELECT d.id, d.owner_id, d.source_id, d.event, d.note_key, d.url, d.body, d.attempts, \
         d.created_at FROM deliveries d \
         WHERE d.status = 'pending' AND d.next_attempt_at <= $1 AND NOT EXISTS ( \
           SELECT 1 FROM deliveries o WHERE o.source_id = d.source_id \
           AND o.status = 'pending' AND o.created_seq < d.created_seq) \
         ORDER BY d.created_seq LIMIT $2",
    )
    .bind(now_ms())
    .bind(BATCH)
    .fetch_all(&s.db)
    .await?;
    let due = rows
        .iter()
        .map(|r| {
            Ok(Due {
                id: r.try_get("id")?,
                owner_id: r.try_get("owner_id")?,
                source_id: r.try_get("source_id")?,
                event: r.try_get("event")?,
                note_key: r.try_get("note_key")?,
                url: r.try_get("url")?,
                body: r.try_get("body")?,
                attempts: r.try_get("attempts")?,
                created_at: r.try_get("created_at")?,
            })
        })
        .collect::<ApiResult<Vec<_>>>()?;
    for result in join_all(due.into_iter().map(|d| attempt(s, d))).await {
        result?;
    }
    Ok(())
}

async fn post(s: &AppState, d: &Due) -> ApiResult<Outcome> {
    let Some(secret) = store::source_secret(&s.db, &d.source_id).await? else {
        return Ok(Outcome::Failed("source deleted".into()));
    };
    let timestamp = now_ms() / 1000;
    let response = s
        .http
        .post(&d.url)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .header(HEADER_EVENT, &d.event)
        .header(HEADER_DELIVERY, &d.id)
        .header(HEADER_TIMESTAMP, timestamp.to_string())
        .header(
            HEADER_SIGNATURE,
            sign(&secret, timestamp, d.body.as_bytes()),
        )
        .body(d.body.clone())
        .send()
        .await;
    Ok(match response {
        Ok(r) if r.status().is_success() => Outcome::Delivered,
        Ok(r) => {
            let status = r.status();
            let retry = status.is_server_error()
                || matches!(
                    status,
                    StatusCode::REQUEST_TIMEOUT
                        | StatusCode::TOO_EARLY
                        | StatusCode::TOO_MANY_REQUESTS
                );
            let text: String = r
                .text()
                .await
                .unwrap_or_default()
                .chars()
                .take(300)
                .collect();
            let message = format!("{status}: {text}");
            if retry {
                Outcome::Retry(message)
            } else {
                Outcome::Failed(message)
            }
        }
        Err(e) => Outcome::Retry(e.to_string()),
    })
}

async fn attempt(s: &AppState, d: Due) -> ApiResult<()> {
    let outcome = post(s, &d).await?;
    let now = now_ms();
    let attempts = d.attempts + 1;
    let (status, next, error) = match outcome {
        Outcome::Delivered => ("delivered", now, None),
        Outcome::Failed(e) => ("failed", now, Some(e)),
        Outcome::Retry(e) => {
            let age = Duration::from_millis((now - d.created_at).max(0) as u64);
            if age >= s.config.delivery_give_up_after {
                ("failed", now, Some(e))
            } else {
                let wait = backoff(
                    s.config.delivery_backoff_base,
                    s.config.delivery_backoff_max,
                    attempts,
                );
                ("pending", now + wait.as_millis() as i64, Some(e))
            }
        }
    };
    if let Some(e) = &error {
        tracing::info!(delivery = %d.id, url = %d.url, attempts, status, error = %e, "delivery attempt");
    }
    sqlx::query(
        "UPDATE deliveries SET status = $1, attempts = $2, next_attempt_at = $3, last_error = $4 \
         WHERE id = $5",
    )
    .bind(status)
    .bind(attempts)
    .bind(next)
    .bind(error)
    .bind(&d.id)
    .execute(&s.db)
    .await?;
    if status != "pending" {
        if let Some(key) = &d.note_key {
            let reply = if status == "delivered" {
                "sent"
            } else {
                "failed"
            };
            set_reply_status(s, &d.owner_id, key, reply).await?;
        }
    }
    Ok(())
}

async fn set_reply_status(s: &AppState, owner: &str, key: &str, status: &str) -> ApiResult<()> {
    let mut tx = s.db.begin().await?;
    let seq = bump_seq(&mut tx, owner).await?;
    let Some(mut row) = load_note(&mut tx, owner, key).await? else {
        return Ok(());
    };
    row.reply_status = Some(status.into());
    row.seq = seq;
    row.updated_at = now_ms();
    save_note(&mut tx, &row).await?;
    tx.commit().await?;
    s.note_changed(&row, false, false);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_doubles_up_to_the_cap() {
        let base = Duration::from_secs(2);
        let max = Duration::from_secs(600);
        assert_eq!(backoff(base, max, 1), Duration::from_secs(2));
        assert_eq!(backoff(base, max, 2), Duration::from_secs(4));
        assert_eq!(backoff(base, max, 5), Duration::from_secs(32));
        assert_eq!(backoff(base, max, 12), max);
        assert_eq!(backoff(base, max, 1000), max);
    }
}
