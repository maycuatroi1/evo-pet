use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use evo_pet_protocol::ChatMessage;
use serde::Serialize;
use tokio::sync::broadcast;

use crate::store::NoteView;

const CAPACITY: usize = 256;

#[derive(Clone, Debug, Serialize)]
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

impl Event {
    pub fn seq(&self) -> i64 {
        match self {
            Self::Note { seq, .. } | Self::Message { seq, .. } | Self::Ready { seq } => *seq,
        }
    }
}

#[derive(Clone, Default)]
pub struct Hub {
    owners: Arc<Mutex<HashMap<String, broadcast::Sender<Arc<Event>>>>>,
}

impl Hub {
    pub fn subscribe(&self, owner_id: &str) -> broadcast::Receiver<Arc<Event>> {
        let mut owners = self.owners.lock().expect("hub lock");
        owners
            .entry(owner_id.to_string())
            .or_insert_with(|| broadcast::channel(CAPACITY).0)
            .subscribe()
    }

    pub fn publish(&self, owner_id: &str, event: Event) {
        let mut owners = self.owners.lock().expect("hub lock");
        if let Some(tx) = owners.get(owner_id) {
            if tx.send(Arc::new(event)).is_err() {
                owners.remove(owner_id);
            }
        }
    }
}
