use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::Value;
use tokio::sync::mpsc::UnboundedSender;
use tokio::time::Instant;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LiveEvent {
    Start,
    Update,
    End,
}

#[derive(Clone, Debug)]
pub struct LiveUpdate {
    pub token: String,
    pub event: LiveEvent,
    pub urgent: bool,
    pub payload: Value,
}

#[derive(Clone, Debug, PartialEq)]
pub struct LiveSend {
    pub token: String,
    pub priority: u8,
    pub payload: Value,
}

#[derive(Default)]
struct Slot {
    last_sent: Option<Instant>,
    last_high: Option<Instant>,
    pending: Option<LiveUpdate>,
    armed: bool,
}

struct Shared {
    slots: Mutex<HashMap<String, Slot>>,
    out: UnboundedSender<LiveSend>,
    interval: Duration,
    high_interval: Duration,
}

// iOS throttles Live Activity pushes over budget: coalesce per token, ration priority 10.
#[derive(Clone)]
pub struct Batcher(Arc<Shared>);

impl Shared {
    fn emit(&self, slot: &mut Slot, update: LiveUpdate, now: Instant) {
        let high_allowed = slot
            .last_high
            .map_or(true, |t| now.duration_since(t) >= self.high_interval);
        let wants_high = update.urgent || update.event != LiveEvent::Update;
        let priority = if wants_high && high_allowed {
            slot.last_high = Some(now);
            10
        } else {
            5
        };
        slot.last_sent = Some(now);
        let _ = self.out.send(LiveSend {
            token: update.token,
            priority,
            payload: update.payload,
        });
    }
}

impl Batcher {
    pub fn new(
        out: UnboundedSender<LiveSend>,
        interval: Duration,
        high_interval: Duration,
    ) -> Self {
        Self(Arc::new(Shared {
            slots: Mutex::new(HashMap::new()),
            out,
            interval,
            high_interval,
        }))
    }

    pub fn submit(&self, update: LiveUpdate) {
        let now = Instant::now();
        let shared = &self.0;
        let mut slots = shared.slots.lock().expect("live slots lock");
        let token = update.token.clone();
        let slot = slots.entry(token.clone()).or_default();
        match update.event {
            LiveEvent::End => {
                slot.pending = None;
                shared.emit(slot, update, now);
                slots.remove(&token);
            }
            LiveEvent::Start => shared.emit(slot, update, now),
            LiveEvent::Update => {
                let ready = slot
                    .last_sent
                    .map_or(true, |t| now.duration_since(t) >= shared.interval);
                if ready && !slot.armed {
                    shared.emit(slot, update, now);
                    return;
                }
                slot.pending = Some(update);
                if !slot.armed {
                    slot.armed = true;
                    let at = slot.last_sent.map_or(now, |t| t + shared.interval);
                    let shared = Arc::clone(shared);
                    tokio::spawn(async move {
                        tokio::time::sleep_until(at).await;
                        let mut slots = shared.slots.lock().expect("live slots lock");
                        if let Some(slot) = slots.get_mut(&token) {
                            slot.armed = false;
                            if let Some(pending) = slot.pending.take() {
                                shared.emit(slot, pending, Instant::now());
                            }
                        }
                    });
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use tokio::sync::mpsc;

    use super::*;

    fn update(n: u32, event: LiveEvent, urgent: bool) -> LiveUpdate {
        LiveUpdate {
            token: "tok".into(),
            event,
            urgent,
            payload: json!({ "n": n }),
        }
    }

    #[tokio::test(start_paused = true)]
    async fn coalesces_updates_within_the_interval() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let batcher = Batcher::new(tx, Duration::from_secs(10), Duration::from_secs(60));
        batcher.submit(update(1, LiveEvent::Update, false));
        assert_eq!(rx.try_recv().unwrap().payload, json!({ "n": 1 }));
        for n in 2..=5 {
            batcher.submit(update(n, LiveEvent::Update, false));
        }
        assert!(rx.try_recv().is_err());
        tokio::time::sleep(Duration::from_secs(9)).await;
        assert!(rx.try_recv().is_err());
        tokio::time::sleep(Duration::from_secs(2)).await;
        let sent = rx.try_recv().unwrap();
        assert_eq!(sent.payload, json!({ "n": 5 }));
        assert_eq!(sent.priority, 5);
        assert!(rx.try_recv().is_err());
    }

    #[tokio::test(start_paused = true)]
    async fn end_flushes_at_once_and_drops_pending() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let batcher = Batcher::new(tx, Duration::from_secs(10), Duration::from_secs(60));
        batcher.submit(update(1, LiveEvent::Update, false));
        batcher.submit(update(2, LiveEvent::Update, false));
        batcher.submit(update(3, LiveEvent::End, false));
        assert_eq!(rx.try_recv().unwrap().payload, json!({ "n": 1 }));
        let end = rx.try_recv().unwrap();
        assert_eq!(end.payload, json!({ "n": 3 }));
        assert_eq!(end.priority, 10);
        tokio::time::sleep(Duration::from_secs(20)).await;
        assert!(rx.try_recv().is_err());
    }

    #[tokio::test(start_paused = true)]
    async fn high_priority_is_rationed() {
        let (tx, mut rx) = mpsc::unbounded_channel();
        let batcher = Batcher::new(tx, Duration::from_secs(1), Duration::from_secs(60));
        batcher.submit(update(1, LiveEvent::Update, true));
        assert_eq!(rx.try_recv().unwrap().priority, 10);
        tokio::time::sleep(Duration::from_secs(2)).await;
        batcher.submit(update(2, LiveEvent::Update, true));
        assert_eq!(rx.try_recv().unwrap().priority, 5);
        tokio::time::sleep(Duration::from_secs(60)).await;
        batcher.submit(update(3, LiveEvent::Update, true));
        assert_eq!(rx.try_recv().unwrap().priority, 10);
    }
}
