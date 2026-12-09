mod chats;
mod notes;
mod owner;
mod ws;

use axum::extract::DefaultBodyLimit;
use axum::routing::{get, patch, post, put};
use axum::{Json, Router};
use serde::de::DeserializeOwned;
use serde_json::{json, Value};

use crate::error::{ApiError, ApiResult};
use crate::validate::MAX_BODY_BYTES;
use crate::{AppState, PROTOCOL};

const REQUEST_LIMIT_BYTES: usize = 3 * MAX_BODY_BYTES;

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/v1/health", get(health))
        .route("/v1/notes", post(notes::post_note).get(notes::list_notes))
        .route("/v1/notes/{key}", get(notes::get_note))
        .route("/v1/notes/{key}/answer", post(notes::answer))
        .route("/v1/notes/{key}/snooze", post(notes::snooze))
        .route("/v1/notes/{key}/done", post(notes::done))
        .route("/v1/notes/{key}/reopen", post(notes::reopen))
        .route("/v1/notes/{key}/close", post(notes::close))
        .route("/v1/notes/{key}/steps/{id}", patch(notes::patch_step))
        .route("/v1/messages", post(chats::post_message))
        .route("/v1/chats", get(chats::list_chats))
        .route("/v1/chats/{chat}/messages", get(chats::list_messages))
        .route(
            "/v1/sources",
            post(owner::create_source).get(owner::list_sources),
        )
        .route(
            "/v1/sources/{id}",
            patch(owner::update_source).delete(owner::delete_source),
        )
        .route(
            "/v1/source",
            get(owner::own_source).patch(owner::update_own_source),
        )
        .route("/v1/sources/{id}/rotate", post(owner::rotate_source))
        .route("/v1/cli-tokens", post(owner::create_cli_token))
        .route("/v1/pairing-codes", post(owner::create_pairing_code))
        .route(
            "/v1/devices",
            post(owner::pair_device).get(owner::list_devices),
        )
        .route(
            "/v1/devices/{id}",
            axum::routing::delete(owner::delete_device),
        )
        .route("/v1/devices/me/push", put(owner::set_push_tokens))
        .route(
            "/v1/devices/me/live-activities/{key}",
            put(owner::set_live_activity).delete(owner::delete_live_activity),
        )
        .route("/v1/ws", get(ws::connect))
        .layer(DefaultBodyLimit::max(REQUEST_LIMIT_BYTES))
        .with_state(state)
}

async fn health(
    axum::extract::State(state): axum::extract::State<AppState>,
) -> ApiResult<Json<Value>> {
    sqlx::query("SELECT 1").execute(&state.db).await?;
    Ok(Json(json!({
        "status": "ok",
        "protocol": PROTOCOL,
        "version": env!("CARGO_PKG_VERSION"),
    })))
}

pub(crate) fn body<T: DeserializeOwned>(bytes: &[u8]) -> ApiResult<T> {
    let value = crate::validate::parse_json(bytes)?;
    serde_json::from_value(value).map_err(|e| ApiError::invalid(e.to_string()))
}
