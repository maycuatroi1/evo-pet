use std::time::Duration;

use anyhow::{bail, Context, Result};
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::Mutex;

use super::Outcome;
use crate::config::{FcmConfig, ServiceAccount};
use crate::util::now_ms;

const SCOPE: &str = "https://www.googleapis.com/auth/firebase.messaging";

pub struct Fcm {
    account: ServiceAccount,
    base_url: String,
    key: EncodingKey,
    http: reqwest::Client,
    token: Mutex<Option<(String, i64)>>,
}

#[derive(Serialize)]
struct Claims<'a> {
    iss: &'a str,
    scope: &'a str,
    aud: &'a str,
    iat: i64,
    exp: i64,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    expires_in: Option<i64>,
}

impl Fcm {
    pub fn new(cfg: FcmConfig) -> Result<Self> {
        let key = EncodingKey::from_rsa_pem(cfg.service_account.private_key.as_bytes())
            .context("the FCM service account has no RSA private_key")?;
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(10))
            .build()
            .context("building the FCM client")?;
        Ok(Self {
            account: cfg.service_account,
            base_url: cfg.base_url.trim_end_matches('/').to_string(),
            key,
            http,
            token: Mutex::new(None),
        })
    }

    async fn access_token(&self) -> Result<String> {
        let mut cached = self.token.lock().await;
        let now = now_ms();
        if let Some((token, expires_at)) = cached.as_ref() {
            if now < *expires_at {
                return Ok(token.clone());
            }
        }
        let iat = now / 1000;
        let assertion = encode(
            &Header::new(Algorithm::RS256),
            &Claims {
                iss: &self.account.client_email,
                scope: SCOPE,
                aud: &self.account.token_uri,
                iat,
                exp: iat + 3600,
            },
            &self.key,
        )?;
        let response = self
            .http
            .post(&self.account.token_uri)
            .form(&[
                ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                ("assertion", assertion.as_str()),
            ])
            .send()
            .await?;
        if !response.status().is_success() {
            bail!("FCM token exchange failed: {}", response.status());
        }
        let body: TokenResponse = response.json().await?;
        let lifetime = body.expires_in.unwrap_or(3600).max(120) - 60;
        *cached = Some((body.access_token.clone(), now + lifetime * 1000));
        Ok(body.access_token)
    }

    pub async fn send(&self, message: Value) -> Outcome {
        let token = match self.access_token().await {
            Ok(token) => token,
            Err(e) => return Outcome::Failed(e.to_string()),
        };
        let url = format!(
            "{}/v1/projects/{}/messages:send",
            self.base_url, self.account.project_id
        );
        match self
            .http
            .post(url)
            .bearer_auth(token)
            .json(&json!({ "message": message }))
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => Outcome::Sent,
            Ok(r) => {
                let status = r.status().as_u16();
                let body = r.text().await.unwrap_or_default();
                if status == 404 || body.contains("UNREGISTERED") {
                    Outcome::Unregistered
                } else {
                    if status == 401 {
                        *self.token.lock().await = None;
                    }
                    Outcome::Failed(format!("FCM {status}"))
                }
            }
            Err(e) => Outcome::Failed(e.to_string()),
        }
    }
}
