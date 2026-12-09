use chrono::{Datelike, Timelike};
use serde::Serialize;

use crate::config::{QuietHours, Settings};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quiet {
    pub active: bool,
    pub schedule: bool,
    pub focus: Option<bool>,
}

impl Quiet {
    pub fn allows(&self, urgent: bool, settings: &Settings) -> bool {
        !self.active || (urgent && settings.quiet_hours.allow_urgent)
    }
}

pub fn parse_clock(hhmm: &str) -> Option<u32> {
    let (h, m) = hhmm.trim().split_once(':')?;
    let digits = |s: &str| s.bytes().all(|b| b.is_ascii_digit());
    if !(1..=2).contains(&h.len()) || m.len() != 2 || !digits(h) || !digits(m) {
        return None;
    }
    let (h, m): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    (h < 24 && m < 60).then_some(h * 60 + m)
}

pub fn in_schedule(q: &QuietHours, weekday_from_sunday: u32, minute: u32) -> bool {
    if !q.enabled {
        return false;
    }
    let (Some(start), Some(end)) = (parse_clock(&q.start), parse_clock(&q.end)) else {
        return false;
    };
    let on = |day: u32| q.days.iter().any(|d| u32::from(*d) == day);
    if start == end {
        return false;
    }
    if start < end {
        return on(weekday_from_sunday) && minute >= start && minute < end;
    }
    if minute >= start {
        return on(weekday_from_sunday);
    }
    minute < end && on((weekday_from_sunday + 6) % 7)
}

pub fn quiet_until(settings: &Settings, now: chrono::DateTime<chrono::Local>) -> bool {
    settings
        .quiet_until
        .as_deref()
        .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok())
        .is_some_and(|until| until > now)
}

pub fn evaluate(settings: &Settings, focus: Option<bool>) -> Quiet {
    let now = chrono::Local::now();
    let schedule = in_schedule(
        &settings.quiet_hours,
        now.weekday().num_days_from_sunday(),
        now.hour() * 60 + now.minute(),
    );
    let follows = settings.quiet_hours.follow_focus && focus == Some(true);
    Quiet {
        active: schedule || follows || quiet_until(settings, now),
        schedule,
        focus,
    }
}

#[cfg(target_os = "linux")]
pub fn focus_mode() -> Option<bool> {
    let out = std::process::Command::new("gsettings")
        .args(["get", "org.gnome.desktop.notifications", "show-banners"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    match String::from_utf8_lossy(&out.stdout).trim() {
        "false" => Some(true),
        "true" => Some(false),
        _ => None,
    }
}

#[cfg(target_os = "macos")]
pub fn focus_mode() -> Option<bool> {
    let home = std::env::var_os("HOME")?;
    let path = std::path::Path::new(&home).join("Library/DoNotDisturb/DB/Assertions.json");
    let raw = std::fs::read(path).ok()?;
    let doc: serde_json::Value = serde_json::from_slice(&raw).ok()?;
    let records = doc["data"].as_array()?.iter().any(|entry| {
        entry["storeAssertionRecords"]
            .as_array()
            .is_some_and(|r| !r.is_empty())
    });
    Some(records)
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
pub fn focus_mode() -> Option<bool> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hours(start: &str, end: &str, days: &[u8]) -> QuietHours {
        QuietHours {
            enabled: true,
            start: start.into(),
            end: end.into(),
            days: days.to_vec(),
            ..QuietHours::default()
        }
    }

    #[test]
    fn clocks_parse_as_minutes_of_the_day() {
        assert_eq!(parse_clock("22:00"), Some(1320));
        assert_eq!(parse_clock("7:05"), Some(425));
        assert_eq!(parse_clock("24:00"), None);
        assert_eq!(parse_clock("12:5"), None);
        assert_eq!(parse_clock("noon"), None);
    }

    #[test]
    fn an_overnight_window_belongs_to_the_day_it_starts() {
        let q = hours("22:00", "07:00", &[5]);
        assert!(in_schedule(&q, 5, 23 * 60));
        assert!(in_schedule(&q, 6, 6 * 60));
        assert!(!in_schedule(&q, 6, 23 * 60));
        assert!(!in_schedule(&q, 5, 6 * 60));
        assert!(!in_schedule(&q, 5, 12 * 60));
    }

    #[test]
    fn a_daytime_window_and_a_disabled_schedule() {
        let q = hours("12:00", "13:00", &[1, 2, 3, 4, 5]);
        assert!(in_schedule(&q, 1, 12 * 60 + 30));
        assert!(!in_schedule(&q, 0, 12 * 60 + 30));
        assert!(!in_schedule(&q, 1, 13 * 60));
        let off = QuietHours {
            enabled: false,
            ..q
        };
        assert!(!in_schedule(&off, 1, 12 * 60 + 30));
    }

    #[test]
    fn urgent_notes_still_wake_pip_unless_the_owner_turned_it_off() {
        let mut settings = Settings::default();
        let quiet = Quiet {
            active: true,
            schedule: true,
            focus: None,
        };
        assert!(quiet.allows(true, &settings));
        assert!(!quiet.allows(false, &settings));
        settings.quiet_hours.allow_urgent = false;
        assert!(!quiet.allows(true, &settings));
        assert!(Quiet::default().allows(false, &settings));
    }

    #[test]
    fn focus_mode_counts_only_when_followed() {
        let mut settings = Settings::default();
        assert!(evaluate(&settings, Some(true)).active);
        settings.quiet_hours.follow_focus = false;
        assert!(!evaluate(&settings, Some(true)).active);
        assert!(!evaluate(&settings, None).active);
    }

    #[test]
    fn quiet_until_lasts_until_its_time() {
        let now = chrono::Local::now();
        let mut settings = Settings::default();
        assert!(!quiet_until(&settings, now));
        settings.quiet_until = Some((now + chrono::Duration::minutes(30)).to_rfc3339());
        assert!(quiet_until(&settings, now));
        assert!(evaluate(&settings, None).active);
        settings.quiet_until = Some((now - chrono::Duration::minutes(1)).to_rfc3339());
        assert!(!quiet_until(&settings, now));
    }
}
