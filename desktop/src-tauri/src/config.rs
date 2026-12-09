use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use evo_pet_protocol::Kind;
use serde::{Deserialize, Serialize};

pub const DEFAULT_MAX_PINNED: u8 = 3;
pub const MAX_PINNED_LIMIT: u8 = 8;
const MAX_HAND_PINNED: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct OnScreen {
    pub decide: bool,
    #[serde(rename = "do")]
    pub do_: bool,
    pub fyi: bool,
    pub step: bool,
    pub visual: bool,
}

impl Default for OnScreen {
    fn default() -> Self {
        Self {
            decide: true,
            do_: true,
            fyi: false,
            step: true,
            visual: false,
        }
    }
}

impl OnScreen {
    pub fn pins(&self, kind: Kind) -> bool {
        match kind {
            Kind::Decide => self.decide,
            Kind::Do => self.do_,
            Kind::Fyi => self.fyi,
            Kind::Step => self.step,
            Kind::Visual => self.visual,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct QuietHours {
    pub enabled: bool,
    pub start: String,
    pub end: String,
    pub days: Vec<u8>,
    pub allow_urgent: bool,
    pub follow_focus: bool,
}

impl Default for QuietHours {
    fn default() -> Self {
        Self {
            enabled: false,
            start: "22:00".into(),
            end: "07:00".into(),
            days: (0..7).collect(),
            allow_urgent: true,
            follow_focus: true,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub relay_url: Option<String>,
    pub on_screen: OnScreen,
    pub max_pinned: u8,
    pub muted_sources: Vec<String>,
    pub presenting: bool,
    pub launch_at_login: bool,
    pub quiet_hours: QuietHours,
    pub my_names: Vec<String>,
    pub pinned: Vec<String>,
    pub quiet_until: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            relay_url: None,
            on_screen: OnScreen::default(),
            max_pinned: DEFAULT_MAX_PINNED,
            muted_sources: Vec::new(),
            presenting: false,
            launch_at_login: true,
            quiet_hours: QuietHours::default(),
            my_names: Vec::new(),
            pinned: Vec::new(),
            quiet_until: None,
        }
    }
}

impl Settings {
    pub fn normalized(mut self) -> Self {
        self.max_pinned = self.max_pinned.clamp(1, MAX_PINNED_LIMIT);
        self.muted_sources.sort();
        self.muted_sources.dedup();
        self.relay_url = self
            .relay_url
            .map(|u| u.trim().trim_end_matches('/').to_string())
            .filter(|u| !u.is_empty());
        self.quiet_hours.days.retain(|d| *d < 7);
        self.quiet_hours.days.sort_unstable();
        self.quiet_hours.days.dedup();
        self.my_names = self
            .my_names
            .iter()
            .map(|n| n.trim().trim_start_matches('@').to_string())
            .filter(|n| !n.is_empty())
            .collect();
        self.my_names.dedup();
        let mut seen = std::collections::HashSet::new();
        let mut pinned: Vec<String> = std::mem::take(&mut self.pinned)
            .into_iter()
            .rev()
            .filter(|k| !k.is_empty() && seen.insert(k.clone()))
            .take(MAX_HAND_PINNED)
            .collect();
        pinned.reverse();
        self.pinned = pinned;
        self.quiet_until = self
            .quiet_until
            .filter(|t| chrono::DateTime::parse_from_rfc3339(t).is_ok());
        self
    }

    pub fn is_muted(&self, source_id: Option<&str>) -> bool {
        source_id.is_some_and(|id| self.muted_sources.iter().any(|m| m == id))
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Credentials {
    pub device_token: Option<String>,
}

pub struct ConfigStore {
    dir: PathBuf,
}

const SETTINGS_FILE: &str = "settings.json";
const CREDENTIALS_FILE: &str = "credentials.json";

impl ConfigStore {
    pub fn new(dir: impl Into<PathBuf>) -> Self {
        Self { dir: dir.into() }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn load_settings(&self) -> Settings {
        read_json::<Settings>(&self.dir.join(SETTINGS_FILE))
            .unwrap_or_default()
            .normalized()
    }

    pub fn save_settings(&self, settings: &Settings) -> std::io::Result<()> {
        write_json(&self.dir.join(SETTINGS_FILE), settings, false)
    }

    pub fn load_credentials(&self) -> Credentials {
        read_json(&self.dir.join(CREDENTIALS_FILE)).unwrap_or_default()
    }

    pub fn save_credentials(&self, credentials: &Credentials) -> std::io::Result<()> {
        write_json(&self.dir.join(CREDENTIALS_FILE), credentials, true)
    }
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let raw = fs::read(path).ok()?;
    match serde_json::from_slice(&raw) {
        Ok(value) => Some(value),
        Err(e) => {
            log::warn!("ignoring unreadable {}: {e}", path.display());
            None
        }
    }
}

pub fn write_json<T: Serialize>(path: &Path, value: &T, private: bool) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("json.tmp");
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    if private {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    #[cfg(not(unix))]
    let _ = private;
    let mut file = options.open(&tmp)?;
    file.write_all(&serde_json::to_vec_pretty(value).expect("serializable"))?;
    file.sync_all()?;
    fs::rename(&tmp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_pin_urgent_work_and_keep_news_in_the_tray() {
        let s = Settings::default();
        assert!(s.on_screen.pins(Kind::Decide));
        assert!(s.on_screen.pins(Kind::Do));
        assert!(s.on_screen.pins(Kind::Step));
        assert!(!s.on_screen.pins(Kind::Fyi));
        assert!(!s.on_screen.pins(Kind::Visual));
        assert_eq!(s.max_pinned, 3);
        assert!(s.launch_at_login);
    }

    #[test]
    fn settings_round_trip_and_tolerate_missing_fields() {
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(dir.path());
        assert_eq!(store.load_settings(), Settings::default());
        fs::write(
            dir.path().join(SETTINGS_FILE),
            r#"{"relayUrl":" https://pet.example.com/ ","maxPinned":40,"onScreen":{"fyi":true}}"#,
        )
        .unwrap();
        let s = store.load_settings();
        assert_eq!(s.relay_url.as_deref(), Some("https://pet.example.com"));
        assert_eq!(s.max_pinned, MAX_PINNED_LIMIT);
        assert!(s.on_screen.fyi && s.on_screen.decide);
        store.save_settings(&s).unwrap();
        assert_eq!(store.load_settings(), s);
    }

    #[cfg(unix)]
    #[test]
    fn credentials_are_private_to_the_user() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::new(dir.path());
        store
            .save_credentials(&Credentials {
                device_token: Some("evp_d_x".into()),
            })
            .unwrap();
        let mode = fs::metadata(dir.path().join(CREDENTIALS_FILE))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        assert_eq!(
            store.load_credentials().device_token.as_deref(),
            Some("evp_d_x")
        );
    }

    #[test]
    fn quiet_hours_keep_valid_days_and_names_lose_the_at_sign() {
        let s = Settings {
            quiet_hours: QuietHours {
                days: vec![6, 1, 9, 1],
                ..QuietHours::default()
            },
            my_names: vec![" @an ".into(), String::new()],
            ..Settings::default()
        }
        .normalized();
        assert_eq!(s.quiet_hours.days, vec![1, 6]);
        assert_eq!(s.my_names, vec!["an".to_string()]);
        assert!(Settings::default().quiet_hours.allow_urgent);
    }

    #[test]
    fn hand_pins_keep_the_newest_and_a_bad_quiet_until_is_dropped() {
        let s = Settings {
            pinned: (0..70)
                .map(|i| format!("k{i}"))
                .chain(["k3".to_string()])
                .collect(),
            quiet_until: Some("tomorrow".into()),
            ..Settings::default()
        }
        .normalized();
        assert_eq!(s.pinned.len(), 64);
        assert_eq!(s.pinned.last().map(String::as_str), Some("k3"));
        assert_eq!(s.pinned.first().map(String::as_str), Some("k7"));
        assert_eq!(s.quiet_until, None);
        let kept = Settings {
            quiet_until: Some("2026-12-10T07:00:00+07:00".into()),
            ..Settings::default()
        }
        .normalized();
        assert!(kept.quiet_until.is_some());
    }

    #[test]
    fn muting_matches_the_source_id() {
        let s = Settings {
            muted_sources: vec!["s1".into()],
            ..Settings::default()
        };
        assert!(s.is_muted(Some("s1")));
        assert!(!s.is_muted(Some("s2")));
        assert!(!s.is_muted(None));
    }
}
