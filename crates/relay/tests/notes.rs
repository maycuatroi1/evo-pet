mod common;

use axum::http::StatusCode;
use common::{fixtures, start};
use serde_json::json;

#[tokio::test]
async fn source_sends_every_kind() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let valid = fixtures("Note", "valid-");
    let kinds: std::collections::BTreeSet<_> = valid
        .iter()
        .map(|(_, v)| v["kind"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(
        kinds.len(),
        5,
        "fixtures cover decide, do, fyi, step, visual"
    );
    for (name, note) in valid {
        let (status, v) = relay.post(&src.token, "/v1/notes", note.clone()).await;
        assert_eq!(status, StatusCode::CREATED, "{name}: {v}");
        for field in [
            "kind",
            "key",
            "title",
            "body",
            "content",
            "options",
            "recommended",
        ] {
            assert_eq!(v["note"][field], note[field], "{name}: {field}");
        }
        assert_eq!(v["state"], "open");
        assert_eq!(v["source"]["name"], "ci");
    }
    let (status, list) = relay.get(&relay.cli, "/v1/notes").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(list.as_array().unwrap().len(), 6);
}

#[tokio::test]
async fn urgent_flag_is_kept() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let (status, v) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "alert/1", "title": "Disk full", "urgent": true }),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(v["note"]["urgent"], true);
}

#[tokio::test]
async fn same_key_updates_in_place() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let note = json!({ "kind": "do", "key": "task/1", "title": "Rotate the key" });
    let (status, first) = relay.post(&src.token, "/v1/notes", note).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, second) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "do", "key": "task/1", "title": "Rotate the key today", "urgent": true }),
        )
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(second["note"]["title"], "Rotate the key today");
    assert!(second["seq"].as_i64() > first["seq"].as_i64());
    assert_eq!(second["created_at"], first["created_at"]);
    let (_, list) = relay.get(&relay.cli, "/v1/notes").await;
    let list = list.as_array().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0]["note"]["title"], "Rotate the key today");
}

#[tokio::test]
async fn reposting_a_done_note_reopens_it() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let note = json!({ "kind": "do", "key": "task/2", "title": "Renew" });
    relay.post(&src.token, "/v1/notes", note.clone()).await;
    let (status, _) = relay
        .post(&relay.cli, "/v1/notes/task%2F2/done", json!({}))
        .await;
    assert_eq!(status, StatusCode::OK);
    let (_, v) = relay.post(&src.token, "/v1/notes", note).await;
    assert_eq!(v["state"], "open");
}

#[tokio::test]
async fn schema_violations_are_422() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    for (name, note) in fixtures("Note", "invalid-") {
        let (status, v) = relay.post(&src.token, "/v1/notes", note).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{name}: {v}");
        assert_eq!(v["error"], "invalid");
        assert!(!v["details"].as_array().unwrap().is_empty());
    }
    let (status, v) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "decide", "key": "d/1", "title": "Pick",
                    "options": [{ "id": "a", "label": "A" }], "recommended": "b" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{v}");
    let (status, _) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "f/1", "title": "x", "due": "tomorrow" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let res = relay
        .http
        .post(relay.url("/v1/notes"))
        .bearer_auth(&src.token)
        .body("{not json")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 400);
}

#[tokio::test]
async fn only_a_source_or_cli_token_sends_notes() {
    let relay = start().await;
    let note = json!({ "kind": "fyi", "key": "n/1", "title": "Hi" });
    let (status, _) = relay
        .send(reqwest::Method::POST, None, "/v1/notes", Some(note.clone()))
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, _) = relay.post("evp_s_unknown", "/v1/notes", note.clone()).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let device = relay.device("laptop").await;
    let (status, _) = relay.post(&device, "/v1/notes", note.clone()).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, v) = relay.post(&relay.cli, "/v1/notes", note).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(v["source"]["name"], "cli");
}

#[tokio::test]
async fn a_key_belongs_to_its_source() {
    let relay = start().await;
    let a = relay.source("a", None).await;
    let b = relay.source("b", None).await;
    let note = json!({ "kind": "fyi", "key": "shared", "title": "Hi" });
    relay.post(&a.token, "/v1/notes", note.clone()).await;
    let (status, _) = relay.post(&b.token, "/v1/notes", note).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = relay.get(&b.token, "/v1/notes/shared").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = relay.get(&a.token, "/v1/notes/shared").await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn source_closes_its_note() {
    let relay = start().await;
    let src = relay.source("hub", None).await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "decide", "key": "decision/7", "title": "Ship?",
                    "options": [{ "id": "yes", "label": "Yes" }] }),
        )
        .await;
    let (status, v) = relay
        .post(
            &src.token,
            "/v1/notes/decision%2F7/close",
            json!({ "reason": "answered_elsewhere", "text": "Answered on the hub" }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["state"], "closed");
    assert_eq!(v["closed"]["reason"], "answered_elsewhere");
    let (status, _) = relay
        .post(
            &src.token,
            "/v1/notes/decision%2F7/close",
            json!({ "reason": "nope" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}
