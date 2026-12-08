use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DisplayMode {
    Overlay,
    Xwayland,
    TrayOnly,
}

impl DisplayMode {
    pub fn has_overlay(self) -> bool {
        self != Self::TrayOnly
    }
}

fn set(value: Option<String>) -> Option<String> {
    value.filter(|v| !v.trim().is_empty())
}

pub fn detect(var: impl Fn(&str) -> Option<String>) -> DisplayMode {
    let session = set(var("XDG_SESSION_TYPE")).map(|s| s.to_ascii_lowercase());
    let wayland = set(var("WAYLAND_DISPLAY")).is_some() || session.as_deref() == Some("wayland");
    if !wayland {
        return DisplayMode::Overlay;
    }
    if set(var("EVO_PET_WAYLAND")).as_deref() == Some("tray") {
        return DisplayMode::TrayOnly;
    }
    let backend = set(var("GDK_BACKEND")).map(|b| b.to_ascii_lowercase());
    if backend.as_deref().is_some_and(|b| !b.starts_with("x11")) {
        return DisplayMode::TrayOnly;
    }
    if set(var("DISPLAY")).is_some() {
        DisplayMode::Xwayland
    } else {
        DisplayMode::TrayOnly
    }
}

#[cfg(target_os = "linux")]
pub fn prepare() -> DisplayMode {
    let mode = detect(|name| std::env::var(name).ok());
    if mode == DisplayMode::Xwayland {
        // Wayland gives clients no always-on-top or input-shape control, so the overlay runs as an X11 client.
        std::env::set_var("GDK_BACKEND", "x11");
    }
    mode
}

#[cfg(not(target_os = "linux"))]
pub fn prepare() -> DisplayMode {
    DisplayMode::Overlay
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |name| {
            pairs
                .iter()
                .find(|(k, _)| *k == name)
                .map(|(_, v)| v.to_string())
        }
    }

    #[test]
    fn x11_and_other_platforms_get_the_overlay() {
        assert_eq!(detect(vars(&[])), DisplayMode::Overlay);
        assert_eq!(
            detect(vars(&[("XDG_SESSION_TYPE", "x11"), ("DISPLAY", ":0")])),
            DisplayMode::Overlay
        );
    }

    #[test]
    fn wayland_with_xwayland_runs_the_overlay_through_it() {
        let pairs = [("WAYLAND_DISPLAY", "wayland-0"), ("DISPLAY", ":0")];
        assert_eq!(detect(vars(&pairs)), DisplayMode::Xwayland);
        let pairs = [
            ("XDG_SESSION_TYPE", "wayland"),
            ("DISPLAY", ":1"),
            ("GDK_BACKEND", "x11"),
        ];
        assert_eq!(detect(vars(&pairs)), DisplayMode::Xwayland);
    }

    #[test]
    fn wayland_without_xwayland_falls_back_to_the_tray() {
        assert_eq!(
            detect(vars(&[("WAYLAND_DISPLAY", "wayland-0")])),
            DisplayMode::TrayOnly
        );
        assert_eq!(
            detect(vars(&[
                ("WAYLAND_DISPLAY", "wayland-0"),
                ("DISPLAY", ":0"),
                ("GDK_BACKEND", "wayland")
            ])),
            DisplayMode::TrayOnly
        );
        assert_eq!(
            detect(vars(&[
                ("WAYLAND_DISPLAY", "wayland-0"),
                ("DISPLAY", ":0"),
                ("EVO_PET_WAYLAND", "tray")
            ])),
            DisplayMode::TrayOnly
        );
    }
}
