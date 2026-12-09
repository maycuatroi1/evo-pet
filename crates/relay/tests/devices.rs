mod common;

use std::time::Duration;

use axum::http::StatusCode;
use common::{start, start_with};
use serde_json::json;

#[tokio::test]
async fn health_is_200() {
    let relay = start().await;
    let (status, v) = relay
        .send(reqwest::Method::GET, None, "/v1/health", None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v["status"], "ok");
    assert_eq!(v["protocol"], "evo-pet/1");
}

#[tokio::test]
async fn a_pairing_code_works_once() {
    let relay = start().await;
    let (status, code) = relay.post(&relay.cli, "/v1/pairing-codes", json!({})).await;
    assert_eq!(status, StatusCode::CREATED);
    let code = code["code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 8);
    let pair = json!({ "code": code.to_lowercase(), "name": "Pixel", "platform": "android" });
    let (status, v) = relay.post("", "/v1/devices", pair.clone()).await;
    assert_eq!(status, StatusCode::CREATED, "{v}");
    let token = v["token"].as_str().unwrap();
    assert!(token.starts_with("evp_d_"));
    let (status, devices) = relay.get(token, "/v1/devices").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(devices[0]["name"], "Pixel");
    assert_eq!(devices[0]["platform"], "android");
    let (status, _) = relay.post("", "/v1/devices", pair).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "a code is used once");
}

#[tokio::test]
async fn an_expired_code_is_refused() {
    let relay = start_with(|c| c.pairing_code_ttl = Duration::from_millis(1)).await;
    let (_, code) = relay.post(&relay.cli, "/v1/pairing-codes", json!({})).await;
    tokio::time::sleep(Duration::from_millis(20)).await;
    let (status, _) = relay
        .post(
            "",
            "/v1/devices",
            json!({ "code": code["code"], "name": "Mac", "platform": "macos" }),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_pairing_code_can_live_longer() {
    let relay = start().await;
    let ttl = 21 * 24 * 60 * 60;
    let (status, code) = relay
        .post(&relay.cli, "/v1/pairing-codes", json!({ "ttl_secs": ttl }))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{code}");
    let expires =
        chrono::DateTime::parse_from_rfc3339(code["expires_at"].as_str().unwrap()).unwrap();
    let left = expires.timestamp() - chrono::Utc::now().timestamp();
    assert!((ttl - 60..=ttl).contains(&left), "{left}");
    let pair = json!({ "code": code["code"], "name": "Review iPhone", "platform": "ios" });
    let (status, _) = relay.post("", "/v1/devices", pair.clone()).await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, _) = relay.post("", "/v1/devices", pair).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_pairing_code_lifetime_is_capped() {
    let relay = start().await;
    for ttl in [0, 30 * 24 * 60 * 60 + 1] {
        let (status, _) = relay
            .post(&relay.cli, "/v1/pairing-codes", json!({ "ttl_secs": ttl }))
            .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    }
    let (status, _) = relay
        .post(
            &relay.cli,
            "/v1/pairing-codes",
            json!({ "ttl_secs": 30 * 24 * 60 * 60 }),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, _) = relay
        .send(
            reqwest::Method::POST,
            Some(&relay.cli),
            "/v1/pairing-codes",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
}

#[tokio::test]
async fn a_removed_device_loses_access() {
    let relay = start().await;
    let token = relay.device("old phone").await;
    let (_, devices) = relay.get(&relay.cli, "/v1/devices").await;
    let id = devices[0]["id"].as_str().unwrap().to_string();
    let (status, _) = relay
        .send(
            reqwest::Method::DELETE,
            Some(&relay.cli),
            &format!("/v1/devices/{id}"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = relay.get(&token, "/v1/notes").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn each_source_and_cli_has_its_own_token() {
    let relay = start().await;
    let src = relay.source("ci", None).await;
    assert!(src.token.starts_with("evp_s_"));
    let (status, _) = relay.get(&src.token, "/v1/sources").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, own) = relay.get(&src.token, "/v1/source").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(own["name"], "ci");
    let (status, v) = relay
        .post(
            &relay.cli,
            "/v1/cli-tokens",
            json!({ "name": "work laptop" }),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
    let cli2 = v["token"].as_str().unwrap();
    assert!(cli2.starts_with("evp_c_"));
    let (status, sources) = relay.get(cli2, "/v1/sources").await;
    assert_eq!(status, StatusCode::OK);
    let names: Vec<_> = sources
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["name"].clone())
        .collect();
    assert_eq!(names, vec![json!("cli"), json!("ci"), json!("work laptop")]);
    let (status, _) = relay
        .post(&relay.cli, "/v1/sources", json!({ "name": "ci" }))
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = relay
        .send(
            reqwest::Method::DELETE,
            Some(&relay.cli),
            &format!("/v1/sources/{}", src.id),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "k", "title": "t" }),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn rotating_a_source_replaces_its_token_and_secret() {
    let relay = start().await;
    let src = relay.source("hub", None).await;
    let (status, v) = relay
        .post(
            &relay.cli,
            &format!("/v1/sources/{}/rotate", src.id),
            json!({}),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{v}");
    assert_eq!(v["source"]["id"], src.id.as_str());
    let token = v["token"].as_str().unwrap();
    let secret = v["secret"].as_str().unwrap();
    assert!(token.starts_with("evp_s_"));
    assert_ne!(token, src.token);
    assert_ne!(secret, src.secret);
    let (status, _) = relay.get(&src.token, "/v1/source").await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let (status, own) = relay.get(token, "/v1/source").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(own["name"], "hub");
    let (_, sources) = relay.get(&relay.cli, "/v1/sources").await;
    let cli_id = sources
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["name"] == "cli")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    let (status, _) = relay
        .post(
            &relay.cli,
            &format!("/v1/sources/{cli_id}/rotate"),
            json!({}),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = relay
        .post(&relay.cli, "/v1/sources/nope/rotate", json!({}))
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}
