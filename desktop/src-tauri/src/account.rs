use std::hash::{BuildHasher, Hasher};

use anyhow::Context;
use evo_pet_protocol::ChatMessage;
use reqwest::Method;
use serde::Serialize;
use serde_json::{json, Value};
use url::Url;

use crate::relay::{now_rfc3339, read_reply, status_of, Relay};

pub const HUB_WEBHOOK_PATH: &str = "/v1/hooks/evo-pet/webhook/";
const NAME_ATTEMPTS: u32 = 20;
pub const MAX_MESSAGE_CHARS: usize = 8000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Linked {
    pub login: Option<String>,
    pub source_id: String,
    pub name: String,
}

pub fn hub_base(raw: &str) -> anyhow::Result<Url> {
    let mut url = Url::parse(raw.trim()).context("the hub address is not a URL")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    match url.scheme() {
        "https" => {}
        "http" if loopback => {}
        _ => anyhow::bail!("the hub address must start with https://"),
    }
    url.set_query(None);
    url.set_fragment(None);
    Ok(url)
}

pub fn hub_of_inbound(inbound_url: &str) -> Option<Url> {
    let url = Url::parse(inbound_url).ok()?;
    let at = url.path().find(HUB_WEBHOOK_PATH)?;
    let mut base = url.clone();
    base.set_path(&url.path()[..at]);
    base.set_query(None);
    base.set_fragment(None);
    Some(base)
}

fn link_url(hub: &Url) -> anyhow::Result<Url> {
    let mut url = hub.clone();
    url.path_segments_mut()
        .map_err(|()| anyhow::anyhow!("the hub address cannot take a path"))?
        .pop_if_empty()
        .extend(["v1", "hooks", "evo-pet", "link"]);
    Ok(url)
}

pub fn source_name(host: &str, attempt: u32) -> String {
    if attempt <= 1 {
        host.to_string()
    } else {
        format!("{host} ({attempt})")
    }
}

pub fn message_id() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or_default();
    let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
    hasher.write_u128(nanos);
    format!("d{nanos:x}{:016x}", hasher.finish())
}

async fn post_link(
    relay: &Relay,
    hub: &Url,
    code: &str,
    token: &str,
    secret: &str,
) -> anyhow::Result<Value> {
    let (base, _) = relay.endpoint().context("not paired with a relay")?;
    let response = relay
        .http()
        .post(link_url(hub)?)
        .json(&json!({ "code": code, "relay_url": base, "token": token, "secret": secret }))
        .send()
        .await
        .context("could not reach the hub")?;
    read_reply(response).await.map_err(|e| match status_of(&e) {
        Some(404) => anyhow::anyhow!("the hub does not know this code, or it expired"),
        _ => e.context("the hub refused the link"),
    })
}

pub async fn link_hub(relay: &Relay, hub_url: &str, code: &str) -> anyhow::Result<Linked> {
    let hub = hub_base(hub_url)?;
    let code = code.trim();
    anyhow::ensure!(!code.is_empty(), "enter the code the hub showed");
    let host = hub
        .host_str()
        .context("the hub address has no host")?
        .to_string();
    let mut created = None;
    for attempt in 1..=NAME_ATTEMPTS {
        let name = source_name(&host, attempt);
        match relay
            .call(
                Method::POST,
                &["v1", "sources"],
                &[],
                Some(json!({ "name": name })),
            )
            .await
        {
            Ok(value) => {
                created = Some((name, value));
                break;
            }
            Err(e) if status_of(&e) == Some(409) => continue,
            Err(e) => return Err(e),
        }
    }
    let (name, created) = created.context("too many sources share this hub's name")?;
    let source_id = created["source"]["id"]
        .as_str()
        .context("the relay returned no source")?
        .to_string();
    let token = created["token"].as_str().unwrap_or_default();
    let secret = created["secret"].as_str().unwrap_or_default();
    match post_link(relay, &hub, code, token, secret).await {
        Ok(linked) => Ok(Linked {
            login: linked["login"].as_str().map(str::to_string),
            source_id,
            name,
        }),
        Err(e) => {
            if let Err(cleanup) = relay
                .call(Method::DELETE, &["v1", "sources", &source_id], &[], None)
                .await
            {
                log::warn!("could not remove the unlinked source {source_id}: {cleanup:#}");
            }
            Err(e)
        }
    }
}

pub async fn rotate_source(
    relay: &Relay,
    source_id: &str,
    hub_code: Option<&str>,
) -> anyhow::Result<Value> {
    let hub = match hub_code {
        Some(_) => {
            let sources = relay
                .call(Method::GET, &["v1", "sources"], &[], None)
                .await?;
            let inbound = sources
                .as_array()
                .into_iter()
                .flatten()
                .find(|s| s["id"] == source_id)
                .and_then(|s| s["inbound_url"].as_str())
                .and_then(hub_of_inbound)
                .context("this source is not linked to a hub")?;
            Some(inbound)
        }
        None => None,
    };
    let rotated = relay
        .call(
            Method::POST,
            &["v1", "sources", source_id, "rotate"],
            &[],
            Some(json!({})),
        )
        .await?;
    if let (Some(hub), Some(code)) = (hub, hub_code) {
        let token = rotated["token"].as_str().unwrap_or_default();
        let secret = rotated["secret"].as_str().unwrap_or_default();
        post_link(relay, &hub, code.trim(), token, secret).await?;
    }
    Ok(rotated)
}

pub async fn send_message(relay: &Relay, chat: &str, text: &str) -> anyhow::Result<Value> {
    let text = text.trim();
    anyhow::ensure!(!text.is_empty(), "the message is empty");
    anyhow::ensure!(
        text.chars().count() <= MAX_MESSAGE_CHARS,
        "a message holds at most {MAX_MESSAGE_CHARS} characters"
    );
    let message = json!({
        "id": message_id(),
        "chat": chat,
        "from": "owner",
        "text": text,
        "sent_at": now_rfc3339(),
    });
    let posted = relay
        .call(Method::POST, &["v1", "messages"], &[], Some(message))
        .await?;
    if let Ok(sent) = serde_json::from_value::<ChatMessage>(posted["message"].clone()) {
        relay.note_chat_message("", sent);
    }
    Ok(posted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hub_address_is_https_or_loopback_http() {
        assert_eq!(
            hub_base(" https://hub.example.com/?x=1 ").unwrap().as_str(),
            "https://hub.example.com/"
        );
        assert!(hub_base("http://127.0.0.1:8080").is_ok());
        assert!(hub_base("http://hub.example.com").is_err());
        assert!(hub_base("hub.example.com").is_err());
    }

    #[test]
    fn the_link_route_keeps_a_path_prefix() {
        let hub = hub_base("https://example.com/hub/").unwrap();
        assert_eq!(
            link_url(&hub).unwrap().as_str(),
            "https://example.com/hub/v1/hooks/evo-pet/link"
        );
    }

    #[test]
    fn a_hub_source_is_found_by_its_webhook() {
        let hub = hub_of_inbound("https://example.com/hub/v1/hooks/evo-pet/webhook/abc").unwrap();
        assert_eq!(hub.as_str(), "https://example.com/hub");
        assert!(hub_of_inbound("https://ci.example.com/hook").is_none());
    }

    #[test]
    fn clashing_names_get_a_number() {
        assert_eq!(source_name("hub.example.com", 1), "hub.example.com");
        assert_eq!(source_name("hub.example.com", 3), "hub.example.com (3)");
    }

    #[test]
    fn message_ids_differ() {
        assert_ne!(message_id(), message_id());
    }
}
