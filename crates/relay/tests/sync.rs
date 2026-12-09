mod common;

use std::time::{Duration, Instant};

use axum::http::StatusCode;
use common::{note_event, now_rfc3339, start};
use serde_json::json;

const TWO_SECONDS: Duration = Duration::from_secs(2);

#[tokio::test]
async fn open_devices_get_new_and_changed_notes_within_two_seconds() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let mut laptop = relay.ws(&relay.device("laptop").await, 0).await;
    let mut phone = relay.ws(&relay.device("phone").await, 0).await;

    let sent = Instant::now();
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "do", "key": "t/1", "title": "Sign" }),
        )
        .await;
    for ws in [&mut laptop, &mut phone] {
        let e = ws.until(TWO_SECONDS, note_event("t/1", "open")).await;
        assert_eq!(e["note"]["note"]["title"], "Sign");
    }
    assert!(sent.elapsed() < TWO_SECONDS);

    let sent = Instant::now();
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "do", "key": "t/1", "title": "Sign now" }),
        )
        .await;
    for ws in [&mut laptop, &mut phone] {
        let e = ws
            .until(TWO_SECONDS, |e| e["note"]["note"]["title"] == "Sign now")
            .await;
        assert_eq!(e["note"]["state"], "open");
    }
    assert!(sent.elapsed() < TWO_SECONDS);
}

#[tokio::test]
async fn snooze_done_and_answer_reach_the_other_devices() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let laptop = relay.device("laptop").await;
    let mut phone = relay.ws(&relay.device("phone").await, 0).await;
    let mut tablet = relay.ws(&relay.device("tablet").await, 0).await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "do", "key": "t/1", "title": "Sign" }),
        )
        .await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "decide", "key": "d/1", "title": "Ship?",
                    "options": [{ "id": "yes", "label": "Yes" }, { "id": "no", "label": "No" }] }),
        )
        .await;

    let until = now_rfc3339(3600);
    let (status, v) = relay
        .post(&laptop, "/v1/notes/t%2F1/snooze", json!({ "until": until }))
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    for ws in [&mut phone, &mut tablet] {
        let e = ws.until(TWO_SECONDS, note_event("t/1", "snoozed")).await;
        assert!(e["note"]["snoozed_until"].is_string());
    }

    let (status, _) = relay.post(&laptop, "/v1/notes/t%2F1/done", json!({})).await;
    assert_eq!(status, StatusCode::OK);
    for ws in [&mut phone, &mut tablet] {
        ws.until(TWO_SECONDS, note_event("t/1", "done")).await;
    }

    let answer = json!({ "key": "d/1", "option": "yes", "answered_at": now_rfc3339(0) });
    let (status, v) = relay
        .post(&laptop, "/v1/notes/d%2F1/answer", answer.clone())
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    for ws in [&mut phone, &mut tablet] {
        let e = ws.until(TWO_SECONDS, note_event("d/1", "answered")).await;
        assert_eq!(e["note"]["answer"], answer);
    }
}

#[tokio::test]
async fn a_reconnecting_device_catches_up_from_its_last_seq() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let device = relay.device("phone").await;
    let (_, first) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "a", "title": "A" }),
        )
        .await;
    let seen = first["seq"].as_i64().unwrap();
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "b", "title": "B" }),
        )
        .await;
    relay.post(&relay.cli, "/v1/notes/a/done", json!({})).await;

    let url = format!(
        "{}/v1/ws?since={seen}&token={device}",
        relay.base.replacen("http", "ws", 1)
    );
    let (stream, _) = tokio_tungstenite::connect_async(url).await.unwrap();
    let mut ws = common::Ws::from(stream);
    let mut got = Vec::new();
    loop {
        let e = ws.next(TWO_SECONDS).await.expect("an event");
        if e["type"] == "ready" {
            break;
        }
        got.push((
            e["note"]["note"]["key"].as_str().unwrap().to_string(),
            e["note"]["state"].as_str().unwrap().to_string(),
        ));
    }
    assert_eq!(
        got,
        vec![("b".into(), "open".into()), ("a".into(), "done".into())]
    );
}

#[tokio::test]
async fn a_snoozed_note_comes_back_when_the_snooze_ends() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let device = relay.device("phone").await;
    let mut ws = relay.ws(&device, 0).await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "do", "key": "t", "title": "T" }),
        )
        .await;
    let until = evo_pet_relay::util::rfc3339(evo_pet_relay::util::now_ms() + 300);
    let (status, _) = relay
        .post(&device, "/v1/notes/t/snooze", json!({ "until": until }))
        .await;
    assert_eq!(status, StatusCode::OK);
    ws.until(TWO_SECONDS, note_event("t", "snoozed")).await;
    ws.until(TWO_SECONDS, note_event("t", "open")).await;
}

#[tokio::test]
async fn ws_requires_an_owner_token() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let url = format!(
        "{}/v1/ws?token={}",
        relay.base.replacen("http", "ws", 1),
        src.token
    );
    assert!(tokio_tungstenite::connect_async(url).await.is_err());
    let url = format!("{}/v1/ws", relay.base.replacen("http", "ws", 1));
    assert!(tokio_tungstenite::connect_async(url).await.is_err());
}
