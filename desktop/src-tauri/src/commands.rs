use std::sync::Arc;

use evo_pet_protocol::Answer;
use reqwest::Method;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State, Webview};
use tauri_plugin_opener::OpenerExt;

use crate::account::{self, Linked};
use crate::clickthrough::{HitRegions, Rect};
use crate::config::{OnScreen, QuietHours};
use crate::model::NoteView;
use crate::outbox::Action;
use crate::relay::{now_rfc3339, Relay, Snapshot};
use crate::shell::{self, PAGES, PANEL, TABS};
use crate::visual::{self, FrameInfo, Frames};

type Relayed<'a> = State<'a, Arc<Relay>>;
type CommandResult<T = ()> = Result<T, String>;

const MAX_REPLY_CHARS: usize = 4000;
const MAX_SNOOZE_MINUTES: u32 = 7 * 24 * 60;

fn failed(e: anyhow::Error) -> String {
    format!("{e:#}")
}

fn is_web_link(link: &str) -> bool {
    link.starts_with("https://") || link.starts_with("http://")
}

fn known(relay: &Relay, key: &str) -> CommandResult<NoteView> {
    relay.note(key).ok_or_else(|| format!("no note {key}"))
}

#[tauri::command]
pub fn snapshot(relay: Relayed<'_>) -> Snapshot {
    relay.snapshot()
}

#[tauri::command]
pub fn answer(
    relay: Relayed<'_>,
    key: String,
    option: Option<String>,
    text: Option<String>,
) -> CommandResult {
    let note = known(&relay, &key)?;
    let text = text.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    if let Some(text) = &text {
        if text.chars().count() > MAX_REPLY_CHARS {
            return Err(format!(
                "a reply holds at most {MAX_REPLY_CHARS} characters"
            ));
        }
    }
    if let Some(option) = &option {
        let listed = note.note.options.iter().flatten().any(|o| &o.id == option);
        if !listed {
            return Err(format!("{option} is not an option of {key}"));
        }
    }
    if option.is_none() && text.is_none() {
        return Err("an answer needs an option or a reply".into());
    }
    let answer = Answer {
        key: key.clone(),
        option,
        text,
        answered_at: now_rfc3339(),
    };
    relay.enqueue(&key, Action::Answer { answer });
    Ok(())
}

#[tauri::command]
pub async fn pair(
    relay: Relayed<'_>,
    relay_url: String,
    code: String,
    name: String,
) -> CommandResult {
    relay
        .pair(&relay_url, code.trim(), name.trim())
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn snooze(relay: Relayed<'_>, key: String, minutes: u32) -> CommandResult {
    known(&relay, &key)?;
    if !(1..=MAX_SNOOZE_MINUTES).contains(&minutes) {
        return Err("snooze between a minute and a week".into());
    }
    let until = chrono::Utc::now() + chrono::Duration::minutes(i64::from(minutes));
    let until = until.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    relay.enqueue(&key, Action::Snooze { until });
    Ok(())
}

#[tauri::command]
pub fn done(relay: Relayed<'_>, key: String) -> CommandResult {
    relay.enqueue(&key, Action::Done);
    Ok(())
}

#[tauri::command]
pub fn reopen(relay: Relayed<'_>, key: String) -> CommandResult {
    relay.enqueue(&key, Action::Reopen);
    Ok(())
}

#[tauri::command]
pub async fn finished_notes(relay: Relayed<'_>) -> CommandResult<Vec<NoteView>> {
    relay.finished_notes().await.map_err(|e| format!("{e:#}"))
}

#[tauri::command]
pub fn open_link(app: AppHandle, relay: Relayed<'_>, key: String) -> CommandResult {
    let note = known(&relay, &key)?;
    let link = note.note.link.ok_or_else(|| format!("{key} has no link"))?;
    if !is_web_link(&link) {
        return Err("only web links open".into());
    }
    app.opener()
        .open_url(link, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_url(app: AppHandle, url: String) -> CommandResult {
    if !is_web_link(&url) {
        return Err("only web links open".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn mute_source(relay: Relayed<'_>, source_id: String, muted: bool) {
    relay.update_settings(|s| {
        s.muted_sources.retain(|id| id != &source_id);
        if muted {
            s.muted_sources.push(source_id);
        }
    });
}

#[tauri::command]
pub fn set_presenting(app: AppHandle, relay: Relayed<'_>, presenting: bool) {
    relay.update_settings(|s| s.presenting = presenting);
    shell::sync_tray_items(&app);
}

#[tauri::command]
pub fn set_hit_regions(regions: State<'_, HitRegions>, rects: Vec<Rect>) {
    regions.set(rects);
}

#[tauri::command]
pub fn release_focus(regions: State<'_, HitRegions>) {
    regions.hold(false);
}

#[tauri::command]
pub fn show_panel(app: AppHandle, tab: String) -> CommandResult {
    if !TABS.contains(&tab.as_str()) {
        return Err(format!("no tab {tab}"));
    }
    shell::show_panel(&app, &tab, None).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn hide_panel(app: AppHandle) -> CommandResult {
    match app.get_webview_window(PANEL) {
        Some(panel) => panel.hide().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[tauri::command]
pub fn set_tray_lamp(app: AppHandle, color: Option<String>) -> CommandResult {
    let color = match color {
        Some(c) => Some(shell::parse_hex_color(&c).ok_or_else(|| format!("{c} is not #rrggbb"))?),
        None => None,
    };
    shell::set_tray_lamp(&app, color).map_err(|e| e.to_string())
}

#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SettingsPatch {
    on_screen: Option<OnScreen>,
    max_pinned: Option<u8>,
    quiet_hours: Option<QuietHours>,
    my_names: Option<Vec<String>>,
    launch_at_login: Option<bool>,
    pinned: Option<Vec<String>>,
    #[serde(deserialize_with = "present")]
    quiet_until: Option<Option<String>>,
}

fn present<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(d).map(Some)
}

#[tauri::command]
pub fn save_settings(app: AppHandle, relay: Relayed<'_>, patch: SettingsPatch) {
    let settings = relay.update_settings(|s| {
        if let Some(on_screen) = patch.on_screen {
            s.on_screen = on_screen;
        }
        if let Some(max_pinned) = patch.max_pinned {
            s.max_pinned = max_pinned;
        }
        if let Some(quiet_hours) = patch.quiet_hours {
            s.quiet_hours = quiet_hours;
        }
        if let Some(my_names) = patch.my_names {
            s.my_names = my_names;
        }
        if let Some(launch_at_login) = patch.launch_at_login {
            s.launch_at_login = launch_at_login;
        }
        if let Some(pinned) = patch.pinned {
            s.pinned = pinned;
        }
        if let Some(quiet_until) = patch.quiet_until {
            s.quiet_until = quiet_until;
        }
    });
    if patch.launch_at_login.is_some() {
        shell::set_launch_at_login(&app, settings.launch_at_login);
    }
    shell::sync_tray_items(&app);
}

#[tauri::command]
pub fn show_chat(app: AppHandle, chat: Option<String>) -> CommandResult {
    shell::show_chat(&app, chat.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn show_settings(app: AppHandle, page: String) -> CommandResult {
    if !PAGES.contains(&page.as_str()) {
        return Err(format!("no settings page {page}"));
    }
    shell::show_settings(&app, &page).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn unpair(relay: Relayed<'_>) -> CommandResult {
    relay.unpair().map_err(failed)
}

#[tauri::command]
pub async fn list_sources(relay: Relayed<'_>) -> CommandResult<Value> {
    relay
        .call(Method::GET, &["v1", "sources"], &[], None)
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn create_source(relay: Relayed<'_>, name: String) -> CommandResult<Value> {
    relay
        .call(
            Method::POST,
            &["v1", "sources"],
            &[],
            Some(json!({ "name": name.trim() })),
        )
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn rotate_source(
    relay: Relayed<'_>,
    source_id: String,
    hub_code: Option<String>,
) -> CommandResult<Value> {
    let hub_code = hub_code.filter(|c| !c.trim().is_empty());
    account::rotate_source(&relay, &source_id, hub_code.as_deref())
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn delete_source(relay: Relayed<'_>, source_id: String) -> CommandResult {
    relay
        .call(Method::DELETE, &["v1", "sources", &source_id], &[], None)
        .await
        .map(|_| ())
        .map_err(failed)
}

#[tauri::command]
pub async fn create_cli_token(relay: Relayed<'_>, name: String) -> CommandResult<Value> {
    relay
        .call(
            Method::POST,
            &["v1", "cli-tokens"],
            &[],
            Some(json!({ "name": name.trim() })),
        )
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn link_hub(relay: Relayed<'_>, hub_url: String, code: String) -> CommandResult<Linked> {
    account::link_hub(&relay, &hub_url, &code)
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn list_devices(relay: Relayed<'_>) -> CommandResult<Value> {
    relay
        .call(Method::GET, &["v1", "devices"], &[], None)
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn delete_device(relay: Relayed<'_>, device_id: String) -> CommandResult {
    relay
        .call(Method::DELETE, &["v1", "devices", &device_id], &[], None)
        .await
        .map(|_| ())
        .map_err(failed)
}

#[tauri::command]
pub async fn create_pairing_code(relay: Relayed<'_>) -> CommandResult<Value> {
    relay
        .call(Method::POST, &["v1", "pairing-codes"], &[], Some(json!({})))
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn chat_messages(
    relay: Relayed<'_>,
    chat: String,
    since: Option<i64>,
) -> CommandResult<Value> {
    relay
        .call(
            Method::GET,
            &["v1", "chats", &chat, "messages"],
            &[("since", since.unwrap_or(0).to_string())],
            None,
        )
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn send_message(relay: Relayed<'_>, chat: String, text: String) -> CommandResult<Value> {
    account::send_message(&relay, &chat, &text)
        .await
        .map_err(failed)
}

#[tauri::command]
pub async fn open_visual(
    app: AppHandle,
    relay: Relayed<'_>,
    key: String,
    html: String,
) -> CommandResult {
    let note = known(&relay, &key)?;
    let link = note.note.link.filter(|l| is_web_link(l));
    let format = visual::format_of(note.note.body.as_deref(), note.note.content.as_deref());
    visual::open(&app, key, note.note.title, link, format, html).map_err(failed)
}

#[tauri::command]
pub fn visual_frame(webview: Webview, frames: State<'_, Frames>) -> CommandResult<FrameInfo> {
    let id = visual::bar_frame(&webview)?;
    frames
        .info(id)
        .ok_or_else(|| "this visual is closed".into())
}

#[tauri::command]
pub fn visual_pin(webview: Webview, frames: State<'_, Frames>, pinned: bool) -> CommandResult {
    let id = visual::bar_frame(&webview)?;
    webview
        .window()
        .set_always_on_top(pinned)
        .map_err(|e| e.to_string())?;
    frames.set_pinned(id, pinned);
    Ok(())
}

#[tauri::command]
pub fn visual_open_browser(
    app: AppHandle,
    webview: Webview,
    frames: State<'_, Frames>,
) -> CommandResult {
    let id = visual::bar_frame(&webview)?;
    let (info, html) = frames.page(id).ok_or("this visual is closed")?;
    if let Some(link) = info.link {
        return app
            .opener()
            .open_url(link, None::<&str>)
            .map_err(|e| e.to_string());
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("visual-{id}.html"));
    std::fs::write(&path, html).map_err(|e| e.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn visual_close(webview: Webview) -> CommandResult {
    visual::bar_frame(&webview)?;
    webview.window().close().map_err(|e| e.to_string())
}
