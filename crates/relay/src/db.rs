use anyhow::{Context, Result};
use sqlx::any::AnyPoolOptions;
use sqlx::AnyConnection;
use sqlx::AnyPool;

const SCHEMA: &[&str] = &[
    "CREATE TABLE IF NOT EXISTS owners (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        seq BIGINT NOT NULL DEFAULT 0,
        created_at BIGINT NOT NULL
    )",
    "CREATE TABLE IF NOT EXISTS sources (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        secret TEXT NOT NULL,
        inbound_url TEXT,
        created_at BIGINT NOT NULL,
        UNIQUE (owner_id, name)
    )",
    "CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        apns_token TEXT,
        fcm_token TEXT,
        live_start_token TEXT,
        created_at BIGINT NOT NULL,
        last_seen_at BIGINT
    )",
    "CREATE TABLE IF NOT EXISTS tokens (
        hash TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        created_at BIGINT NOT NULL
    )",
    "CREATE INDEX IF NOT EXISTS tokens_subject ON tokens (subject_id)",
    "CREATE TABLE IF NOT EXISTS pairing_codes (
        code TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        used_at BIGINT
    )",
    "CREATE TABLE IF NOT EXISTS notes (
        owner_id TEXT NOT NULL,
        key TEXT NOT NULL,
        source_id TEXT,
        seq BIGINT NOT NULL,
        state TEXT NOT NULL,
        data TEXT NOT NULL,
        snoozed_until BIGINT,
        answer TEXT,
        closed TEXT,
        step_details TEXT,
        auto_done_at BIGINT,
        reply_status TEXT,
        created_at BIGINT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (owner_id, key)
    )",
    "CREATE INDEX IF NOT EXISTS notes_seq ON notes (owner_id, seq)",
    "CREATE INDEX IF NOT EXISTS notes_auto_done ON notes (auto_done_at)",
    "CREATE INDEX IF NOT EXISTS notes_snoozed ON notes (snoozed_until)",
    "CREATE TABLE IF NOT EXISTS live_activities (
        device_id TEXT NOT NULL,
        note_key TEXT NOT NULL,
        token TEXT NOT NULL,
        PRIMARY KEY (device_id, note_key)
    )",
    "CREATE TABLE IF NOT EXISTS chats (
        owner_id TEXT NOT NULL,
        id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (owner_id, id)
    )",
    "CREATE TABLE IF NOT EXISTS messages (
        owner_id TEXT NOT NULL,
        chat TEXT NOT NULL,
        id TEXT NOT NULL,
        seq BIGINT NOT NULL,
        data TEXT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (owner_id, chat, id)
    )",
    "CREATE INDEX IF NOT EXISTS messages_seq ON messages (owner_id, seq)",
    "CREATE TABLE IF NOT EXISTS deliveries (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        event TEXT NOT NULL,
        note_key TEXT,
        url TEXT NOT NULL,
        body TEXT NOT NULL,
        status TEXT NOT NULL,
        attempts BIGINT NOT NULL DEFAULT 0,
        next_attempt_at BIGINT NOT NULL,
        last_error TEXT,
        created_seq BIGINT NOT NULL,
        created_at BIGINT NOT NULL
    )",
    "CREATE INDEX IF NOT EXISTS deliveries_due ON deliveries (status, next_attempt_at)",
];

pub async fn connect(url: &str) -> Result<AnyPool> {
    sqlx::any::install_default_drivers();
    let max = if url.starts_with("sqlite") { 4 } else { 10 };
    let pool = AnyPoolOptions::new()
        .max_connections(max)
        .connect(url)
        .await
        .with_context(|| "connecting to the database")?;
    let mut conn = pool.acquire().await?;
    migrate(&mut conn).await?;
    Ok(pool)
}

async fn migrate(conn: &mut AnyConnection) -> Result<()> {
    for stmt in SCHEMA {
        sqlx::query(stmt)
            .execute(&mut *conn)
            .await
            .with_context(|| format!("applying schema: {}", stmt.lines().next().unwrap_or("")))?;
    }
    Ok(())
}
