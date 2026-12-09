mod common;

use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, Uri};
use axum::response::IntoResponse;
use axum::{Json, Router};
use common::{start_with, TestRelay};
use evo_pet_relay::config::{ApnsConfig, FcmConfig, ServiceAccount};
use serde_json::{json, Value};
use tokio::net::TcpListener;

const WAIT: Duration = Duration::from_secs(5);
const TOPIC: &str = "com.example.evopet";

#[derive(Clone, Debug)]
struct Call {
    path: String,
    headers: HeaderMap,
    body: Bytes,
}

impl Call {
    fn json(&self) -> Value {
        serde_json::from_slice(&self.body).unwrap()
    }

    fn header(&self, name: &str) -> &str {
        self.headers
            .get(name)
            .map(|v| v.to_str().unwrap())
            .unwrap_or("")
    }
}

#[derive(Clone, Default)]
struct Mock {
    calls: Arc<Mutex<Vec<Call>>>,
}

impl Mock {
    fn calls(&self, prefix: &str) -> Vec<Call> {
        self.calls
            .lock()
            .unwrap()
            .iter()
            .filter(|c| c.path.starts_with(prefix))
            .cloned()
            .collect()
    }

    async fn wait(&self, prefix: &str, pred: impl Fn(&Call) -> bool) -> Call {
        let deadline = Instant::now() + WAIT;
        loop {
            if let Some(call) = self.calls(prefix).into_iter().find(|c| pred(c)) {
                return call;
            }
            assert!(
                Instant::now() < deadline,
                "no call to {prefix} matched: {:?}",
                self.calls("/")
                    .iter()
                    .map(|c| (c.path.clone(), String::from_utf8_lossy(&c.body).to_string()))
                    .collect::<Vec<_>>()
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

async fn respond(
    State(mock): State<Mock>,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    let path = uri.path().to_string();
    let call = Call {
        path: path.clone(),
        headers,
        body,
    };
    mock.calls.lock().unwrap().push(call.clone());
    if path == "/token" {
        return (
            StatusCode::OK,
            Json(json!({ "access_token": "access-1", "expires_in": 3600 })),
        );
    }
    if path.starts_with("/3/device/gone") {
        return (StatusCode::GONE, Json(json!({ "reason": "Unregistered" })));
    }
    if path.ends_with("messages:send") && call.json()["message"]["token"] == "gone-fcm" {
        return (
            StatusCode::NOT_FOUND,
            Json(
                json!({ "error": { "status": "NOT_FOUND", "details": [{ "errorCode": "UNREGISTERED" }] } }),
            ),
        );
    }
    (StatusCode::OK, Json(json!({})))
}

fn apns_key() -> &'static str {
    static KEY: OnceLock<String> = OnceLock::new();
    KEY.get_or_init(|| {
        use p256::pkcs8::{EncodePrivateKey, LineEnding};
        p256::SecretKey::random(&mut rand::rngs::OsRng)
            .to_pkcs8_pem(LineEnding::LF)
            .unwrap()
            .to_string()
    })
}

fn fcm_key() -> &'static str {
    static KEY: OnceLock<String> = OnceLock::new();
    KEY.get_or_init(|| {
        use rsa::pkcs8::{EncodePrivateKey, LineEnding};
        rsa::RsaPrivateKey::new(&mut rand::rngs::OsRng, 2048)
            .unwrap()
            .to_pkcs8_pem(LineEnding::LF)
            .unwrap()
            .to_string()
    })
}

async fn start() -> (TestRelay, Mock) {
    let mock = Mock::default();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let router = Router::new().fallback(respond).with_state(mock.clone());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let relay = start_with(|c| {
        c.live_activity_interval = Duration::from_secs(1);
        c.live_activity_high_priority_interval = Duration::from_secs(2);
        c.apns = Some(ApnsConfig {
            key_pem: apns_key().to_string(),
            key_id: "KEY1234567".into(),
            team_id: "TEAM123456".into(),
            topic: TOPIC.into(),
            base_url: base.clone(),
        });
        c.fcm = Some(FcmConfig {
            service_account: ServiceAccount {
                project_id: "demo-project".into(),
                client_email: "relay@demo-project.example.com".into(),
                private_key: fcm_key().to_string(),
                token_uri: format!("{base}/token"),
            },
            base_url: base.clone(),
        });
    })
    .await;
    (relay, mock)
}

async fn device_with(relay: &TestRelay, tokens: Value) -> String {
    let device = relay.device("phone").await;
    let (status, v) = relay.put(&device, "/v1/devices/me/push", tokens).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{v}");
    device
}

#[tokio::test]
async fn a_new_note_alerts_through_apns_and_fcm() {
    let (relay, mock) = start().await;
    device_with(&relay, json!({ "apns": "apns-1", "fcm": "fcm-1" })).await;
    let src = relay.source("ci", None).await;
    let note = json!({ "kind": "decide", "key": "deploy", "title": "Deploy now?", "urgent": true,
        "options": [{ "id": "yes", "label": "Yes" }, { "id": "no", "label": "No" }] });
    let (s, v) = relay.post(&src.token, "/v1/notes", note).await;
    assert_eq!(s, StatusCode::CREATED, "{v}");

    let apns = mock.wait("/3/device/apns-1", |_| true).await;
    assert_eq!(apns.header("apns-topic"), TOPIC);
    assert_eq!(apns.header("apns-push-type"), "alert");
    assert_eq!(apns.header("apns-priority"), "10");
    assert_eq!(apns.header("apns-collapse-id"), "deploy");
    assert!(apns.header("authorization").starts_with("bearer ey"));
    let body = apns.json();
    assert_eq!(body["aps"]["alert"]["title"], "Deploy now?");
    assert_eq!(body["aps"]["interruption-level"], "time-sensitive");
    assert_eq!(body["evo_pet"]["key"], "deploy");

    let fcm = mock
        .wait("/v1/projects/demo-project/messages:send", |_| true)
        .await;
    assert_eq!(fcm.header("authorization"), "Bearer access-1");
    let message = &fcm.json()["message"];
    assert_eq!(message["token"], "fcm-1");
    assert_eq!(message["notification"]["title"], "Deploy now?");
    assert_eq!(message["android"]["priority"], "high");
    let grant = String::from_utf8(mock.calls("/token")[0].body.to_vec()).unwrap();
    assert!(grant.contains("grant-type%3Ajwt-bearer"));

    relay
        .patch(&src.token, "/v1/source", json!({ "inbound_url": null }))
        .await;
    let msg = json!({ "id": "m1", "chat": "c", "from": "source", "text": "Hello", "sent_at": common::now_rfc3339(0) });
    relay.post(&src.token, "/v1/messages", msg).await;
    let chat = mock
        .wait("/3/device/apns-1", |c| {
            c.json()["evo_pet"]["type"] == "message"
        })
        .await;
    assert_eq!(chat.header("apns-collapse-id"), "m1");
}

#[tokio::test]
async fn a_step_note_starts_updates_and_ends_a_live_activity() {
    let (relay, mock) = start().await;
    let device = device_with(&relay, json!({ "live_activity_start": "start-1" })).await;
    let src = relay.source("ci", None).await;
    let pipeline = json!({ "kind": "step", "key": "release", "title": "Release",
        "steps": [{ "id": "build", "label": "Build" }, { "id": "ship", "label": "Ship" }] });
    relay.post(&src.token, "/v1/notes", pipeline).await;

    let started = mock.wait("/3/device/start-1", |_| true).await;
    assert_eq!(
        started.header("apns-topic"),
        format!("{TOPIC}.push-type.liveactivity")
    );
    assert_eq!(started.header("apns-push-type"), "liveactivity");
    let aps = &started.json()["aps"];
    assert_eq!(aps["event"], "start");
    assert_eq!(aps["attributes-type"], "NoteActivityAttributes");
    assert_eq!(aps["attributes"]["key"], "release");

    let (status, _) = relay
        .put(
            &device,
            "/v1/devices/me/live-activities/release",
            json!({ "token": "live-1" }),
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    relay
        .patch(
            &src.token,
            "/v1/notes/release/steps/build",
            json!({ "status": "done" }),
        )
        .await;
    let update = mock
        .wait("/3/device/live-1", |c| c.json()["aps"]["event"] == "update")
        .await;
    assert_eq!(
        update.header("apns-topic"),
        format!("{TOPIC}.push-type.liveactivity")
    );
    assert!(update.json()["aps"]["content-state"].is_object());

    relay
        .post(&device, "/v1/notes/release/done", json!({}))
        .await;
    let end = mock
        .wait("/3/device/live-1", |c| c.json()["aps"]["event"] == "end")
        .await;
    assert!(end.json()["aps"]["dismissal-date"].is_i64());

    relay
        .post(&device, "/v1/notes/release/reopen", json!({}))
        .await;
    tokio::time::sleep(Duration::from_millis(400)).await;
    let after_end = mock.calls("/3/device/live-1");
    assert_eq!(after_end.last().unwrap().json()["aps"]["event"], "end");
}

#[tokio::test]
async fn live_activity_updates_are_batched_per_token() {
    let (relay, mock) = start().await;
    let device = relay.device("phone").await;
    let src = relay.source("ci", None).await;
    let steps: Vec<Value> = (0..6)
        .map(|i| json!({ "id": format!("s{i}"), "label": format!("Step {i}") }))
        .collect();
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "step", "key": "job", "title": "Job", "steps": steps }),
        )
        .await;
    relay
        .put(
            &device,
            "/v1/devices/me/live-activities/job",
            json!({ "token": "live-2" }),
        )
        .await;
    for i in 0..6 {
        relay
            .patch(
                &src.token,
                &format!("/v1/notes/job/steps/s{i}"),
                json!({ "status": "done" }),
            )
            .await;
    }
    let last = mock
        .wait("/3/device/live-2", |c| {
            c.json()["aps"]["content-state"]["done"] == 6
        })
        .await;
    assert_eq!(last.json()["aps"]["event"], "update");
    assert!(mock.calls("/3/device/live-2").len() < 6);
}

#[tokio::test]
async fn unregistered_tokens_are_cleared() {
    let (relay, mock) = start().await;
    device_with(&relay, json!({ "apns": "gone-apns", "fcm": "gone-fcm" })).await;
    let src = relay.source("ci", None).await;
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "a", "title": "A" }),
        )
        .await;
    mock.wait("/3/device/gone-apns", |_| true).await;
    mock.wait("/v1/projects", |_| true).await;
    let deadline = Instant::now() + WAIT;
    loop {
        let (_, devices) = relay.get(&relay.cli, "/v1/devices").await;
        if devices[0]["push"] == false {
            break;
        }
        assert!(Instant::now() < deadline, "push tokens were not cleared");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    relay
        .post(
            &src.token,
            "/v1/notes",
            json!({ "kind": "fyi", "key": "b", "title": "B" }),
        )
        .await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(mock.calls("/3/device/").len(), 1);
    assert_eq!(mock.calls("/v1/projects").len(), 1);
}
