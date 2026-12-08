use std::env;
use std::net::SocketAddr;
use std::time::Duration;

use anyhow::{Context, Result};
use serde::Deserialize;

pub const APNS_PRODUCTION_URL: &str = "https://api.push.apple.com";
pub const APNS_SANDBOX_URL: &str = "https://api.sandbox.push.apple.com";
pub const FCM_URL: &str = "https://fcm.googleapis.com";

#[derive(Clone, Debug)]
pub struct Config {
    pub bind: SocketAddr,
    pub database_url: String,
    pub step_done_delay: Duration,
    pub tick: Duration,
    pub delivery_backoff_base: Duration,
    pub delivery_backoff_max: Duration,
    pub delivery_give_up_after: Duration,
    pub delivery_timeout: Duration,
    pub pairing_code_ttl: Duration,
    pub live_activity_interval: Duration,
    pub live_activity_high_priority_interval: Duration,
    pub apns: Option<ApnsConfig>,
    pub fcm: Option<FcmConfig>,
}

#[derive(Clone, Debug)]
pub struct ApnsConfig {
    pub key_pem: String,
    pub key_id: String,
    pub team_id: String,
    pub topic: String,
    pub base_url: String,
}

#[derive(Clone, Debug)]
pub struct FcmConfig {
    pub service_account: ServiceAccount,
    pub base_url: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct ServiceAccount {
    pub project_id: String,
    pub client_email: String,
    pub private_key: String,
    pub token_uri: String,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            bind: SocketAddr::from(([0, 0, 0, 0], 8080)),
            database_url: "sqlite://evo-pet.db?mode=rwc".into(),
            step_done_delay: Duration::from_secs(60),
            tick: Duration::from_secs(1),
            delivery_backoff_base: Duration::from_secs(2),
            delivery_backoff_max: Duration::from_secs(600),
            delivery_give_up_after: Duration::from_secs(7 * 24 * 3600),
            delivery_timeout: Duration::from_secs(10),
            pairing_code_ttl: Duration::from_secs(600),
            live_activity_interval: Duration::from_secs(10),
            live_activity_high_priority_interval: Duration::from_secs(60),
            apns: None,
            fcm: None,
        }
    }
}

fn var(name: &str) -> Option<String> {
    env::var(name).ok().filter(|v| !v.trim().is_empty())
}

fn secs(name: &str, default: Duration) -> Result<Duration> {
    match var(name) {
        Some(v) => {
            Ok(Duration::from_secs(v.parse().with_context(|| {
                format!("{name} must be a number of seconds")
            })?))
        }
        None => Ok(default),
    }
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let d = Self::default();
        let bind = match var("EVO_PET_BIND") {
            Some(v) => v.parse().context("EVO_PET_BIND must be host:port")?,
            None => d.bind,
        };
        let apns = match var("EVO_PET_APNS_KEY_FILE") {
            Some(path) => {
                let sandbox = var("EVO_PET_APNS_SANDBOX").is_some_and(|v| v == "1" || v == "true");
                Some(ApnsConfig {
                    key_pem: std::fs::read_to_string(&path)
                        .with_context(|| format!("reading EVO_PET_APNS_KEY_FILE {path}"))?,
                    key_id: var("EVO_PET_APNS_KEY_ID")
                        .context("EVO_PET_APNS_KEY_ID is required")?,
                    team_id: var("EVO_PET_APNS_TEAM_ID")
                        .context("EVO_PET_APNS_TEAM_ID is required")?,
                    topic: var("EVO_PET_APNS_TOPIC").context("EVO_PET_APNS_TOPIC is required")?,
                    base_url: var("EVO_PET_APNS_URL").unwrap_or_else(|| {
                        if sandbox {
                            APNS_SANDBOX_URL
                        } else {
                            APNS_PRODUCTION_URL
                        }
                        .into()
                    }),
                })
            }
            None => None,
        };
        let fcm = match var("EVO_PET_FCM_SERVICE_ACCOUNT_FILE") {
            Some(path) => {
                let raw = std::fs::read_to_string(&path)
                    .with_context(|| format!("reading EVO_PET_FCM_SERVICE_ACCOUNT_FILE {path}"))?;
                Some(FcmConfig {
                    service_account: serde_json::from_str(&raw)
                        .context("EVO_PET_FCM_SERVICE_ACCOUNT_FILE is not a service account key")?,
                    base_url: var("EVO_PET_FCM_URL").unwrap_or_else(|| FCM_URL.into()),
                })
            }
            None => None,
        };
        Ok(Self {
            bind,
            database_url: var("EVO_PET_DATABASE_URL").unwrap_or(d.database_url),
            step_done_delay: secs("EVO_PET_STEP_DONE_DELAY_SECS", d.step_done_delay)?,
            delivery_give_up_after: secs(
                "EVO_PET_DELIVERY_GIVE_UP_AFTER_SECS",
                d.delivery_give_up_after,
            )?,
            pairing_code_ttl: secs("EVO_PET_PAIRING_CODE_TTL_SECS", d.pairing_code_ttl)?,
            live_activity_interval: secs(
                "EVO_PET_LIVE_ACTIVITY_INTERVAL_SECS",
                d.live_activity_interval,
            )?,
            apns,
            fcm,
            ..d
        })
    }
}
