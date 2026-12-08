use std::sync::Arc;

use evo_pet_protocol::Answer;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::clickthrough::{HitRegions, Rect};
use crate::model::NoteView;
use crate::outbox::Action;
use crate::relay::{now_rfc3339, Relay, Snapshot};
use crate::shell::{self, PANEL, TABS};

type Relayed<'a> = State<'a, Arc<Relay>>;
type CommandResult<T = ()> = Result<T, String>;

const MAX_REPLY_CHARS: usize = 4000;
const MAX_SNOOZE_MINUTES: u32 = 7 * 24 * 60;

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
    if !(link.starts_with("https://") || link.starts_with("http://")) {
        return Err("only web links open".into());
    }
    app.opener()
        .open_url(link, None::<&str>)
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
