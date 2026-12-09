use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Manager, Runtime};

pub const OVERLAY: &str = "overlay";
const POLL: Duration = Duration::from_millis(40);

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    pub fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.width && y < self.y + self.height
    }
}

pub fn hit(rects: &[Rect], x: f64, y: f64) -> bool {
    rects.iter().any(|r| r.contains(x, y))
}

#[derive(Default)]
pub struct HitRegions {
    rects: Mutex<Vec<Rect>>,
    held: AtomicBool,
}

impl HitRegions {
    pub fn set(&self, rects: Vec<Rect>) {
        *self.rects.lock().expect("regions lock") = rects;
    }

    pub fn hold(&self, held: bool) {
        self.held.store(held, Ordering::SeqCst);
    }

    pub fn is_held(&self) -> bool {
        self.held.load(Ordering::SeqCst)
    }

    fn interactive_at(&self, x: f64, y: f64) -> bool {
        self.is_held() || hit(&self.rects.lock().expect("regions lock"), x, y)
    }
}

pub fn spawn<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || {
        let mut interactive: Option<bool> = None;
        loop {
            std::thread::sleep(POLL);
            let Some(window) = app.get_webview_window(OVERLAY) else {
                continue;
            };
            if !window.is_visible().unwrap_or(false) {
                continue;
            }
            let (Ok(cursor), Ok(origin), Ok(scale)) = (
                window.cursor_position(),
                window.inner_position(),
                window.scale_factor(),
            ) else {
                continue;
            };
            let x = (cursor.x - f64::from(origin.x)) / scale;
            let y = (cursor.y - f64::from(origin.y)) / scale;
            let now = app.state::<HitRegions>().interactive_at(x, y);
            if interactive != Some(now) && window.set_ignore_cursor_events(!now).is_ok() {
                interactive = Some(now);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_drawn_regions_take_the_pointer() {
        let rects = [
            Rect {
                x: 100.0,
                y: 100.0,
                width: 320.0,
                height: 120.0,
            },
            Rect {
                x: 400.0,
                y: 500.0,
                width: 96.0,
                height: 96.0,
            },
        ];
        assert!(hit(&rects, 100.0, 100.0));
        assert!(hit(&rects, 450.0, 550.0));
        assert!(!hit(&rects, 420.0, 100.0));
        assert!(!hit(&rects, 50.0, 50.0));
        assert!(!hit(&[], 0.0, 0.0));
    }

    #[test]
    fn holding_makes_the_whole_overlay_interactive() {
        let regions = HitRegions::default();
        assert!(!regions.interactive_at(5.0, 5.0));
        regions.hold(true);
        assert!(regions.interactive_at(5.0, 5.0));
        regions.hold(false);
        regions.set(vec![Rect {
            x: 0.0,
            y: 0.0,
            width: 10.0,
            height: 10.0,
        }]);
        assert!(regions.interactive_at(5.0, 5.0));
    }
}
