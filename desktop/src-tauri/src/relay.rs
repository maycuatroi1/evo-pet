use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use anyhow::Context;
use evo_pet_protocol::ChatMessage;
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::Notify;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::header::AUTHORIZATION;
use tokio_tungstenite::tungstenite::Message;
use url::Url;

use crate::alerts;
use crate::config::{ConfigStore, Credentials, Settings};
use crate::display::DisplayMode;
use crate::model::{kind_name, Chat, ChatSummary, Event, NoteView, OPEN};
use crate::outbox::{classify, Action, Outbox, Outcome, Queued};
use crate::quiet::{self, Quiet};

pub const SNAPSHOT_EVENT: &str = "evo://snapshot";
const MIN_BACKOFF: Duration = Duration::from_secs(1);
const MAX_BACKOFF: Duration = Duration::from_secs(30);
const SILENCE_LIMIT: Duration = Duration::from_secs(70);
const OUTBOX_RETRY: Duration = Duration::from_secs(15);
const HTTP_TIMEOUT: Duration = Duration::from_secs(20);
const KEPT_FINISHED: usize = 100;
const KEPT_REJECTIONS: usize = 20;
const KEPT_ANSWERED_HERE: usize = 200;
const QUIET_TICK: Duration = Duration::from_secs(30);

#[derive(Debug)]
pub struct RelayError {
    pub status: u16,
    pub message: String,
}

impl std::fmt::Display for RelayError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} ({})", self.message, self.status)
    }
}

impl std::error::Error for RelayError {}

pub fn status_of(error: &anyhow::Error) -> Option<u16> {
    error.downcast_ref::<RelayError>().map(|e| e.status)
}

pub async fn read_reply(response: reqwest::Response) -> anyhow::Result<serde_json::Value> {
    let status = response.status();
    let text = response.text().await?;
    if !status.is_success() {
        let message = serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|v| v["message"].as_str().map(str::to_string))
            .unwrap_or_else(|| status.canonical_reason().unwrap_or("error").to_string());
        return Err(RelayError {
            status: status.as_u16(),
            message,
        }
        .into());
    }
    if text.trim().is_empty() {
        return Ok(serde_json::Value::Null);
    }
    Ok(serde_json::from_str(&text)?)
}

pub fn api_url(base: &str, segments: &[&str]) -> anyhow::Result<Url> {
    let mut url = Url::parse(base).context("relay URL")?;
    url.path_segments_mut()
        .map_err(|()| anyhow::anyhow!("relay URL cannot take a path"))?
        .pop_if_empty()
        .extend(segments);
    Ok(url)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Connection {
    Unpaired,
    Connecting,
    Online,
    Offline,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rejection {
    pub id: u64,
    pub key: String,
    pub action: &'static str,
    pub status: u16,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub connection: Connection,
    pub notes: Vec<NoteView>,
    pub chats: Vec<ChatSummary>,
    pub outbox: Vec<Queued>,
    pub rejections: Vec<Rejection>,
    pub answered_here: Vec<String>,
    pub settings: Settings,
    pub display: DisplayMode,
    pub paired: bool,
    pub quiet: Quiet,
}

struct State {
    connection: Connection,
    seq: i64,
    notes: BTreeMap<String, NoteView>,
    chats: BTreeMap<String, ChatSummary>,
    outbox: Outbox,
    rejections: VecDeque<Rejection>,
    answered_here: VecDeque<String>,
    settings: Settings,
    credentials: Credentials,
    focus: Option<bool>,
    quiet: Quiet,
}

pub struct Relay {
    app: AppHandle,
    http: reqwest::Client,
    store: ConfigStore,
    display: DisplayMode,
    state: Mutex<State>,
    flush: Notify,
    reconnect: Notify,
}

pub fn now_rfc3339() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

fn note_url(base: &str, key: &str, endpoint: Option<&str>) -> anyhow::Result<Url> {
    let mut url = Url::parse(base).context("relay URL")?;
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|()| anyhow::anyhow!("relay URL cannot take a path"))?;
        segments.pop_if_empty().extend(["v1", "notes", key]);
        if let Some(endpoint) = endpoint {
            segments.push(endpoint);
        }
    }
    Ok(url)
}

fn socket_url(base: &str, since: i64) -> anyhow::Result<Url> {
    let mut url = Url::parse(base).context("relay URL")?;
    let scheme = match url.scheme() {
        "https" => "wss",
        "http" => "ws",
        other => anyhow::bail!("relay URL has scheme {other}"),
    };
    url.set_scheme(scheme)
        .map_err(|()| anyhow::anyhow!("cannot switch to {scheme}"))?;
    url.path_segments_mut()
        .map_err(|()| anyhow::anyhow!("relay URL cannot take a path"))?
        .pop_if_empty()
        .extend(["v1", "ws"]);
    url.query_pairs_mut()
        .clear()
        .append_pair("since", &since.to_string());
    Ok(url)
}

fn prune_finished(notes: &mut BTreeMap<String, NoteView>) {
    let mut finished: Vec<(i64, String)> = notes
        .values()
        .filter(|n| matches!(n.state.as_str(), "done" | "closed" | "answered"))
        .map(|n| (n.seq, n.key().to_string()))
        .collect();
    if finished.len() <= KEPT_FINISHED {
        return;
    }
    finished.sort();
    for (_, key) in &finished[..finished.len() - KEPT_FINISHED] {
        notes.remove(key);
    }
}

enum Sent {
    Delivered(Option<Box<NoteView>>),
    Rejected(u16),
    Retry,
}

impl Relay {
    pub fn new(app: AppHandle, store: ConfigStore, display: DisplayMode) -> Arc<Self> {
        let mut settings = store.load_settings();
        let mut credentials = store.load_credentials();
        if let Ok(url) = std::env::var("EVO_PET_RELAY_URL") {
            settings.relay_url = Some(url);
            settings = settings.normalized();
        }
        if let Ok(token) = std::env::var("EVO_PET_TOKEN") {
            credentials.device_token = Some(token);
        }
        let outbox = Outbox::open(store.dir().join("outbox.json"));
        let http = reqwest::Client::builder()
            .timeout(HTTP_TIMEOUT)
            .user_agent(concat!("evo-pet-desktop/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("http client");
        Arc::new(Self {
            app,
            http,
            store,
            display,
            state: Mutex::new(State {
                connection: Connection::Unpaired,
                seq: 0,
                notes: BTreeMap::new(),
                chats: BTreeMap::new(),
                outbox,
                rejections: VecDeque::new(),
                answered_here: VecDeque::new(),
                quiet: quiet::evaluate(&settings, None),
                settings,
                credentials,
                focus: None,
            }),
            flush: Notify::new(),
            reconnect: Notify::new(),
        })
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().expect("relay state lock")
    }

    pub fn display(&self) -> DisplayMode {
        self.display
    }

    pub fn settings(&self) -> Settings {
        self.lock().settings.clone()
    }

    pub fn snapshot(&self) -> Snapshot {
        let state = self.lock();
        Snapshot {
            connection: state.connection,
            notes: state.notes.values().cloned().collect(),
            chats: state.chats.values().cloned().collect(),
            outbox: state.outbox.items().to_vec(),
            rejections: state.rejections.iter().cloned().collect(),
            answered_here: state.answered_here.iter().cloned().collect(),
            settings: state.settings.clone(),
            display: self.display,
            paired: state.credentials.device_token.is_some(),
            quiet: state.quiet,
        }
    }

    fn emit(&self) {
        if let Err(e) = self.app.emit(SNAPSHOT_EVENT, self.snapshot()) {
            log::warn!("could not emit the snapshot: {e}");
        }
    }

    pub fn note(&self, key: &str) -> Option<NoteView> {
        self.lock().notes.get(key).cloned()
    }

    pub fn http(&self) -> &reqwest::Client {
        &self.http
    }

    pub fn endpoint(&self) -> Option<(String, String)> {
        let state = self.lock();
        Some((
            state.settings.relay_url.clone()?,
            state.credentials.device_token.clone()?,
        ))
    }

    fn set_connection(&self, connection: Connection) {
        let changed = {
            let mut state = self.lock();
            let changed = state.connection != connection;
            state.connection = connection;
            changed
        };
        if changed {
            self.emit();
        }
    }

    pub fn update_settings(&self, change: impl FnOnce(&mut Settings)) -> Settings {
        let (settings, relay_changed) = {
            let mut state = self.lock();
            let before = state.settings.relay_url.clone();
            let mut next = state.settings.clone();
            change(&mut next);
            state.settings = next.normalized();
            state.quiet = quiet::evaluate(&state.settings, state.focus);
            (state.settings.clone(), state.settings.relay_url != before)
        };
        if let Err(e) = self.store.save_settings(&settings) {
            log::warn!("could not save settings: {e}");
        }
        if relay_changed {
            self.reconnect.notify_one();
        }
        self.emit();
        settings
    }

    pub async fn pair(&self, relay_url: &str, code: &str, name: &str) -> anyhow::Result<()> {
        let base = Settings {
            relay_url: Some(relay_url.to_string()),
            ..Settings::default()
        }
        .normalized()
        .relay_url
        .context("a relay URL is needed")?;
        let code = if code.starts_with("evp_c_") {
            self.mint_pairing_code(&base, code).await?
        } else {
            code.to_string()
        };
        let platform = match std::env::consts::OS {
            os @ ("macos" | "windows" | "linux") => os,
            _ => "other",
        };
        let response: serde_json::Value = self
            .http
            .post(format!("{base}/v1/devices"))
            .json(&serde_json::json!({ "code": code, "name": name, "platform": platform }))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let token = response["token"]
            .as_str()
            .context("the relay returned no device token")?
            .to_string();
        let credentials = Credentials {
            device_token: Some(token),
        };
        self.store.save_credentials(&credentials)?;
        {
            let mut state = self.lock();
            state.credentials = credentials;
            state.seq = 0;
            state.notes.clear();
            state.chats.clear();
        }
        self.update_settings(|s| s.relay_url = Some(base));
        self.reconnect.notify_one();
        Ok(())
    }

    async fn mint_pairing_code(&self, base: &str, cli_token: &str) -> anyhow::Result<String> {
        let response = self
            .http
            .post(api_url(base, &["v1", "pairing-codes"])?)
            .bearer_auth(cli_token)
            .json(&serde_json::json!({}))
            .send()
            .await?;
        let minted = read_reply(response).await?;
        Ok(minted["code"]
            .as_str()
            .context("the relay returned no pairing code")?
            .to_string())
    }

    pub fn unpair(&self) -> anyhow::Result<()> {
        let credentials = Credentials::default();
        self.store.save_credentials(&credentials)?;
        {
            let mut state = self.lock();
            state.credentials = credentials;
            state.seq = 0;
            state.notes.clear();
            state.chats.clear();
        }
        self.reconnect.notify_one();
        self.emit();
        Ok(())
    }

    pub async fn call(
        &self,
        method: reqwest::Method,
        segments: &[&str],
        query: &[(&str, String)],
        body: Option<serde_json::Value>,
    ) -> anyhow::Result<serde_json::Value> {
        let (base, token) = self.endpoint().context("not paired with a relay")?;
        let mut url = api_url(&base, segments)?;
        if !query.is_empty() {
            url.query_pairs_mut().extend_pairs(query);
        }
        let mut request = self.http.request(method, url).bearer_auth(&token);
        if let Some(body) = body {
            request = request.json(&body);
        }
        read_reply(request.send().await?).await
    }

    pub fn note_chat_message(&self, source_id: &str, message: ChatMessage) {
        {
            let mut state = self.lock();
            let summary = state
                .chats
                .entry(message.chat.clone())
                .or_insert_with(|| ChatSummary {
                    id: message.chat.clone(),
                    source: crate::model::SourceRef {
                        id: source_id.to_string(),
                        name: String::new(),
                    },
                    last: None,
                });
            if summary
                .last
                .as_ref()
                .map_or(true, |last| last.sent_at <= message.sent_at)
            {
                summary.last = Some(message);
            }
        }
        self.emit();
    }

    async fn run_quiet(self: Arc<Self>) {
        loop {
            let focus = tauri::async_runtime::spawn_blocking(quiet::focus_mode)
                .await
                .unwrap_or(None);
            let changed = {
                let mut state = self.lock();
                state.focus = focus;
                let next = quiet::evaluate(&state.settings, focus);
                let changed = next != state.quiet;
                state.quiet = next;
                changed
            };
            if changed {
                self.emit();
            }
            tokio::time::sleep(QUIET_TICK).await;
        }
    }

    pub fn enqueue(&self, key: &str, action: Action) {
        {
            let mut state = self.lock();
            if matches!(action, Action::Answer { .. }) {
                state.answered_here.retain(|k| k != key);
                state.answered_here.push_back(key.to_string());
                while state.answered_here.len() > KEPT_ANSWERED_HERE {
                    state.answered_here.pop_front();
                }
            }
            state.outbox.push(key, action, now_rfc3339());
        }
        self.emit();
        self.flush.notify_one();
    }

    pub fn start(self: &Arc<Self>) {
        tauri::async_runtime::spawn(Arc::clone(self).run_socket());
        tauri::async_runtime::spawn(Arc::clone(self).run_outbox());
        tauri::async_runtime::spawn(Arc::clone(self).run_quiet());
    }

    async fn run_socket(self: Arc<Self>) {
        let mut backoff = MIN_BACKOFF;
        loop {
            let Some((base, token)) = self.endpoint() else {
                self.set_connection(Connection::Unpaired);
                self.reconnect.notified().await;
                continue;
            };
            self.set_connection(Connection::Connecting);
            let since = self.lock().seq;
            match self.session(&base, &token, since).await {
                Ok(true) => backoff = MIN_BACKOFF,
                Ok(false) => {}
                Err(e) => log::info!("relay connection: {e:#}"),
            }
            self.set_connection(Connection::Offline);
            tokio::select! {
                () = tokio::time::sleep(backoff) => {}
                () = self.reconnect.notified() => {}
            }
            backoff = (backoff * 2).min(MAX_BACKOFF);
        }
    }

    async fn session(
        self: &Arc<Self>,
        base: &str,
        token: &str,
        since: i64,
    ) -> anyhow::Result<bool> {
        let mut request = socket_url(base, since)?.as_str().into_client_request()?;
        request
            .headers_mut()
            .insert(AUTHORIZATION, format!("Bearer {token}").parse()?);
        let (mut socket, _) = tokio_tungstenite::connect_async(request).await?;
        let mut ready = false;
        loop {
            let next = tokio::select! {
                next = tokio::time::timeout(SILENCE_LIMIT, socket.next()) => next,
                () = self.reconnect.notified() => {
                    let _ = socket.close(None).await;
                    return Ok(ready);
                }
            };
            let message = match next {
                Err(_) => anyhow::bail!("relay went silent"),
                Ok(None) => return Ok(ready),
                Ok(Some(message)) => message?,
            };
            match message {
                Message::Text(text) => match serde_json::from_str::<Event>(text.as_str()) {
                    Ok(event) => ready |= self.on_event(event),
                    Err(e) => log::warn!("unreadable relay event: {e}"),
                },
                Message::Ping(payload) => socket.send(Message::Pong(payload)).await?,
                Message::Close(_) => return Ok(ready),
                _ => {}
            }
        }
    }

    fn on_event(self: &Arc<Self>, event: Event) -> bool {
        match event {
            Event::Note { seq, note } => {
                {
                    let mut state = self.lock();
                    state.seq = state.seq.max(seq);
                }
                self.apply_note(*note);
                false
            }
            Event::Message {
                seq,
                source_id,
                message,
            } => {
                {
                    let mut state = self.lock();
                    state.seq = state.seq.max(seq);
                }
                self.note_chat_message(&source_id, message);
                false
            }
            Event::Ready { seq } => {
                {
                    let mut state = self.lock();
                    state.seq = state.seq.max(seq);
                    state.connection = Connection::Online;
                }
                self.emit();
                self.flush.notify_one();
                let relay = Arc::clone(self);
                tauri::async_runtime::spawn(async move { relay.refresh_chats().await });
                true
            }
        }
    }

    fn apply_note(&self, note: NoteView) {
        let alert = {
            let mut state = self.lock();
            let key = note.key().to_string();
            if state
                .notes
                .get(&key)
                .is_some_and(|known| known.seq > note.seq)
            {
                return;
            }
            let alert = self.display == DisplayMode::TrayOnly
                && alerts::should_alert(state.notes.get(&key), &note, &state.settings, state.quiet);
            state.notes.insert(key, note.clone());
            prune_finished(&mut state.notes);
            alert.then_some(note)
        };
        if let Some(note) = alert {
            self.alert(&note);
        }
        self.emit();
    }

    fn alert(&self, note: &NoteView) {
        let mut body = kind_name(note.note.kind).to_string();
        if let Some(source) = &note.source {
            body = format!("{body}, {}", source.name);
        }
        let title = if note.urgent() {
            format!("Urgent: {}", note.note.title)
        } else {
            note.note.title.clone()
        };
        if let Err(e) = self
            .app
            .notification()
            .builder()
            .title(title)
            .body(body)
            .show()
        {
            log::warn!("could not show a notification: {e}");
        }
    }

    async fn refresh_chats(&self) {
        let Some((base, token)) = self.endpoint() else {
            return;
        };
        let chats: Vec<Chat> = match self
            .http
            .get(format!("{base}/v1/chats"))
            .bearer_auth(&token)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
        {
            Ok(response) => match response.json().await {
                Ok(chats) => chats,
                Err(e) => return log::warn!("unreadable chat list: {e}"),
            },
            Err(e) => return log::info!("could not list chats: {e}"),
        };
        {
            let mut state = self.lock();
            for chat in chats {
                let entry = state
                    .chats
                    .entry(chat.id.clone())
                    .or_insert_with(|| ChatSummary {
                        id: chat.id.clone(),
                        source: chat.source.clone(),
                        last: None,
                    });
                entry.source = chat.source;
            }
        }
        self.emit();
    }

    pub async fn finished_notes(&self) -> anyhow::Result<Vec<NoteView>> {
        let (base, token) = self.endpoint().context("not paired with a relay")?;
        let mut notes: Vec<NoteView> = self
            .http
            .get(format!("{base}/v1/notes?all=true"))
            .bearer_auth(&token)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        notes.retain(|n| n.state != OPEN && n.state != "snoozed");
        notes.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        notes.truncate(KEPT_FINISHED);
        Ok(notes)
    }

    async fn run_outbox(self: Arc<Self>) {
        loop {
            tokio::select! {
                () = self.flush.notified() => {}
                () = tokio::time::sleep(OUTBOX_RETRY) => {}
            }
            loop {
                let next = {
                    let state = self.lock();
                    if state.connection != Connection::Online {
                        None
                    } else {
                        state.outbox.front().cloned()
                    }
                };
                let Some(item) = next else { break };
                match self.send(&item).await {
                    Sent::Delivered(view) => {
                        self.lock().outbox.remove(item.id);
                        match view {
                            Some(view) => self.apply_note(*view),
                            None => self.emit(),
                        }
                    }
                    Sent::Rejected(status) => {
                        log::info!(
                            "relay refused {} of {}: {status}",
                            item.action.endpoint(),
                            item.key
                        );
                        {
                            let mut state = self.lock();
                            state.outbox.remove(item.id);
                            state.rejections.push_back(Rejection {
                                id: item.id,
                                key: item.key.clone(),
                                action: item.action.endpoint(),
                                status,
                            });
                            while state.rejections.len() > KEPT_REJECTIONS {
                                state.rejections.pop_front();
                            }
                        }
                        self.emit();
                        self.refresh_note(&item.key).await;
                    }
                    Sent::Retry => break,
                }
            }
        }
    }

    async fn send(&self, item: &Queued) -> Sent {
        let Some((base, token)) = self.endpoint() else {
            return Sent::Retry;
        };
        let url = match note_url(&base, &item.key, Some(item.action.endpoint())) {
            Ok(url) => url,
            Err(e) => {
                log::warn!("{e:#}");
                return Sent::Retry;
            }
        };
        let mut request = self.http.post(url).bearer_auth(&token);
        if let Some(body) = item.action.body() {
            request = request.json(&body);
        }
        let response = match request.send().await {
            Ok(response) => response,
            Err(e) => {
                log::info!("sending {} failed: {e}", item.action.endpoint());
                return Sent::Retry;
            }
        };
        let status = response.status().as_u16();
        match classify(status) {
            Outcome::Delivered => Sent::Delivered(response.json().await.ok().map(Box::new)),
            Outcome::Rejected => Sent::Rejected(status),
            Outcome::Retry => Sent::Retry,
        }
    }

    async fn refresh_note(&self, key: &str) {
        let Some((base, token)) = self.endpoint() else {
            return;
        };
        let Ok(url) = note_url(&base, key, None) else {
            return;
        };
        let response = self.http.get(url).bearer_auth(&token).send().await;
        if let Ok(response) = response.and_then(reqwest::Response::error_for_status) {
            if let Ok(note) = response.json::<NoteView>().await {
                self.apply_note(note);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn note_keys_with_slashes_stay_one_path_segment() {
        let url = note_url("https://pet.example.com", "deploy/42", Some("answer")).unwrap();
        assert_eq!(
            url.as_str(),
            "https://pet.example.com/v1/notes/deploy%2F42/answer"
        );
        let url = note_url("https://pet.example.com/relay/", "a:b", None).unwrap();
        assert_eq!(url.as_str(), "https://pet.example.com/relay/v1/notes/a:b");
    }

    #[test]
    fn the_socket_follows_the_relay_scheme_and_resumes_from_seq() {
        assert_eq!(
            socket_url("https://pet.example.com", 42).unwrap().as_str(),
            "wss://pet.example.com/v1/ws?since=42"
        );
        assert_eq!(
            socket_url("http://127.0.0.1:8080", 0).unwrap().as_str(),
            "ws://127.0.0.1:8080/v1/ws?since=0"
        );
        assert!(socket_url("ftp://x", 0).is_err());
    }

    #[test]
    fn only_the_newest_finished_notes_are_kept() {
        let mut notes = BTreeMap::new();
        for i in 0..(KEPT_FINISHED as i64 + 5) {
            let view: NoteView = serde_json::from_value(serde_json::json!({
                "note": {"kind": "do", "key": format!("n{i}"), "title": "T"},
                "state": if i == 0 { "open" } else { "done" }, "seq": i,
                "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-01T10:00:00Z"
            }))
            .unwrap();
            notes.insert(view.key().to_string(), view);
        }
        prune_finished(&mut notes);
        assert_eq!(notes.len(), KEPT_FINISHED + 1);
        assert!(notes.contains_key("n0"));
        assert!(!notes.contains_key("n1"));
        assert!(notes.contains_key(&format!("n{}", KEPT_FINISHED + 4)));
    }
}
