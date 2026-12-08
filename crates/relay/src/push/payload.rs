use evo_pet_protocol::{ChatMessage, Kind, StepStatus};
use serde_json::{json, Value};

use super::live::LiveEvent;
use crate::store::NoteView;

const ALERT_BODY_CHARS: usize = 180;
const LIVE_DISMISS_AFTER_SECS: i64 = 15 * 60;
pub const LIVE_ATTRIBUTES_TYPE: &str = "NoteActivityAttributes";

fn truncate(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        return text.to_string();
    }
    let mut out: String = text.chars().take(max - 1).collect();
    out.push('…');
    out
}

fn kind_name(kind: Kind) -> &'static str {
    match kind {
        Kind::Decide => "decide",
        Kind::Do => "do",
        Kind::Fyi => "fyi",
        Kind::Step => "step",
        Kind::Visual => "visual",
    }
}

fn alert_body(view: &NoteView) -> String {
    match view.note.kind {
        Kind::Visual => "Visual".into(),
        Kind::Step => {
            let (done, total, current) = progress(view);
            match current {
                Some(label) => format!("{done}/{total}: {label}"),
                None => format!("{done}/{total}"),
            }
        }
        _ => view
            .note
            .body
            .as_deref()
            .map(|b| truncate(b, ALERT_BODY_CHARS))
            .unwrap_or_default(),
    }
}

fn source_name(view: &NoteView) -> Option<String> {
    view.note
        .source
        .clone()
        .or_else(|| view.source.as_ref().map(|s| s.name.clone()))
}

fn progress(view: &NoteView) -> (usize, usize, Option<String>) {
    let steps = view.note.steps.as_deref().unwrap_or_default();
    let done = steps
        .iter()
        .filter(|s| matches!(s.status, StepStatus::Done | StepStatus::Skipped))
        .count();
    let current = steps
        .iter()
        .find(|s| s.status == StepStatus::Failed)
        .or_else(|| steps.iter().find(|s| s.status == StepStatus::Running))
        .or_else(|| steps.iter().find(|s| s.status == StepStatus::Pending))
        .map(|s| s.label.clone());
    (done, steps.len(), current)
}

pub fn apns_note(view: &NoteView) -> Value {
    let urgent = view.note.urgent == Some(true);
    let mut alert = json!({ "title": view.note.title, "body": alert_body(view) });
    if let Some(source) = source_name(view) {
        alert["subtitle"] = json!(source);
    }
    let mut aps = json!({
        "alert": alert,
        "thread-id": view.note.key,
        "category": format!("note.{}", kind_name(view.note.kind)),
        "interruption-level": if urgent { "time-sensitive" } else { "active" },
        "mutable-content": 1,
    });
    if urgent {
        aps["sound"] = json!("default");
    }
    json!({
        "aps": aps,
        "evo_pet": { "type": "note", "key": view.note.key, "kind": kind_name(view.note.kind), "seq": view.seq },
    })
}

pub fn fcm_note(token: &str, view: &NoteView) -> Value {
    let urgent = view.note.urgent == Some(true);
    json!({
        "token": token,
        "notification": { "title": view.note.title, "body": alert_body(view) },
        "data": {
            "type": "note",
            "key": view.note.key,
            "kind": kind_name(view.note.kind),
            "urgent": urgent.to_string(),
            "seq": view.seq.to_string(),
        },
        "android": {
            "priority": if urgent { "high" } else { "normal" },
            "collapse_key": view.note.key,
            "notification": {
                "tag": view.note.key,
                "channel_id": if urgent { "urgent" } else { "notes" },
            },
        },
    })
}

pub fn apns_message(message: &ChatMessage, source: Option<&str>) -> Value {
    let title = message
        .name
        .as_deref()
        .or(source)
        .unwrap_or("evo-pet")
        .to_string();
    json!({
        "aps": {
            "alert": { "title": title, "body": truncate(&message.text, ALERT_BODY_CHARS) },
            "thread-id": format!("chat:{}", message.chat),
            "category": "chat",
        },
        "evo_pet": { "type": "message", "chat": message.chat, "id": message.id },
    })
}

pub fn fcm_message(token: &str, message: &ChatMessage, source: Option<&str>) -> Value {
    let title = message.name.as_deref().or(source).unwrap_or("evo-pet");
    json!({
        "token": token,
        "notification": { "title": title, "body": truncate(&message.text, ALERT_BODY_CHARS) },
        "data": { "type": "message", "chat": message.chat, "id": message.id },
        "android": {
            "priority": "high",
            "notification": { "tag": format!("chat:{}", message.chat), "channel_id": "chat" },
        },
    })
}

pub fn content_state(view: &NoteView) -> Value {
    let (done, total, current) = progress(view);
    let failed = view
        .note
        .steps
        .as_deref()
        .unwrap_or_default()
        .iter()
        .any(|s| s.status == StepStatus::Failed);
    json!({
        "title": view.note.title,
        "kind": kind_name(view.note.kind),
        "state": view.state,
        "urgent": view.note.urgent == Some(true),
        "done": done,
        "total": total,
        "current": current,
        "failed": failed,
    })
}

pub fn live(view: &NoteView, event: LiveEvent, now_secs: i64) -> Value {
    let mut aps = json!({
        "timestamp": now_secs,
        "content-state": content_state(view),
    });
    match event {
        LiveEvent::Start => {
            aps["event"] = json!("start");
            aps["attributes-type"] = json!(LIVE_ATTRIBUTES_TYPE);
            aps["attributes"] = json!({ "key": view.note.key, "source": source_name(view) });
            aps["alert"] = json!({ "title": view.note.title, "body": alert_body(view) });
        }
        LiveEvent::Update => {
            aps["event"] = json!("update");
            if view.note.urgent == Some(true) {
                aps["alert"] = json!({ "title": view.note.title, "body": alert_body(view) });
            }
        }
        LiveEvent::End => {
            aps["event"] = json!("end");
            aps["dismissal-date"] = json!(now_secs + LIVE_DISMISS_AFTER_SECS);
        }
    }
    json!({ "aps": aps })
}

#[cfg(test)]
mod tests {
    use evo_pet_protocol::{Note, Step};

    use super::*;

    fn step_view(statuses: &[StepStatus]) -> NoteView {
        let steps = statuses
            .iter()
            .enumerate()
            .map(|(i, status)| Step {
                id: format!("s{i}"),
                label: format!("Step {i}"),
                status: *status,
            })
            .collect();
        NoteView {
            note: Note {
                kind: Kind::Step,
                key: "deploy/1".into(),
                title: "Deploy".into(),
                body: None,
                source: None,
                link: None,
                urgent: None,
                due: None,
                options: None,
                recommended: None,
                reply: None,
                steps: Some(steps),
                content: None,
                size: None,
            },
            state: "open".into(),
            seq: 3,
            source: None,
            snoozed_until: None,
            answer: None,
            reply_status: None,
            closed: None,
            step_details: Default::default(),
            auto_done_at: None,
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn content_state_counts_progress_and_names_the_current_step() {
        let view = step_view(&[StepStatus::Done, StepStatus::Running, StepStatus::Pending]);
        let state = content_state(&view);
        assert_eq!(state["done"], 1);
        assert_eq!(state["total"], 3);
        assert_eq!(state["current"], "Step 1");
        assert_eq!(state["failed"], false);
    }

    #[test]
    fn start_carries_attributes_and_end_a_dismissal_date() {
        let view = step_view(&[StepStatus::Pending]);
        let start = live(&view, LiveEvent::Start, 100);
        assert_eq!(start["aps"]["event"], "start");
        assert_eq!(start["aps"]["attributes-type"], LIVE_ATTRIBUTES_TYPE);
        assert_eq!(start["aps"]["attributes"]["key"], "deploy/1");
        let end = live(&view, LiveEvent::End, 100);
        assert_eq!(end["aps"]["event"], "end");
        assert_eq!(end["aps"]["dismissal-date"], 100 + LIVE_DISMISS_AFTER_SECS);
    }

    #[test]
    fn truncates_long_alert_bodies() {
        let text = "x".repeat(500);
        assert_eq!(truncate(&text, 10).chars().count(), 10);
    }
}
