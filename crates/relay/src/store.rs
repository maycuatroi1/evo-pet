use std::collections::BTreeMap;

use evo_pet_protocol::{Answer, ChatMessage, Note};
use serde::{Deserialize, Serialize};
use sqlx::any::AnyRow;
use sqlx::AnyConnection;
use sqlx::{AnyPool, Row};

use crate::error::{ApiError, ApiResult};
use crate::util::{self, now_ms, rfc3339};

pub const OPEN: &str = "open";
pub const SNOOZED: &str = "snoozed";
pub const ANSWERED: &str = "answered";
pub const DONE: &str = "done";
pub const CLOSED: &str = "closed";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Closed {
    pub reason: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

#[derive(Clone, Debug)]
pub struct NoteRow {
    pub owner_id: String,
    pub key: String,
    pub source_id: Option<String>,
    pub source_name: Option<String>,
    pub seq: i64,
    pub state: String,
    pub note: Note,
    pub snoozed_until: Option<i64>,
    pub answer: Option<Answer>,
    pub closed: Option<Closed>,
    pub step_details: BTreeMap<String, String>,
    pub auto_done_at: Option<i64>,
    pub reply_status: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Clone, Debug, Serialize)]
pub struct SourceRef {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct NoteView {
    pub note: Note,
    pub state: String,
    pub seq: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<SourceRef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub snoozed_until: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub answer: Option<Answer>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reply_status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub closed: Option<Closed>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub step_details: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub auto_done_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl NoteRow {
    pub fn view(&self) -> NoteView {
        NoteView {
            note: self.note.clone(),
            state: self.state.clone(),
            seq: self.seq,
            source: match (&self.source_id, &self.source_name) {
                (Some(id), Some(name)) => Some(SourceRef {
                    id: id.clone(),
                    name: name.clone(),
                }),
                _ => None,
            },
            snoozed_until: self.snoozed_until.map(rfc3339),
            answer: self.answer.clone(),
            reply_status: self.reply_status.clone(),
            closed: self.closed.clone(),
            step_details: self.step_details.clone(),
            auto_done_at: self.auto_done_at.map(rfc3339),
            created_at: rfc3339(self.created_at),
            updated_at: rfc3339(self.updated_at),
        }
    }

    pub fn is_finished(&self) -> bool {
        matches!(self.state.as_str(), DONE | CLOSED)
    }
}

const NOTE_SELECT: &str = "SELECT n.owner_id, n.key, n.source_id, s.name AS source_name, n.seq, \
    n.state, n.data, n.snoozed_until, n.answer, n.closed, n.step_details, n.auto_done_at, \
    n.reply_status, n.created_at, n.updated_at \
    FROM notes n LEFT JOIN sources s ON s.id = n.source_id";

fn json_col<T: for<'de> Deserialize<'de>>(row: &AnyRow, col: &str) -> ApiResult<Option<T>> {
    let raw: Option<String> = row.try_get(col)?;
    raw.map(|s| serde_json::from_str(&s))
        .transpose()
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("corrupt {col}: {e}")))
}

fn note_from_row(row: &AnyRow) -> ApiResult<NoteRow> {
    Ok(NoteRow {
        owner_id: row.try_get("owner_id")?,
        key: row.try_get("key")?,
        source_id: row.try_get("source_id")?,
        source_name: row.try_get("source_name")?,
        seq: row.try_get("seq")?,
        state: row.try_get("state")?,
        note: json_col(row, "data")?
            .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("note without data")))?,
        snoozed_until: row.try_get("snoozed_until")?,
        answer: json_col(row, "answer")?,
        closed: json_col(row, "closed")?,
        step_details: json_col(row, "step_details")?.unwrap_or_default(),
        auto_done_at: row.try_get("auto_done_at")?,
        reply_status: row.try_get("reply_status")?,
        created_at: row.try_get("created_at")?,
        updated_at: row.try_get("updated_at")?,
    })
}

fn to_json<T: Serialize>(value: &T) -> String {
    serde_json::to_string(value).expect("serializable")
}

pub async fn bump_seq(conn: &mut AnyConnection, owner_id: &str) -> ApiResult<i64> {
    let row = sqlx::query("UPDATE owners SET seq = seq + 1 WHERE id = $1 RETURNING seq")
        .bind(owner_id)
        .fetch_optional(&mut *conn)
        .await?;
    match row {
        Some(row) => Ok(row.try_get("seq")?),
        None => Err(ApiError::Unauthorized),
    }
}

pub async fn load_note(
    conn: &mut AnyConnection,
    owner_id: &str,
    key: &str,
) -> ApiResult<Option<NoteRow>> {
    let sql = format!("{NOTE_SELECT} WHERE n.owner_id = $1 AND n.key = $2");
    let row = sqlx::query(&sql)
        .bind(owner_id)
        .bind(key)
        .fetch_optional(&mut *conn)
        .await?;
    row.as_ref().map(note_from_row).transpose()
}

pub async fn save_note(conn: &mut AnyConnection, n: &NoteRow) -> ApiResult<()> {
    let details = if n.step_details.is_empty() {
        None
    } else {
        Some(to_json(&n.step_details))
    };
    sqlx::query(
        "INSERT INTO notes (owner_id, key, source_id, seq, state, data, snoozed_until, answer, \
         closed, step_details, auto_done_at, reply_status, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) \
         ON CONFLICT (owner_id, key) DO UPDATE SET source_id = excluded.source_id, \
         seq = excluded.seq, state = excluded.state, data = excluded.data, \
         snoozed_until = excluded.snoozed_until, answer = excluded.answer, \
         closed = excluded.closed, step_details = excluded.step_details, \
         auto_done_at = excluded.auto_done_at, reply_status = excluded.reply_status, \
         updated_at = excluded.updated_at",
    )
    .bind(&n.owner_id)
    .bind(&n.key)
    .bind(&n.source_id)
    .bind(n.seq)
    .bind(&n.state)
    .bind(to_json(&n.note))
    .bind(n.snoozed_until)
    .bind(n.answer.as_ref().map(to_json))
    .bind(n.closed.as_ref().map(to_json))
    .bind(details)
    .bind(n.auto_done_at)
    .bind(&n.reply_status)
    .bind(n.created_at)
    .bind(n.updated_at)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub async fn notes_since(
    pool: &AnyPool,
    owner_id: &str,
    since: i64,
    include_finished: bool,
) -> ApiResult<Vec<NoteRow>> {
    let mut sql = format!("{NOTE_SELECT} WHERE n.owner_id = $1 AND n.seq > $2");
    if !include_finished {
        sql.push_str(" AND n.state NOT IN ('done', 'closed')");
    }
    sql.push_str(" ORDER BY n.seq");
    let rows = sqlx::query(&sql)
        .bind(owner_id)
        .bind(since)
        .fetch_all(pool)
        .await?;
    rows.iter().map(note_from_row).collect()
}

pub async fn notes_due(pool: &AnyPool, now: i64) -> ApiResult<Vec<(String, String)>> {
    let rows = sqlx::query(
        "SELECT owner_id, key FROM notes WHERE (auto_done_at IS NOT NULL AND auto_done_at <= $1) \
         OR (state = 'snoozed' AND snoozed_until IS NOT NULL AND snoozed_until <= $1)",
    )
    .bind(now)
    .fetch_all(pool)
    .await?;
    rows.iter()
        .map(|r| Ok((r.try_get("owner_id")?, r.try_get("key")?)))
        .collect()
}

#[derive(Clone, Debug, Serialize)]
pub struct StoredMessage {
    pub seq: i64,
    pub source_id: String,
    pub message: ChatMessage,
}

pub async fn messages_since(
    pool: &AnyPool,
    owner_id: &str,
    chat: Option<&str>,
    since: i64,
    limit: i64,
) -> ApiResult<Vec<StoredMessage>> {
    let mut sql = String::from(
        "SELECT m.seq, m.data, c.source_id FROM messages m \
         JOIN chats c ON c.owner_id = m.owner_id AND c.id = m.chat \
         WHERE m.owner_id = $1 AND m.seq > $2",
    );
    if chat.is_some() {
        sql.push_str(" AND m.chat = $4");
    }
    sql.push_str(" ORDER BY m.seq LIMIT $3");
    let mut q = sqlx::query(&sql).bind(owner_id).bind(since).bind(limit);
    if let Some(chat) = chat {
        q = q.bind(chat);
    }
    let rows = q.fetch_all(pool).await?;
    rows.iter()
        .map(|r| {
            Ok(StoredMessage {
                seq: r.try_get("seq")?,
                source_id: r.try_get("source_id")?,
                message: json_col(r, "data")?
                    .ok_or_else(|| ApiError::Internal(anyhow::anyhow!("message without data")))?,
            })
        })
        .collect()
}

#[derive(Clone, Debug, Serialize)]
pub struct Source {
    pub id: String,
    pub kind: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inbound_url: Option<String>,
    pub created_at: String,
}

fn source_from_row(r: &AnyRow) -> ApiResult<Source> {
    Ok(Source {
        id: r.try_get("id")?,
        kind: r.try_get("kind")?,
        name: r.try_get("name")?,
        inbound_url: r.try_get("inbound_url")?,
        created_at: rfc3339(r.try_get("created_at")?),
    })
}

pub async fn list_sources(pool: &AnyPool, owner_id: &str) -> ApiResult<Vec<Source>> {
    let rows = sqlx::query(
        "SELECT id, kind, name, inbound_url, created_at FROM sources WHERE owner_id = $1 \
         ORDER BY created_at, id",
    )
    .bind(owner_id)
    .fetch_all(pool)
    .await?;
    rows.iter().map(source_from_row).collect()
}

pub async fn get_source(pool: &AnyPool, owner_id: &str, id: &str) -> ApiResult<Option<Source>> {
    let row = sqlx::query(
        "SELECT id, kind, name, inbound_url, created_at FROM sources \
         WHERE owner_id = $1 AND id = $2",
    )
    .bind(owner_id)
    .bind(id)
    .fetch_optional(pool)
    .await?;
    row.as_ref().map(source_from_row).transpose()
}

pub struct CreatedSource {
    pub source: Source,
    pub token: String,
    pub secret: String,
}

pub async fn create_source(
    pool: &AnyPool,
    owner_id: &str,
    kind: &str,
    name: &str,
    inbound_url: Option<&str>,
) -> ApiResult<CreatedSource> {
    let id = util::random_id();
    let secret = util::new_secret();
    let token = util::new_token(if kind == "cli" { 'c' } else { 's' });
    let now = now_ms();
    let mut tx = pool.begin().await?;
    let taken = sqlx::query("SELECT id FROM sources WHERE owner_id = $1 AND name = $2")
        .bind(owner_id)
        .bind(name)
        .fetch_optional(&mut *tx)
        .await?;
    if taken.is_some() {
        return Err(ApiError::Conflict(format!("a source named {name} exists")));
    }
    sqlx::query(
        "INSERT INTO sources (id, owner_id, kind, name, secret, inbound_url, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
    )
    .bind(&id)
    .bind(owner_id)
    .bind(kind)
    .bind(name)
    .bind(&secret)
    .bind(inbound_url)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    insert_token(&mut tx, &token, owner_id, kind, &id, now).await?;
    tx.commit().await?;
    Ok(CreatedSource {
        source: Source {
            id,
            kind: kind.into(),
            name: name.into(),
            inbound_url: inbound_url.map(Into::into),
            created_at: rfc3339(now),
        },
        token,
        secret,
    })
}

pub async fn rotate_source(pool: &AnyPool, owner_id: &str, id: &str) -> ApiResult<CreatedSource> {
    let source = get_source(pool, owner_id, id)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("no source {id}")))?;
    let secret = util::new_secret();
    let token = util::new_token(if source.kind == "cli" { 'c' } else { 's' });
    let now = now_ms();
    let mut tx = pool.begin().await?;
    sqlx::query("UPDATE sources SET secret = $1 WHERE id = $2 AND owner_id = $3")
        .bind(&secret)
        .bind(id)
        .bind(owner_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM tokens WHERE subject_id = $1 AND owner_id = $2")
        .bind(id)
        .bind(owner_id)
        .execute(&mut *tx)
        .await?;
    insert_token(&mut tx, &token, owner_id, &source.kind, id, now).await?;
    tx.commit().await?;
    Ok(CreatedSource {
        source,
        token,
        secret,
    })
}

pub async fn insert_token(
    conn: &mut AnyConnection,
    token: &str,
    owner_id: &str,
    kind: &str,
    subject_id: &str,
    now: i64,
) -> ApiResult<()> {
    sqlx::query(
        "INSERT INTO tokens (hash, owner_id, kind, subject_id, created_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(util::hash_token(token))
    .bind(owner_id)
    .bind(kind)
    .bind(subject_id)
    .bind(now)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub async fn source_secret(pool: &AnyPool, source_id: &str) -> ApiResult<Option<String>> {
    let row = sqlx::query("SELECT secret FROM sources WHERE id = $1")
        .bind(source_id)
        .fetch_optional(pool)
        .await?;
    Ok(row.map(|r| r.try_get("secret")).transpose()?)
}

pub struct NewDelivery<'a> {
    pub owner_id: &'a str,
    pub source_id: &'a str,
    pub event: &'a str,
    pub note_key: Option<&'a str>,
    pub url: &'a str,
    pub body: String,
    pub seq: i64,
}

pub async fn enqueue_delivery(conn: &mut AnyConnection, d: NewDelivery<'_>) -> ApiResult<()> {
    let now = now_ms();
    sqlx::query(
        "INSERT INTO deliveries (id, owner_id, source_id, event, note_key, url, body, status, \
         attempts, next_attempt_at, created_seq, created_at) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 0, $8, $9, $8)",
    )
    .bind(util::random_id())
    .bind(d.owner_id)
    .bind(d.source_id)
    .bind(d.event)
    .bind(d.note_key)
    .bind(d.url)
    .bind(d.body)
    .bind(now)
    .bind(d.seq)
    .execute(&mut *conn)
    .await?;
    Ok(())
}
