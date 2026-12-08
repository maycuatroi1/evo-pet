use crate::config::Settings;
use crate::model::NoteView;
use crate::quiet::Quiet;

pub fn pins(note: &NoteView, settings: &Settings) -> bool {
    note.is_open()
        && !settings.is_muted(note.source_id())
        && (note.urgent() || settings.on_screen.pins(note.note.kind))
}

pub fn should_alert(
    previous: Option<&NoteView>,
    next: &NoteView,
    settings: &Settings,
    quiet: Quiet,
) -> bool {
    if !pins(next, settings)
        || (settings.presenting && !next.urgent())
        || !quiet.allows(next.urgent(), settings)
    {
        return false;
    }
    match previous {
        None => true,
        Some(prev) => !prev.is_open() || (next.urgent() && !prev.urgent()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(kind: &str, state: &str, urgent: bool) -> NoteView {
        serde_json::from_value(serde_json::json!({
            "note": {"kind": kind, "key": "k", "title": "T", "urgent": urgent,
                     "options": [{"id": "a", "label": "A"}],
                     "steps": [{"id": "s", "label": "S"}], "body": "x"},
            "state": state, "seq": 1, "source": {"id": "s1", "name": "ci"},
            "created_at": "2026-12-01T10:00:00Z", "updated_at": "2026-12-01T10:00:00Z"
        }))
        .unwrap()
    }

    #[test]
    fn new_pinned_kinds_alert_and_tray_kinds_do_not() {
        let s = Settings::default();
        assert!(should_alert(
            None,
            &note("decide", "open", false),
            &s,
            Quiet::default()
        ));
        assert!(should_alert(
            None,
            &note("step", "open", false),
            &s,
            Quiet::default()
        ));
        assert!(!should_alert(
            None,
            &note("fyi", "open", false),
            &s,
            Quiet::default()
        ));
        assert!(should_alert(
            None,
            &note("fyi", "open", true),
            &s,
            Quiet::default()
        ));
    }

    #[test]
    fn updates_alert_only_when_a_note_reopens_or_turns_urgent() {
        let s = Settings::default();
        let open = note("do", "open", false);
        assert!(!should_alert(Some(&open), &open, &s, Quiet::default()));
        assert!(should_alert(
            Some(&note("do", "snoozed", false)),
            &open,
            &s,
            Quiet::default()
        ));
        assert!(should_alert(
            Some(&open),
            &note("do", "open", true),
            &s,
            Quiet::default()
        ));
        assert!(!should_alert(
            None,
            &note("do", "done", false),
            &s,
            Quiet::default()
        ));
    }

    #[test]
    fn quiet_hours_let_only_urgent_notes_through() {
        let s = Settings::default();
        let quiet = Quiet {
            active: true,
            schedule: true,
            focus: None,
        };
        assert!(!should_alert(
            None,
            &note("decide", "open", false),
            &s,
            quiet
        ));
        assert!(should_alert(None, &note("decide", "open", true), &s, quiet));
    }

    #[test]
    fn muted_sources_and_presenting_stay_quiet() {
        let muted = Settings {
            muted_sources: vec!["s1".into()],
            ..Settings::default()
        };
        assert!(!should_alert(
            None,
            &note("decide", "open", true),
            &muted,
            Quiet::default()
        ));
        let presenting = Settings {
            presenting: true,
            ..Settings::default()
        };
        assert!(!should_alert(
            None,
            &note("decide", "open", false),
            &presenting,
            Quiet::default()
        ));
        assert!(should_alert(
            None,
            &note("decide", "open", true),
            &presenting,
            Quiet::default()
        ));
    }
}
