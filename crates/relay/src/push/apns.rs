use std::sync::Mutex;
use std::time::Duration;

use anyhow::{Context, Result};
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use serde::Serialize;
use serde_json::Value;

use super::Outcome;
use crate::config::ApnsConfig;
use crate::util::now_ms;

const JWT_REFRESH_SECS: i64 = 50 * 60;
const COLLAPSE_ID_MAX: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PushType {
    Alert,
    LiveActivity,
}

pub struct Apns {
    cfg: ApnsConfig,
    key: EncodingKey,
    http: reqwest::Client,
    jwt: Mutex<Option<(String, i64)>>,
}

#[derive(Serialize)]
struct Claims<'a> {
    iss: &'a str,
    iat: i64,
}

fn collapse_id(id: &str) -> &str {
    let mut end = id.len().min(COLLAPSE_ID_MAX);
    while !id.is_char_boundary(end) {
        end -= 1;
    }
    &id[..end]
}

impl Apns {
    pub fn new(cfg: ApnsConfig) -> Result<Self> {
        let key = EncodingKey::from_ec_pem(cfg.key_pem.as_bytes())
            .context("the APNs key is not an ES256 .p8 key")?;
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .context("building the APNs client")?;
        let apns = Self {
            cfg,
            key,
            http,
            jwt: Mutex::new(None),
        };
        apns.bearer().context("signing an APNs provider token")?;
        Ok(apns)
    }

    fn bearer(&self) -> Result<String> {
        let now = now_ms() / 1000;
        let mut cached = self.jwt.lock().expect("apns jwt lock");
        if let Some((jwt, iat)) = cached.as_ref() {
            if now - iat < JWT_REFRESH_SECS {
                return Ok(jwt.clone());
            }
        }
        let mut header = Header::new(Algorithm::ES256);
        header.kid = Some(self.cfg.key_id.clone());
        let jwt = encode(
            &header,
            &Claims {
                iss: &self.cfg.team_id,
                iat: now,
            },
            &self.key,
        )?;
        *cached = Some((jwt.clone(), now));
        Ok(jwt)
    }

    pub async fn send(
        &self,
        device_token: &str,
        push_type: PushType,
        priority: u8,
        collapse: Option<&str>,
        payload: &Value,
    ) -> Outcome {
        let jwt = match self.bearer() {
            Ok(jwt) => jwt,
            Err(e) => return Outcome::Failed(e.to_string()),
        };
        let (topic, kind) = match push_type {
            PushType::Alert => (self.cfg.topic.clone(), "alert"),
            PushType::LiveActivity => (
                format!("{}.push-type.liveactivity", self.cfg.topic),
                "liveactivity",
            ),
        };
        let url = format!(
            "{}/3/device/{}",
            self.cfg.base_url.trim_end_matches('/'),
            device_token
        );
        let mut request = self
            .http
            .post(url)
            .header("authorization", format!("bearer {jwt}"))
            .header("apns-topic", topic)
            .header("apns-push-type", kind)
            .header("apns-priority", priority.to_string())
            .json(payload);
        if let Some(id) = collapse {
            request = request.header("apns-collapse-id", collapse_id(id));
        }
        match request.send().await {
            Ok(r) if r.status().is_success() => Outcome::Sent,
            Ok(r) => {
                let status = r.status().as_u16();
                let body: Value = r.json().await.unwrap_or(Value::Null);
                let reason = body["reason"].as_str().unwrap_or("").to_string();
                if status == 410
                    || matches!(reason.as_str(), "BadDeviceToken" | "DeviceTokenNotForTopic")
                {
                    Outcome::Unregistered
                } else {
                    if reason == "ExpiredProviderToken" {
                        *self.jwt.lock().expect("apns jwt lock") = None;
                    }
                    Outcome::Failed(format!("APNs {status} {reason}"))
                }
            }
            Err(e) => Outcome::Failed(e.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::collapse_id;

    #[test]
    fn collapse_id_fits_apns_limit_on_a_char_boundary() {
        let long = "é".repeat(40);
        let id = collapse_id(&long);
        assert!(id.len() <= 64);
        assert_eq!(id, "é".repeat(32));
    }
}
