use std::path::PathBuf;

use evo_pet_protocol::Answer;
use serde::{Deserialize, Serialize};

use crate::config::write_json;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Action {
    Answer { answer: Answer },
    Snooze { until: String },
    Done,
    Reopen,
}

impl Action {
    pub fn endpoint(&self) -> &'static str {
        match self {
            Self::Answer { .. } => "answer",
            Self::Snooze { .. } => "snooze",
            Self::Done => "done",
            Self::Reopen => "reopen",
        }
    }

    pub fn body(&self) -> Option<serde_json::Value> {
        match self {
            Self::Answer { answer } => Some(serde_json::to_value(answer).expect("serializable")),
            Self::Snooze { until } => Some(serde_json::json!({ "until": until })),
            Self::Done | Self::Reopen => None,
        }
    }

    fn supersedes(&self, other: &Action) -> bool {
        !matches!(self, Self::Answer { .. }) && !matches!(other, Self::Answer { .. })
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Queued {
    pub id: u64,
    pub key: String,
    #[serde(flatten)]
    pub action: Action,
    pub queued_at: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Delivered,
    Rejected,
    Retry,
}

pub fn classify(status: u16) -> Outcome {
    match status {
        200..=299 => Outcome::Delivered,
        401 | 403 | 408 | 425 | 429 => Outcome::Retry,
        400..=499 => Outcome::Rejected,
        _ => Outcome::Retry,
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Saved {
    next_id: u64,
    items: Vec<Queued>,
}

pub struct Outbox {
    path: Option<PathBuf>,
    saved: Saved,
}

impl Outbox {
    pub fn open(path: PathBuf) -> Self {
        let saved = std::fs::read(&path)
            .ok()
            .and_then(|raw| serde_json::from_slice(&raw).ok())
            .unwrap_or_default();
        Self {
            path: Some(path),
            saved,
        }
    }

    #[cfg(test)]
    pub fn in_memory() -> Self {
        Self {
            path: None,
            saved: Saved::default(),
        }
    }

    pub fn items(&self) -> &[Queued] {
        &self.saved.items
    }

    pub fn front(&self) -> Option<&Queued> {
        self.saved.items.first()
    }

    pub fn push(&mut self, key: &str, action: Action, queued_at: String) -> u64 {
        self.saved
            .items
            .retain(|q| !(q.key == key && action.supersedes(&q.action)));
        self.saved.next_id += 1;
        let id = self.saved.next_id;
        self.saved.items.push(Queued {
            id,
            key: key.to_string(),
            action,
            queued_at,
        });
        self.save();
        id
    }

    pub fn remove(&mut self, id: u64) -> Option<Queued> {
        let index = self.saved.items.iter().position(|q| q.id == id)?;
        let item = self.saved.items.remove(index);
        self.save();
        Some(item)
    }

    fn save(&self) {
        if let Some(path) = &self.path {
            if let Err(e) = write_json(path, &self.saved, true) {
                log::warn!("could not save the outbox: {e}");
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn answer(key: &str, option: &str) -> Action {
        Action::Answer {
            answer: Answer {
                key: key.into(),
                option: Some(option.into()),
                text: None,
                answered_at: "2026-12-01T10:00:00Z".into(),
            },
        }
    }

    #[test]
    fn statuses_split_into_delivered_rejected_and_retry() {
        assert_eq!(classify(200), Outcome::Delivered);
        assert_eq!(classify(409), Outcome::Rejected);
        assert_eq!(classify(404), Outcome::Rejected);
        assert_eq!(classify(422), Outcome::Rejected);
        assert_eq!(classify(429), Outcome::Retry);
        assert_eq!(classify(401), Outcome::Retry);
        assert_eq!(classify(502), Outcome::Retry);
    }

    #[test]
    fn keeps_order_and_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("outbox.json");
        let mut outbox = Outbox::open(path.clone());
        let first = outbox.push("a", answer("a", "yes"), "t1".into());
        outbox.push("b", Action::Done, "t2".into());
        let reopened = Outbox::open(path);
        assert_eq!(reopened.items().len(), 2);
        assert_eq!(reopened.front().unwrap().id, first);
        assert_eq!(reopened.items()[1].action, Action::Done);
    }

    #[test]
    fn a_later_state_change_replaces_an_earlier_one_but_answers_stay() {
        let mut outbox = Outbox::in_memory();
        outbox.push("a", answer("a", "yes"), "t1".into());
        outbox.push(
            "a",
            Action::Snooze {
                until: "2026-12-01T11:00:00Z".into(),
            },
            "t2".into(),
        );
        outbox.push("a", Action::Done, "t3".into());
        let actions: Vec<_> = outbox.items().iter().map(|q| q.action.endpoint()).collect();
        assert_eq!(actions, ["answer", "done"]);
    }

    #[test]
    fn bodies_match_the_relay_api() {
        assert_eq!(
            Action::Snooze {
                until: "2026-12-01T11:00:00Z".into()
            }
            .body(),
            Some(serde_json::json!({"until": "2026-12-01T11:00:00Z"}))
        );
        assert_eq!(Action::Done.body(), None);
        let body = answer("a", "yes").body().unwrap();
        assert_eq!(body["option"], "yes");
        assert_eq!(body["key"], "a");
    }
}
