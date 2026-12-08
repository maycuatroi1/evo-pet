mod common;

use std::time::Duration;

use axum::http::StatusCode;
use common::{hook, now_rfc3339, start};
use evo_pet_relay::util::verify_signature;
use serde_json::{json, Value};

const WAIT: Duration = Duration::from_secs(3);

fn message(id: &str, chat: &str, from: &str, text: &str) -> Value {
    json!({ "id": id, "chat": chat, "from": from, "text": text, "sent_at": now_rfc3339(0) })
}

#[tokio::test]
async fn a_source_message_reaches_every_device() {
    let relay = start().await;
    let src = relay.source("hub", None).await;
    let device = relay.device("laptop").await;
    let mut laptop = relay.ws(&device, 0).await;
    let mut phone = relay.ws(&relay.device("phone").await, 0).await;
    let mut msg = message("m1", "team", "source", "Build is green");
    msg["name"] = json!("Linh");
    let (status, v) = relay.post(&src.token, "/v1/messages", msg.clone()).await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    for ws in [&mut laptop, &mut phone] {
        let e = ws.until(WAIT, |e| e["type"] == "message").await;
        assert_eq!(e["message"], msg);
        assert_eq!(e["source_id"], src.id.as_str());
    }
    let (_, chats) = relay.get(&device, "/v1/chats").await;
    assert_eq!(chats[0]["id"], "team");
    assert_eq!(chats[0]["source"]["name"], "hub");
    let (_, messages) = relay.get(&device, "/v1/chats/team/messages").await;
    assert_eq!(messages[0]["message"], msg);
}

#[tokio::test]
async fn an_owner_message_goes_to_the_devices_and_the_source_inbound_url_signed() {
    let relay = start().await;
    let inbound = hook().await;
    let src = relay
        .source("hub", Some(&inbound.url("/evo-pet/inbound")))
        .await;
    relay
        .post(
            &src.token,
            "/v1/messages",
            message("m1", "team", "source", "Ready?"),
        )
        .await;
    let laptop = relay.device("laptop").await;
    let mut phone = relay.ws(&relay.device("phone").await, 0).await;
    let reply = message("m2", "team", "owner", "Ship it");
    let (status, v) = relay.post(&laptop, "/v1/messages", reply.clone()).await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    let e = phone.until(WAIT, |e| e["type"] == "message").await;
    assert_eq!(e["message"], reply);

    let got = inbound.wait_for(1, WAIT).await;
    assert_eq!(got[0].path, "/evo-pet/inbound");
    assert_eq!(got[0].headers["x-evo-pet-event"], "message");
    assert_eq!(
        serde_json::from_slice::<Value>(&got[0].body).unwrap(),
        reply
    );
    let ts: i64 = got[0].headers["x-evo-pet-timestamp"]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    let sig = got[0].headers["x-evo-pet-signature"].to_str().unwrap();
    assert!(verify_signature(&src.secret, ts, &got[0].body, sig));
    let (_, messages) = relay.get(&src.token, "/v1/chats/team/messages").await;
    assert_eq!(messages.as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn a_source_sets_its_own_inbound_url() {
    let relay = start().await;
    let inbound = hook().await;
    let src = relay.source("hub", None).await;
    let (status, v) = relay
        .patch(
            &src.token,
            "/v1/source",
            json!({ "inbound_url": inbound.url("/in") }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    relay
        .post(
            &src.token,
            "/v1/messages",
            message("m1", "c", "source", "Hi"),
        )
        .await;
    let device = relay.device("phone").await;
    relay
        .post(
            &device,
            "/v1/messages",
            message("m2", "c", "owner", "Hello"),
        )
        .await;
    inbound.wait_for(1, WAIT).await;
}

#[tokio::test]
async fn chat_rules() {
    let relay = start().await;
    let a = relay.source("a", None).await;
    let b = relay.source("b", None).await;
    let device = relay.device("phone").await;
    let (status, _) = relay
        .post(&a.token, "/v1/messages", message("m1", "c", "owner", "x"))
        .await;
    assert_eq!(
        status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "a source speaks as source"
    );
    let (status, _) = relay
        .post(&device, "/v1/messages", message("m1", "c", "owner", "x"))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "a device cannot open a chat");
    let first = message("m1", "c", "source", "x");
    let (status, _) = relay.post(&a.token, "/v1/messages", first.clone()).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, _) = relay.post(&a.token, "/v1/messages", first).await;
    assert_eq!(status, StatusCode::OK, "the same message again is a no-op");
    let (status, _) = relay
        .post(
            &a.token,
            "/v1/messages",
            message("m1", "c", "source", "changed"),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = relay
        .post(&b.token, "/v1/messages", message("m9", "c", "source", "x"))
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "a chat belongs to one source");
    let (status, _) = relay.get(&b.token, "/v1/chats/c/messages").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = relay
        .post(
            &a.token,
            "/v1/messages",
            json!({ "id": "m2", "chat": "c", "from": "source" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}
