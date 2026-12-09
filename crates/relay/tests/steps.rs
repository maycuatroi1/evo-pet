mod common;

use std::time::Duration;

use axum::http::StatusCode;
use common::{note_event, start, start_with};
use evo_pet_relay::util::parse_rfc3339;
use serde_json::{json, Value};

const WAIT: Duration = Duration::from_secs(3);

fn pipeline() -> Value {
    json!({
        "kind": "step", "key": "release/1", "title": "Release 1",
        "steps": [
            { "id": "build", "label": "Build" },
            { "id": "test", "label": "Test" },
            { "id": "ship", "label": "Ship" },
        ],
    })
}

fn status_of(view: &Value, id: &str) -> Value {
    view["note"]["steps"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["id"] == id)
        .unwrap()["status"]
        .clone()
}

#[tokio::test]
async fn patch_changes_one_step() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let mut ws = relay.ws(&relay.device("phone").await, 0).await;
    relay.post(&src.token, "/v1/notes", pipeline()).await;
    let (status, v) = relay
        .patch(
            &src.token,
            "/v1/notes/release%2F1/steps/build",
            json!({ "status": "running", "detail": "cargo build" }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(status_of(&v, "build"), "running");
    assert_eq!(status_of(&v, "test"), "pending");
    assert_eq!(v["step_details"]["build"], "cargo build");
    let e = ws
        .until(WAIT, |e| {
            e["type"] == "note" && status_of(&e["note"], "build") == "running"
        })
        .await;
    assert_eq!(e["note"]["state"], "open");
}

#[tokio::test]
async fn all_steps_done_schedules_done_sixty_seconds_later() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    relay.post(&src.token, "/v1/notes", pipeline()).await;
    let mut last = Value::Null;
    for id in ["build", "test", "ship"] {
        let (status, v) = relay
            .patch(
                &src.token,
                &format!("/v1/notes/release%2F1/steps/{id}"),
                json!({ "status": "done" }),
            )
            .await;
        assert_eq!(status, StatusCode::OK);
        if id != "ship" {
            assert!(v["auto_done_at"].is_null());
        }
        last = v;
    }
    assert_eq!(last["state"], "open");
    let at = parse_rfc3339(last["auto_done_at"].as_str().unwrap()).unwrap();
    let updated = parse_rfc3339(last["updated_at"].as_str().unwrap()).unwrap();
    assert_eq!(at - updated, 60_000);
}

#[tokio::test]
async fn the_note_moves_to_done_after_the_delay() {
    let relay = start_with(|c| c.step_done_delay = Duration::from_millis(300)).await;
    let src = relay.source("ci", None).await;
    let mut ws = relay.ws(&relay.device("phone").await, 0).await;
    relay.post(&src.token, "/v1/notes", pipeline()).await;
    for id in ["build", "test", "ship"] {
        relay
            .patch(
                &src.token,
                &format!("/v1/notes/release%2F1/steps/{id}"),
                json!({ "status": "done" }),
            )
            .await;
    }
    let (_, v) = relay.get(&relay.cli, "/v1/notes/release%2F1").await;
    assert_eq!(v["state"], "open");
    let e = ws.until(WAIT, note_event("release/1", "done")).await;
    assert!(e["note"]["auto_done_at"].is_null());
}

#[tokio::test]
async fn a_step_moving_back_cancels_the_scheduled_done() {
    let relay = start_with(|c| c.step_done_delay = Duration::from_millis(400)).await;
    let src = relay.source("ci", None).await;
    relay.post(&src.token, "/v1/notes", pipeline()).await;
    for id in ["build", "test", "ship"] {
        relay
            .patch(
                &src.token,
                &format!("/v1/notes/release%2F1/steps/{id}"),
                json!({ "status": "done" }),
            )
            .await;
    }
    let (_, v) = relay
        .patch(
            &src.token,
            "/v1/notes/release%2F1/steps/ship",
            json!({ "status": "running" }),
        )
        .await;
    assert!(v["auto_done_at"].is_null());
    tokio::time::sleep(Duration::from_millis(700)).await;
    let (_, v) = relay.get(&relay.cli, "/v1/notes/release%2F1").await;
    assert_eq!(v["state"], "open");
}

#[tokio::test]
async fn a_failed_step_makes_the_note_urgent() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let mut ws = relay.ws(&relay.device("phone").await, 0).await;
    let (_, v) = relay.post(&src.token, "/v1/notes", pipeline()).await;
    assert!(v["note"]["urgent"].is_null());
    let (status, v) = relay
        .patch(
            &src.token,
            "/v1/notes/release%2F1/steps/test",
            json!({ "status": "failed", "detail": "3 tests failed" }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["note"]["urgent"], true);
    let e = ws
        .until(WAIT, |e| {
            e["type"] == "note" && e["note"]["note"]["urgent"] == true
        })
        .await;
    assert_eq!(status_of(&e["note"], "test"), "failed");
}

#[tokio::test]
async fn bad_step_patches_are_rejected() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let other = relay.source("other", None).await;
    relay.post(&src.token, "/v1/notes", pipeline()).await;
    let (status, _) = relay
        .patch(
            &src.token,
            "/v1/notes/release%2F1/steps/nope",
            json!({ "status": "done" }),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = relay
        .patch(
            &src.token,
            "/v1/notes/release%2F1/steps/build",
            json!({ "status": "finished" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = relay
        .patch(
            &other.token,
            "/v1/notes/release%2F1/steps/build",
            json!({ "status": "done" }),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let device = relay.device("phone").await;
    let (status, _) = relay
        .patch(
            &device,
            "/v1/notes/release%2F1/steps/build",
            json!({ "status": "done" }),
        )
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}
