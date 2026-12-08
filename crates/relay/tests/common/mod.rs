#![allow(dead_code)]

use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, Uri};
use axum::response::IntoResponse;
use axum::Router;
use evo_pet_relay::{create_owner, Config, Relay};
use futures_util::StreamExt;
use serde_json::{json, Value};
use tempfile::TempDir;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::Message;

pub const FAST: Duration = Duration::from_millis(50);

pub fn test_config(dir: &TempDir) -> Config {
    Config {
        database_url: format!(
            "sqlite://{}?mode=rwc",
            dir.path().join("relay.db").display()
        ),
        tick: FAST,
        delivery_backoff_base: Duration::from_millis(100),
        delivery_backoff_max: Duration::from_millis(400),
        ..Config::default()
    }
}

pub struct TestRelay {
    pub base: String,
    pub cli: String,
    pub http: reqwest::Client,
    pub relay: Relay,
    server: JoinHandle<()>,
    pub dir: Arc<TempDir>,
}

pub struct Source {
    pub id: String,
    pub token: String,
    pub secret: String,
}

async fn serve(relay: &Relay) -> (String, JoinHandle<()>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let router = relay.router();
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    (format!("http://{addr}"), server)
}

pub async fn start() -> TestRelay {
    start_with(|_| {}).await
}

pub async fn start_with(tweak: impl FnOnce(&mut Config)) -> TestRelay {
    let dir = Arc::new(tempfile::tempdir().unwrap());
    let mut config = test_config(&dir);
    tweak(&mut config);
    let relay = Relay::start(config).await.unwrap();
    let (_, cli) = create_owner(&relay.state.db, "owner").await.unwrap();
    let (base, server) = serve(&relay).await;
    TestRelay {
        base,
        cli,
        http: reqwest::Client::new(),
        relay,
        server,
        dir,
    }
}

impl TestRelay {
    pub async fn restart(self) -> TestRelay {
        let Self {
            cli,
            http,
            relay,
            server,
            dir,
            ..
        } = self;
        server.abort();
        let _ = server.await;
        drop(relay);
        let relay = Relay::start(test_config(&dir)).await.unwrap();
        let (base, server) = serve(&relay).await;
        TestRelay {
            base,
            cli,
            http,
            relay,
            server,
            dir,
        }
    }

    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }

    pub async fn send(
        &self,
        method: reqwest::Method,
        token: Option<&str>,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let mut req = self.http.request(method, self.url(path));
        if let Some(token) = token {
            req = req.bearer_auth(token);
        }
        if let Some(body) = body {
            req = req.json(&body);
        }
        let res = req.send().await.unwrap();
        let status = StatusCode::from_u16(res.status().as_u16()).unwrap();
        let text = res.text().await.unwrap();
        let value = if text.is_empty() {
            Value::Null
        } else {
            serde_json::from_str(&text).unwrap_or(Value::String(text))
        };
        (status, value)
    }

    pub async fn post(&self, token: &str, path: &str, body: Value) -> (StatusCode, Value) {
        self.send(reqwest::Method::POST, Some(token), path, Some(body))
            .await
    }

    pub async fn patch(&self, token: &str, path: &str, body: Value) -> (StatusCode, Value) {
        self.send(reqwest::Method::PATCH, Some(token), path, Some(body))
            .await
    }

    pub async fn put(&self, token: &str, path: &str, body: Value) -> (StatusCode, Value) {
        self.send(reqwest::Method::PUT, Some(token), path, Some(body))
            .await
    }

    pub async fn get(&self, token: &str, path: &str) -> (StatusCode, Value) {
        self.send(reqwest::Method::GET, Some(token), path, None)
            .await
    }

    pub async fn source(&self, name: &str, inbound_url: Option<&str>) -> Source {
        let mut body = json!({ "name": name });
        if let Some(url) = inbound_url {
            body["inbound_url"] = json!(url);
        }
        let (status, v) = self.post(&self.cli, "/v1/sources", body).await;
        assert_eq!(status, StatusCode::CREATED, "{v}");
        Source {
            id: v["source"]["id"].as_str().unwrap().into(),
            token: v["token"].as_str().unwrap().into(),
            secret: v["secret"].as_str().unwrap().into(),
        }
    }

    pub async fn device(&self, name: &str) -> String {
        let (status, code) = self.post(&self.cli, "/v1/pairing-codes", json!({})).await;
        assert_eq!(status, StatusCode::CREATED, "{code}");
        let (status, v) = self
            .post(
                "",
                "/v1/devices",
                json!({ "code": code["code"], "name": name, "platform": "macos" }),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "{v}");
        v["token"].as_str().unwrap().into()
    }

    pub async fn ws(&self, token: &str, since: i64) -> Ws {
        let url = format!(
            "{}/v1/ws?since={since}&token={token}",
            self.base.replacen("http", "ws", 1)
        );
        let (stream, _) = tokio_tungstenite::connect_async(url).await.unwrap();
        let mut ws = Ws { stream };
        ws.until(Duration::from_secs(5), |e| e["type"] == "ready")
            .await;
        ws
    }
}

type WsStream =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

pub struct Ws {
    stream: WsStream,
}

impl From<WsStream> for Ws {
    fn from(stream: WsStream) -> Self {
        Self { stream }
    }
}

impl Ws {
    pub async fn next(&mut self, wait: Duration) -> Option<Value> {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let msg = tokio::time::timeout_at(deadline, self.stream.next())
                .await
                .ok()??;
            if let Message::Text(text) = msg.unwrap() {
                return Some(serde_json::from_str(&text).unwrap());
            }
        }
    }

    pub async fn until(&mut self, wait: Duration, pred: impl Fn(&Value) -> bool) -> Value {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let left = deadline.saturating_duration_since(tokio::time::Instant::now());
            match self.next(left).await {
                Some(event) if pred(&event) => return event,
                Some(_) => continue,
                None => panic!("no matching event within {wait:?}"),
            }
        }
    }
}

pub fn note_event<'a>(key: &'a str, state: &'a str) -> impl Fn(&Value) -> bool + 'a {
    move |e| e["type"] == "note" && e["note"]["note"]["key"] == key && e["note"]["state"] == state
}

#[derive(Clone, Debug)]
pub struct Received {
    pub path: String,
    pub headers: HeaderMap,
    pub body: Bytes,
}

#[derive(Clone, Default)]
pub struct HookState {
    pub received: Arc<Mutex<Vec<Received>>>,
    pub replies: Arc<Mutex<Vec<(u16, Value)>>>,
}

pub struct Hook {
    pub base: String,
    pub state: HookState,
    pub server: JoinHandle<()>,
}

impl Hook {
    pub fn url(&self, path: &str) -> String {
        format!("{}{path}", self.base)
    }

    pub fn fail_next(&self, times: usize, status: u16) {
        let mut replies = self.state.replies.lock().unwrap();
        for _ in 0..times {
            replies.push((status, json!({ "error": "down" })));
        }
    }

    pub fn received(&self) -> Vec<Received> {
        self.state.received.lock().unwrap().clone()
    }

    pub async fn wait_for(&self, count: usize, wait: Duration) -> Vec<Received> {
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            let got = self.received();
            if got.len() >= count {
                return got;
            }
            if tokio::time::Instant::now() >= deadline {
                panic!("hook got {} requests, wanted {count}", got.len());
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

async fn record(
    State(state): State<HookState>,
    uri: Uri,
    headers: HeaderMap,
    body: Bytes,
) -> impl IntoResponse {
    state.received.lock().unwrap().push(Received {
        path: uri.path().to_string(),
        headers,
        body,
    });
    let reply = {
        let mut replies = state.replies.lock().unwrap();
        if replies.is_empty() {
            None
        } else {
            Some(replies.remove(0))
        }
    };
    let (status, body) = reply.unwrap_or((200, json!({ "ok": true })));
    (StatusCode::from_u16(status).unwrap(), axum::Json(body))
}

pub async fn hook() -> Hook {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    hook_on(listener).await
}

pub async fn hook_on(listener: TcpListener) -> Hook {
    let addr: SocketAddr = listener.local_addr().unwrap();
    let state = HookState::default();
    let router = Router::new().fallback(record).with_state(state.clone());
    let server = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    Hook {
        base: format!("http://{addr}"),
        state,
        server,
    }
}

pub fn fixture(def: &str, name: &str) -> Value {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../protocol/fixtures")
        .join(def)
        .join(name);
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

pub fn fixtures(def: &str, prefix: &str) -> Vec<(String, Value)> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../protocol/fixtures")
        .join(def);
    let mut out: Vec<_> = std::fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with(prefix))
        .map(|n| {
            let v = fixture(def, &n);
            (n, v)
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

pub fn now_rfc3339(offset_secs: i64) -> String {
    evo_pet_relay::util::rfc3339(evo_pet_relay::util::now_ms() + offset_secs * 1000)
}
