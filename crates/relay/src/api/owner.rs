use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::Row;

use super::body;
use crate::auth::Caller;
use crate::error::{ApiError, ApiResult};
use crate::store::{self, Source};
use crate::util::{self, now_ms, rfc3339};
use crate::AppState;

const PLATFORMS: &[&str] = &[
    "macos", "windows", "linux", "ios", "android", "web", "other",
];

fn check_name(name: &str) -> ApiResult<()> {
    if name.trim().is_empty() || name.chars().count() > 80 {
        return Err(ApiError::invalid("/name: 1 to 80 characters"));
    }
    Ok(())
}

fn check_url(url: &str, field: &str) -> ApiResult<()> {
    if !(url.starts_with("https://") || url.starts_with("http://")) || url.len() > 2048 {
        return Err(ApiError::invalid(format!(
            "/{field}: must be an http(s) URL"
        )));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewSource {
    name: String,
    #[serde(default)]
    inbound_url: Option<String>,
}

#[derive(Serialize)]
pub struct CreatedSource {
    source: Source,
    token: String,
    secret: String,
}

pub async fn create_source(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<(StatusCode, Json<CreatedSource>)> {
    let owner = caller.owner_level()?;
    let b: NewSource = body(&bytes)?;
    check_name(&b.name)?;
    if let Some(url) = &b.inbound_url {
        check_url(url, "inbound_url")?;
    }
    let created = store::create_source(
        &s.db,
        owner,
        "source",
        b.name.trim(),
        b.inbound_url.as_deref(),
    )
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(CreatedSource {
            source: created.source,
            token: created.token,
            secret: created.secret,
        }),
    ))
}

pub async fn rotate_source(
    State(s): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Json<CreatedSource>> {
    let owner = caller.owner_level()?;
    if caller.source_id() == Some(id.as_str()) {
        return Err(ApiError::Conflict(
            "a CLI token cannot rotate itself".into(),
        ));
    }
    let rotated = store::rotate_source(&s.db, owner, &id).await?;
    Ok(Json(CreatedSource {
        source: rotated.source,
        token: rotated.token,
        secret: rotated.secret,
    }))
}

pub async fn list_sources(
    State(s): State<AppState>,
    caller: Caller,
) -> ApiResult<Json<Vec<Source>>> {
    let owner = caller.owner_level()?;
    Ok(Json(store::list_sources(&s.db, owner).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SourcePatch {
    #[serde(default)]
    name: Option<String>,
    #[serde(default, with = "double_option")]
    inbound_url: Option<Option<String>>,
}

mod double_option {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, D: Deserializer<'de>>(
        d: D,
    ) -> Result<Option<Option<String>>, D::Error> {
        Option::<String>::deserialize(d).map(Some)
    }
}

async fn apply_source_patch(
    s: &AppState,
    owner: &str,
    id: &str,
    patch: SourcePatch,
) -> ApiResult<Json<Source>> {
    let current = store::get_source(&s.db, owner, id)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("no source {id}")))?;
    let name = match patch.name {
        Some(name) => {
            check_name(&name)?;
            name.trim().to_string()
        }
        None => current.name,
    };
    let inbound_url = match patch.inbound_url {
        Some(Some(url)) => {
            check_url(&url, "inbound_url")?;
            Some(url)
        }
        Some(None) => None,
        None => current.inbound_url,
    };
    let clash =
        sqlx::query("SELECT id FROM sources WHERE owner_id = $1 AND name = $2 AND id <> $3")
            .bind(owner)
            .bind(&name)
            .bind(id)
            .fetch_optional(&s.db)
            .await?;
    if clash.is_some() {
        return Err(ApiError::Conflict(format!("a source named {name} exists")));
    }
    sqlx::query("UPDATE sources SET name = $1, inbound_url = $2 WHERE id = $3 AND owner_id = $4")
        .bind(&name)
        .bind(&inbound_url)
        .bind(id)
        .bind(owner)
        .execute(&s.db)
        .await?;
    let updated = store::get_source(&s.db, owner, id)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("no source {id}")))?;
    Ok(Json(updated))
}

pub async fn update_source(
    State(s): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
    bytes: Bytes,
) -> ApiResult<Json<Source>> {
    let owner = caller.owner_level()?;
    apply_source_patch(&s, owner, &id, body(&bytes)?).await
}

pub async fn own_source(State(s): State<AppState>, caller: Caller) -> ApiResult<Json<Source>> {
    let (owner, source) = caller.sender()?;
    store::get_source(&s.db, owner, source)
        .await?
        .map(Json)
        .ok_or(ApiError::Unauthorized)
}

pub async fn update_own_source(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<Json<Source>> {
    let (owner, source) = caller.sender()?;
    let patch: SourcePatch = body(&bytes)?;
    if patch.name.is_some() {
        return Err(ApiError::Forbidden(
            "only the owner renames a source".into(),
        ));
    }
    apply_source_patch(&s, owner, source, patch).await
}

pub async fn delete_source(
    State(s): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let owner = caller.owner_level()?;
    if caller.source_id() == Some(id.as_str()) {
        return Err(ApiError::Conflict(
            "a CLI token cannot delete itself".into(),
        ));
    }
    let mut tx = s.db.begin().await?;
    let deleted = sqlx::query("DELETE FROM sources WHERE id = $1 AND owner_id = $2")
        .bind(&id)
        .bind(owner)
        .execute(&mut *tx)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound(format!("no source {id}")));
    }
    sqlx::query("DELETE FROM tokens WHERE subject_id = $1")
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE deliveries SET status = 'failed', last_error = 'source deleted' \
         WHERE source_id = $1 AND status = 'pending'",
    )
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NewCliToken {
    name: String,
}

pub async fn create_cli_token(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let owner = caller.owner_level()?;
    let b: NewCliToken = body(&bytes)?;
    check_name(&b.name)?;
    let created = store::create_source(&s.db, owner, "cli", b.name.trim(), None).await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "source": created.source, "token": created.token, "secret": created.secret })),
    ))
}

const MAX_PAIRING_CODE_TTL_SECS: u64 = 30 * 24 * 60 * 60;

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct NewPairingCode {
    #[serde(default)]
    ttl_secs: Option<u64>,
}

pub async fn create_pairing_code(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let owner = caller.owner_level()?;
    let b: NewPairingCode = if bytes.is_empty() {
        NewPairingCode::default()
    } else {
        body(&bytes)?
    };
    let ttl_ms = match b.ttl_secs {
        Some(secs) if secs == 0 || secs > MAX_PAIRING_CODE_TTL_SECS => {
            return Err(ApiError::invalid(format!(
                "/ttl_secs: 1 to {MAX_PAIRING_CODE_TTL_SECS} seconds"
            )));
        }
        Some(secs) => secs as i64 * 1000,
        None => s.config.pairing_code_ttl.as_millis() as i64,
    };
    let now = now_ms();
    let expires_at = now + ttl_ms;
    sqlx::query("DELETE FROM pairing_codes WHERE expires_at < $1")
        .bind(now)
        .execute(&s.db)
        .await?;
    let code = util::pairing_code();
    sqlx::query("INSERT INTO pairing_codes (code, owner_id, expires_at) VALUES ($1, $2, $3)")
        .bind(&code)
        .bind(owner)
        .bind(expires_at)
        .execute(&s.db)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({ "code": code, "expires_at": rfc3339(expires_at) })),
    ))
}

#[derive(Serialize)]
pub struct Device {
    id: String,
    name: String,
    platform: String,
    push: bool,
    created_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_seen_at: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PairBody {
    code: String,
    name: String,
    platform: String,
}

pub async fn pair_device(
    State(s): State<AppState>,
    bytes: Bytes,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let b: PairBody = body(&bytes)?;
    check_name(&b.name)?;
    if !PLATFORMS.contains(&b.platform.as_str()) {
        return Err(ApiError::invalid(format!(
            "/platform: must be one of {}",
            PLATFORMS.join(", ")
        )));
    }
    let code = b.code.trim().to_ascii_uppercase();
    let now = now_ms();
    let mut tx = s.db.begin().await?;
    let row = sqlx::query(
        "UPDATE pairing_codes SET used_at = $1 \
         WHERE code = $2 AND used_at IS NULL AND expires_at > $1 RETURNING owner_id",
    )
    .bind(now)
    .bind(&code)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| ApiError::NotFound("the pairing code is unknown, used or expired".into()))?;
    let owner: String = row.try_get("owner_id")?;
    let id = util::random_id();
    let token = util::new_token('d');
    sqlx::query(
        "INSERT INTO devices (id, owner_id, name, platform, created_at) \
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(&id)
    .bind(&owner)
    .bind(b.name.trim())
    .bind(&b.platform)
    .bind(now)
    .execute(&mut *tx)
    .await?;
    store::insert_token(&mut tx, &token, &owner, "device", &id, now).await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "device": Device {
                id,
                name: b.name.trim().into(),
                platform: b.platform,
                push: false,
                created_at: rfc3339(now),
                last_seen_at: None,
            },
            "token": token,
        })),
    ))
}

pub async fn list_devices(
    State(s): State<AppState>,
    caller: Caller,
) -> ApiResult<Json<Vec<Device>>> {
    let owner = caller.owner_level()?;
    let rows = sqlx::query(
        "SELECT id, name, platform, apns_token, fcm_token, created_at, last_seen_at \
         FROM devices WHERE owner_id = $1 ORDER BY created_at, id",
    )
    .bind(owner)
    .fetch_all(&s.db)
    .await?;
    let devices = rows
        .iter()
        .map(|r| {
            let apns: Option<String> = r.try_get("apns_token")?;
            let fcm: Option<String> = r.try_get("fcm_token")?;
            let last_seen: Option<i64> = r.try_get("last_seen_at")?;
            Ok(Device {
                id: r.try_get("id")?,
                name: r.try_get("name")?,
                platform: r.try_get("platform")?,
                push: apns.is_some() || fcm.is_some(),
                created_at: rfc3339(r.try_get("created_at")?),
                last_seen_at: last_seen.map(rfc3339),
            })
        })
        .collect::<ApiResult<Vec<_>>>()?;
    Ok(Json(devices))
}

pub async fn delete_device(
    State(s): State<AppState>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let owner = caller.owner_level()?;
    let mut tx = s.db.begin().await?;
    let deleted = sqlx::query("DELETE FROM devices WHERE id = $1 AND owner_id = $2")
        .bind(&id)
        .bind(owner)
        .execute(&mut *tx)
        .await?;
    if deleted.rows_affected() == 0 {
        return Err(ApiError::NotFound(format!("no device {id}")));
    }
    for sql in [
        "DELETE FROM tokens WHERE subject_id = $1",
        "DELETE FROM live_activities WHERE device_id = $1",
    ] {
        sqlx::query(sql).bind(&id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PushTokens {
    #[serde(default, with = "double_option")]
    apns: Option<Option<String>>,
    #[serde(default, with = "double_option")]
    fcm: Option<Option<String>>,
    #[serde(default, with = "double_option")]
    live_activity_start: Option<Option<String>>,
}

fn check_push_token(token: &Option<Option<String>>, field: &str) -> ApiResult<()> {
    if let Some(Some(t)) = token {
        if t.is_empty() || t.len() > 4096 {
            return Err(ApiError::invalid(format!("/{field}: 1 to 4096 characters")));
        }
    }
    Ok(())
}

pub async fn set_push_tokens(
    State(s): State<AppState>,
    caller: Caller,
    bytes: Bytes,
) -> ApiResult<StatusCode> {
    let (_, device) = caller.device()?;
    let b: PushTokens = body(&bytes)?;
    for (value, column) in [
        (&b.apns, "apns_token"),
        (&b.fcm, "fcm_token"),
        (&b.live_activity_start, "live_start_token"),
    ] {
        check_push_token(value, column)?;
        if let Some(value) = value {
            sqlx::query(&format!("UPDATE devices SET {column} = $1 WHERE id = $2"))
                .bind(value)
                .bind(device)
                .execute(&s.db)
                .await?;
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LiveActivityBody {
    token: String,
}

pub async fn set_live_activity(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
    bytes: Bytes,
) -> ApiResult<StatusCode> {
    let (_, device) = caller.device()?;
    let b: LiveActivityBody = body(&bytes)?;
    check_push_token(&Some(Some(b.token.clone())), "token")?;
    sqlx::query(
        "INSERT INTO live_activities (device_id, note_key, token) VALUES ($1, $2, $3) \
         ON CONFLICT (device_id, note_key) DO UPDATE SET token = excluded.token",
    )
    .bind(device)
    .bind(&key)
    .bind(&b.token)
    .execute(&s.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_live_activity(
    State(s): State<AppState>,
    caller: Caller,
    Path(key): Path<String>,
) -> ApiResult<StatusCode> {
    let (_, device) = caller.device()?;
    sqlx::query("DELETE FROM live_activities WHERE device_id = $1 AND note_key = $2")
        .bind(device)
        .bind(&key)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
