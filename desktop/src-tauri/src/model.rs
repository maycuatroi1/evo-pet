use std::collections::BTreeMap;

use evo_pet_protocol::{Answer, ChatMessage, Kind, Note};
use serde::{Deserialize, Serialize};

pub const OPEN: &str = "open";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SourceRef {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Closed {
    pub reason: String,
    #[serde(default)]
    pub text: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteView {
    pub note: Note,
    pub state: String,
    pub seq: i64,
    #[serde(default)]
    pub source: Option<SourceRef>,
    #[serde(default)]
    pub snoozed_until: Option<String>,
    #[serde(default)]
    pub answer: Option<Answer>,
    #[serde(default)]
    pub reply_status: Option<String>,
    #[serde(default)]
    pub closed: Option<Closed>,
    #[serde(default)]
    pub step_details: BTreeMap<String, String>,
    #[serde(default)]
    pub auto_done_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

impl NoteView {
    pub fn key(&self) -> &str {
        &self.note.key
    }

    pub fn is_open(&self) -> bool {
        self.state == OPEN
    }

    pub fn urgent(&self) -> bool {
        self.note.urgent.unwrap_or(false)
    }

    pub fn source_id(&self) -> Option<&str> {
        self.source.as_ref().map(|s| s.id.as_str())
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Event {
    Note {
        seq: i64,
        note: Box<NoteView>,
    },
    Message {
        seq: i64,
        source_id: String,
        message: ChatMessage,
    },
    Ready {
        seq: i64,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Chat {
    pub id: String,
    pub source: SourceRef,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct ChatSummary {
    pub id: String,
    pub source: SourceRef,
    pub last: Option<ChatMessage>,
}

pub fn kind_name(kind: Kind) -> &'static str {
    match kind {
        Kind::Decide => "Decide",
        Kind::Do => "Do",
        Kind::Fyi => "FYI",
        Kind::Step => "Step",
        Kind::Visual => "Visual",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_relay_note_event() {
        let raw = r#"{"type":"note","seq":7,"note":{"note":{"kind":"decide","key":"deploy/42",
            "title":"Deploy?","options":[{"id":"now","label":"Now"}],"urgent":true},
            "state":"open","seq":7,"source":{"id":"s1","name":"ci"},
            "created_at":"2026-12-01T10:00:00Z","updated_at":"2026-12-01T10:00:00Z"}}"#;
        let Event::Note { seq, note } = serde_json::from_str(raw).unwrap() else {
            panic!("not a note event");
        };
        assert_eq!(seq, 7);
        assert_eq!(note.key(), "deploy/42");
        assert!(note.is_open());
        assert!(note.urgent());
        assert_eq!(note.source_id(), Some("s1"));
    }

    #[test]
    fn reads_ready_and_message_events() {
        let ready: Event = serde_json::from_str(r#"{"type":"ready","seq":3}"#).unwrap();
        assert!(matches!(ready, Event::Ready { seq: 3 }));
        let message: Event = serde_json::from_str(
            r#"{"type":"message","seq":4,"source_id":"s1","message":{"id":"m1","chat":"ops",
            "from":"source","text":"hi","sent_at":"2026-12-01T10:00:00Z"}}"#,
        )
        .unwrap();
        assert!(matches!(message, Event::Message { seq: 4, .. }));
    }
}
