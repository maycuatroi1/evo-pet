use anyhow::{bail, Context};
use evo_pet_protocol::Note;
use serde_json::Value;

use crate::config::Config;

pub struct Client {
    http: reqwest::blocking::Client,
    config: Config,
}

impl Client {
    pub fn new(config: Config) -> Self {
        Self {
            http: reqwest::blocking::Client::new(),
            config,
        }
    }

    fn finish(response: reqwest::blocking::Response) -> anyhow::Result<(u16, Value)> {
        let status = response.status();
        let text = response.text().context("reading the relay response")?;
        if !status.is_success() {
            let detail = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("message").and_then(Value::as_str).map(str::to_string))
                .unwrap_or(text);
            bail!("relay answered {status}: {detail}");
        }
        let value = if text.is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text)?
        };
        Ok((status.as_u16(), value))
    }

    pub fn push(&self, note: &Note) -> anyhow::Result<(bool, Value)> {
        let response = self
            .http
            .post(format!("{}/v1/notes", self.config.url))
            .bearer_auth(&self.config.token)
            .json(note)
            .send()
            .context("reaching the relay")?;
        let (status, value) = Self::finish(response)?;
        Ok((status == 201, value))
    }

    pub fn list(&self, all: bool, since: Option<u64>) -> anyhow::Result<Value> {
        let mut request = self
            .http
            .get(format!("{}/v1/notes", self.config.url))
            .bearer_auth(&self.config.token);
        if all {
            request = request.query(&[("all", "true")]);
        }
        if let Some(since) = since {
            request = request.query(&[("since", since)]);
        }
        Ok(Self::finish(request.send().context("reaching the relay")?)?.1)
    }
}
