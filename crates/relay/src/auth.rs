use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use sqlx::{AnyPool, Row};

use crate::error::{ApiError, ApiResult};
use crate::util::hash_token;
use crate::AppState;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Caller {
    Cli { owner: String, source: String },
    Source { owner: String, source: String },
    Device { owner: String, device: String },
}

impl Caller {
    pub fn owner(&self) -> &str {
        match self {
            Self::Cli { owner, .. } | Self::Source { owner, .. } | Self::Device { owner, .. } => {
                owner
            }
        }
    }

    pub fn sender(&self) -> ApiResult<(&str, &str)> {
        match self {
            Self::Cli { owner, source } | Self::Source { owner, source } => Ok((owner, source)),
            Self::Device { .. } => Err(ApiError::Forbidden(
                "a device token cannot send notes; use a source or CLI token".into(),
            )),
        }
    }

    pub fn owner_level(&self) -> ApiResult<&str> {
        match self {
            Self::Cli { owner, .. } | Self::Device { owner, .. } => Ok(owner),
            Self::Source { .. } => Err(ApiError::Forbidden(
                "a source token cannot do this; use a device or CLI token".into(),
            )),
        }
    }

    pub fn device(&self) -> ApiResult<(&str, &str)> {
        match self {
            Self::Device { owner, device } => Ok((owner, device)),
            _ => Err(ApiError::Forbidden(
                "only a device token can do this".into(),
            )),
        }
    }

    pub fn source_id(&self) -> Option<&str> {
        match self {
            Self::Cli { source, .. } | Self::Source { source, .. } => Some(source),
            Self::Device { .. } => None,
        }
    }
}

pub async fn resolve(pool: &AnyPool, token: &str) -> ApiResult<Caller> {
    let row = sqlx::query("SELECT owner_id, kind, subject_id FROM tokens WHERE hash = $1")
        .bind(hash_token(token))
        .fetch_optional(pool)
        .await?
        .ok_or(ApiError::Unauthorized)?;
    let owner: String = row.try_get("owner_id")?;
    let kind: String = row.try_get("kind")?;
    let subject: String = row.try_get("subject_id")?;
    Ok(match kind.as_str() {
        "cli" => Caller::Cli {
            owner,
            source: subject,
        },
        "source" => Caller::Source {
            owner,
            source: subject,
        },
        "device" => Caller::Device {
            owner,
            device: subject,
        },
        _ => return Err(ApiError::Unauthorized),
    })
}

pub fn bearer(parts: &Parts) -> Option<&str> {
    parts
        .headers
        .get(AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
        .map(str::trim)
}

impl FromRequestParts<AppState> for Caller {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> ApiResult<Self> {
        let token = bearer(parts).ok_or(ApiError::Unauthorized)?;
        resolve(&state.db, token).await
    }
}
