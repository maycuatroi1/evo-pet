mod common;

use std::time::Duration;

use axum::http::StatusCode;
use common::{hook, hook_on, note_event, now_rfc3339, start, Received};
use evo_pet_relay::util::{now_ms, verify_signature};
use serde_json::{json, Value};
use tokio::net::TcpListener;

const WAIT: Duration = Duration::from_secs(5);

fn decide(key: &str, reply_url: &str) -> Value {
    json!({
        "kind": "decide", "key": key, "title": "Deploy now?",
        "options": [{ "id": "now", "label": "Now" }, { "id": "wait", "label": "Wait" }],
        "recommended": "now",
        "reply": { "url": reply_url },
    })
}

fn assert_signed(r: &Received, secret: &str) {
    let ts: i64 = r.headers["x-evo-pet-timestamp"]
        .to_str()
        .unwrap()
        .parse()
        .unwrap();
    assert!((now_ms() / 1000 - ts).abs() < 60);
    let sig = r.headers["x-evo-pet-signature"].to_str().unwrap();
    assert!(sig.starts_with("sha256="));
    assert!(
        verify_signature(secret, ts, &r.body, sig),
        "signature must verify"
    );
    assert!(!verify_signature("wrong", ts, &r.body, sig));
}

#[tokio::test]
async fn an_option_goes_to_reply_url_signed_with_the_source_secret() {
    let relay = start().await;
    let source = hook().await;
    let src = relay.source("ci", None).await;
    let device = relay.device("phone").await;
    let mut ws = relay.ws(&device, 0).await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            decide("deploy/42", &source.url("/hooks/answer")),
        )
        .await;

    let answer = json!({ "key": "deploy/42", "option": "now", "answered_at": now_rfc3339(0) });
    let (status, v) = relay
        .post(&device, "/v1/notes/deploy%2F42/answer", answer.clone())
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["reply_status"], "pending");

    let got = source.wait_for(1, WAIT).await;
    assert_eq!(got[0].path, "/hooks/answer");
    assert_eq!(got[0].headers["x-evo-pet-event"], "answer");
    assert_eq!(got[0].headers["content-type"], "application/json");
    assert_eq!(
        serde_json::from_slice::<Value>(&got[0].body).unwrap(),
        answer
    );
    assert_signed(&got[0], &src.secret);

    let e = ws
        .until(WAIT, |e| {
            e["type"] == "note" && e["note"]["reply_status"] == "sent"
        })
        .await;
    assert_eq!(e["note"]["state"], "answered");
}

#[tokio::test]
async fn a_text_answer_is_sent_too() {
    let relay = start().await;
    let source = hook().await;
    let src = relay.source("ci", None).await;
    relay
        .post(&src.token, "/v1/notes", decide("d", &source.url("/a")))
        .await;
    let answer = json!({ "key": "d", "text": "after lunch", "answered_at": now_rfc3339(0) });
    let (status, _) = relay
        .post(&relay.cli, "/v1/notes/d/answer", answer.clone())
        .await;
    assert_eq!(status, StatusCode::OK);
    let got = source.wait_for(1, WAIT).await;
    assert_eq!(
        serde_json::from_slice::<Value>(&got[0].body).unwrap(),
        answer
    );
}

#[tokio::test]
async fn delivery_retries_while_the_source_fails() {
    let relay = start().await;
    let source = hook().await;
    source.fail_next(2, 503);
    let src = relay.source("ci", None).await;
    relay
        .post(&src.token, "/v1/notes", decide("d", &source.url("/a")))
        .await;
    let answer = json!({ "key": "d", "option": "wait", "answered_at": now_rfc3339(0) });
    relay.post(&relay.cli, "/v1/notes/d/answer", answer).await;

    let got = source.wait_for(3, WAIT).await;
    let ids: Vec<_> = got
        .iter()
        .map(|r| r.headers["x-evo-pet-delivery"].clone())
        .collect();
    assert!(
        ids.iter().all(|id| *id == ids[0]),
        "one delivery, three attempts"
    );
    for r in &got {
        assert_signed(r, &src.secret);
    }
    tokio::time::sleep(Duration::from_millis(600)).await;
    assert_eq!(source.received().len(), 3, "no attempt after a success");
    let (_, v) = relay.get(&relay.cli, "/v1/notes/d").await;
    assert_eq!(v["reply_status"], "sent");
}

#[tokio::test]
async fn an_answer_made_offline_waits_in_the_queue_until_the_source_is_back() {
    let relay = start().await;
    let parked = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = parked.local_addr().unwrap();
    drop(parked);
    let reply_url = format!("http://{addr}/hooks/answer");
    let src = relay.source("ci", None).await;
    relay
        .post(&src.token, "/v1/notes", decide("d", &reply_url))
        .await;

    let answer = json!({ "key": "d", "option": "now", "answered_at": now_rfc3339(-600) });
    let (status, _) = relay
        .post(&relay.cli, "/v1/notes/d/answer", answer.clone())
        .await;
    assert_eq!(status, StatusCode::OK);
    let (status, _) = relay
        .post(&relay.cli, "/v1/notes/d/answer", answer.clone())
        .await;
    assert_eq!(
        status,
        StatusCode::OK,
        "the queued client may send the same answer again"
    );
    tokio::time::sleep(Duration::from_millis(400)).await;

    let relay = relay.restart().await;
    let (_, v) = relay.get(&relay.cli, "/v1/notes/d").await;
    assert_eq!(v["reply_status"], "pending");

    let source = hook_on(TcpListener::bind(addr).await.unwrap()).await;
    let got = source.wait_for(1, WAIT).await;
    assert_eq!(
        serde_json::from_slice::<Value>(&got[0].body).unwrap(),
        answer
    );
    assert_signed(&got[0], &src.secret);
}

#[tokio::test]
async fn a_client_error_is_not_retried() {
    let relay = start().await;
    let source = hook().await;
    source.fail_next(1, 409);
    let src = relay.source("ci", None).await;
    let mut ws = relay.ws(&relay.device("phone").await, 0).await;
    relay
        .post(&src.token, "/v1/notes", decide("d", &source.url("/a")))
        .await;
    relay
        .post(
            &relay.cli,
            "/v1/notes/d/answer",
            json!({ "key": "d", "option": "now", "answered_at": now_rfc3339(0) }),
        )
        .await;
    ws.until(WAIT, |e| {
        e["type"] == "note" && e["note"]["reply_status"] == "failed"
    })
    .await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(source.received().len(), 1);
}

#[tokio::test]
async fn a_note_takes_one_answer() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let mut ws = relay.ws(&relay.device("phone").await, 0).await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "decide", "key": "d", "title": "Pick",
                    "options": [{ "id": "a", "label": "A" }, { "id": "b", "label": "B" }] }),
        )
        .await;
    let (status, _) = relay
        .post(
            &relay.cli,
            "/v1/notes/d/answer",
            json!({ "key": "d", "option": "c", "answered_at": now_rfc3339(0) }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = relay
        .post(
            &relay.cli,
            "/v1/notes/other/answer",
            json!({ "key": "d", "option": "a", "answered_at": now_rfc3339(0) }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = relay
        .post(
            &relay.cli,
            "/v1/notes/d/answer",
            json!({ "key": "d", "option": "a", "answered_at": now_rfc3339(0) }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    ws.until(WAIT, note_event("d", "answered")).await;
    let (status, _) = relay
        .post(
            &relay.cli,
            "/v1/notes/d/answer",
            json!({ "key": "d", "option": "b", "answered_at": now_rfc3339(1) }),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
}
