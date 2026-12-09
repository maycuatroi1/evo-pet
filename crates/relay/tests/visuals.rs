mod common;

use axum::http::StatusCode;
use common::{fixture, start};
use serde_json::json;

const LIMIT: usize = 512 * 1024;

#[tokio::test]
async fn svg_and_html_visuals_are_accepted() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    for name in ["valid-visual-svg.json", "valid-visual-html.json"] {
        let (status, v) = relay
            .post(&src.token, "/v1/notes", fixture("Note", name))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{name}: {v}");
    }
}

#[tokio::test]
async fn a_body_of_exactly_512_kb_is_accepted() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let svg = format!("<svg>{}</svg>", "x".repeat(LIMIT - 11));
    assert_eq!(svg.len(), LIMIT);
    let (status, _) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "visual", "key": "v/1", "title": "Chart", "body": svg }),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
}

#[tokio::test]
async fn a_body_over_512_kb_is_413() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    for field in ["body", "content"] {
        let mut note = json!({ "kind": "visual", "key": "v/2", "title": "Chart" });
        note[field] = json!("x".repeat(LIMIT + 1));
        let (status, v) = relay.post(&src.token, "/v1/notes", note).await;
        assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE, "{field}: {v}");
        assert_eq!(v["error"], "too_large");
    }
    let multibyte = "é".repeat(LIMIT / 2 + 1);
    let (status, _) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "visual", "key": "v/3", "title": "Chart", "body": multibyte }),
        )
        .await;
    assert_eq!(
        status,
        StatusCode::PAYLOAD_TOO_LARGE,
        "the limit counts bytes"
    );
}

#[tokio::test]
async fn a_huge_request_is_413() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    let res = relay
        .http
        .post(relay.url("/v1/notes"))
        .bearer_auth(&src.token)
        .header("content-type", "application/json")
        .body(vec![b' '; 4 * LIMIT])
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 413);
}
