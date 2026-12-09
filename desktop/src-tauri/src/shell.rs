use std::sync::Arc;

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_autostart::ManagerExt;

use crate::clickthrough::{HitRegions, OVERLAY};
use crate::relay::Relay;

pub const PANEL: &str = "panel";
pub const TAB_EVENT: &str = "evo://tab";
pub const FOCUS_EVENT: &str = "evo://focus";
pub const TABS: [&str; 3] = ["notes", "chats", "done"];
pub const SETTINGS: &str = "settings";
pub const PAGE_EVENT: &str = "evo://page";
pub const CHAT: &str = "chat";
pub const CHAT_EVENT: &str = "evo://chat";
pub const PAGES: [&str; 5] = ["setup", "sources", "on-screen", "quiet-hours", "devices"];
const TRAY_ID: &str = "evo-pet";
const PANEL_WIDTH: f64 = 380.0;
const PANEL_HEIGHT: f64 = 560.0;
const PANEL_MARGIN: i32 = 12;
const TRAY_ICON: &[u8] = include_bytes!("../icons/32x32.png");

pub struct TrayItems {
    presenting: CheckMenuItem<Wry>,
    login: CheckMenuItem<Wry>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

pub fn panel_origin(work: Area, panel: (i32, i32), anchor: Option<Area>) -> (i32, i32) {
    let (w, h) = panel;
    let (x, y) = match anchor {
        Some(icon) => {
            let x = icon.x + icon.width / 2 - w / 2;
            let below = icon.y + icon.height / 2 < work.y + work.height / 2;
            let y = if below {
                icon.y + icon.height + PANEL_MARGIN / 2
            } else {
                icon.y - h - PANEL_MARGIN / 2
            };
            (x, y)
        }
        None if cfg!(target_os = "macos") => (
            work.x + work.width - w - PANEL_MARGIN,
            work.y + PANEL_MARGIN,
        ),
        None => (
            work.x + work.width - w - PANEL_MARGIN,
            work.y + work.height - h - PANEL_MARGIN,
        ),
    };
    let min_x = work.x + PANEL_MARGIN;
    let max_x = (work.x + work.width - w - PANEL_MARGIN).max(min_x);
    let max_y = (work.y + work.height - h - PANEL_MARGIN).max(work.y);
    (x.clamp(min_x, max_x), y.clamp(work.y, max_y))
}

pub fn paint_lamp(rgba: &mut [u8], width: u32, height: u32, color: [u8; 3]) {
    let size = width.min(height) as f64;
    let radius = size * 0.2;
    let ring = radius + size * 0.06;
    let cx = width as f64 - ring - 0.5;
    let cy = height as f64 - ring - 0.5;
    for y in 0..height {
        for x in 0..width {
            let d = ((x as f64 - cx).powi(2) + (y as f64 - cy).powi(2)).sqrt();
            let i = ((y * width + x) * 4) as usize;
            if d <= radius {
                rgba[i..i + 4].copy_from_slice(&[color[0], color[1], color[2], 255]);
            } else if d <= ring {
                rgba[i..i + 4].copy_from_slice(&[255, 255, 255, 255]);
            }
        }
    }
}

pub fn parse_hex_color(value: &str) -> Option<[u8; 3]> {
    let hex = value.strip_prefix('#')?;
    if hex.len() != 6 || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let byte = |i: usize| u8::from_str_radix(&hex[i..i + 2], 16).ok();
    Some([byte(0)?, byte(2)?, byte(4)?])
}

fn base_icon() -> tauri::Result<Image<'static>> {
    Ok(Image::from_bytes(TRAY_ICON)?.to_owned())
}

pub fn set_tray_lamp(app: &AppHandle, color: Option<[u8; 3]>) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let base = base_icon()?;
    let icon = match color {
        None => base,
        Some(color) => {
            let (width, height) = (base.width(), base.height());
            let mut rgba = base.rgba().to_vec();
            paint_lamp(&mut rgba, width, height, color);
            Image::new_owned(rgba, width, height)
        }
    };
    tray.set_icon(Some(icon))
}

pub fn create_overlay(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("index.html".into()))
        .title("evo-pet")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .visible(false)
        .build()?;
    fit_overlay(&window)?;
    window.set_ignore_cursor_events(true)?;
    window.show()?;
    let handle = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::ScaleFactorChanged { .. } = event {
            let _ = fit_overlay(&handle);
        }
    });
    Ok(window)
}

fn fit_overlay(window: &WebviewWindow) -> tauri::Result<()> {
    let monitor = match window.primary_monitor()? {
        Some(m) => Some(m),
        None => window.current_monitor()?,
    };
    if let Some(monitor) = monitor {
        let area = monitor.work_area();
        window.set_position(area.position)?;
        window.set_size(area.size)?;
    }
    Ok(())
}

pub fn create_panel(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, PANEL, WebviewUrl::App("index.html".into()))
        .title("evo-pet")
        .inner_size(PANEL_WIDTH, PANEL_HEIGHT)
        .transparent(true)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()?;
    let handle = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            let _ = handle.hide();
        }
    });
    Ok(window)
}

fn to_area(position: PhysicalPosition<i32>, size: PhysicalSize<u32>) -> Area {
    Area {
        x: position.x,
        y: position.y,
        width: size.width as i32,
        height: size.height as i32,
    }
}

pub fn show_panel(app: &AppHandle, tab: &str, anchor: Option<Area>) -> tauri::Result<()> {
    let Some(panel) = app.get_webview_window(PANEL) else {
        return Ok(());
    };
    let monitor = match anchor {
        Some(a) => panel.monitor_from_point(f64::from(a.x), f64::from(a.y))?,
        None => panel.primary_monitor()?,
    };
    if let Some(monitor) = monitor.or(panel.current_monitor()?) {
        let work = monitor.work_area();
        let size = panel.outer_size()?;
        let (x, y) = panel_origin(
            to_area(work.position, work.size),
            (size.width as i32, size.height as i32),
            anchor,
        );
        panel.set_position(PhysicalPosition::new(x, y))?;
    }
    panel.emit(TAB_EVENT, tab)?;
    panel.show()?;
    panel.set_focus()
}

pub fn show_settings(app: &AppHandle, page: &str) -> tauri::Result<()> {
    let window = match app.get_webview_window(SETTINGS) {
        Some(window) => window,
        None => WebviewWindowBuilder::new(
            app,
            SETTINGS,
            WebviewUrl::App(format!("index.html#{page}").into()),
        )
        .title("evo-pet settings")
        .inner_size(880.0, 640.0)
        .min_inner_size(640.0, 480.0)
        .build()?,
    };
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.hide();
    }
    window.emit(PAGE_EVENT, page)?;
    window.show()?;
    window.unminimize()?;
    window.set_focus()
}

pub fn chat_fragment(chat: &str) -> String {
    chat.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

pub fn show_chat(app: &AppHandle, chat: Option<&str>) -> tauri::Result<()> {
    let window = match app.get_webview_window(CHAT) {
        Some(window) => window,
        None => WebviewWindowBuilder::new(
            app,
            CHAT,
            WebviewUrl::App(
                format!("index.html#{}", chat_fragment(chat.unwrap_or_default())).into(),
            ),
        )
        .title("evo-pet chats")
        .inner_size(1080.0, 720.0)
        .min_inner_size(720.0, 480.0)
        .build()?,
    };
    if let Some(panel) = app.get_webview_window(PANEL) {
        let _ = panel.hide();
    }
    if let Some(chat) = chat {
        window.emit(CHAT_EVENT, chat)?;
    }
    window.show()?;
    window.unminimize()?;
    window.set_focus()
}

fn toggle_panel(app: &AppHandle, anchor: Option<Area>) -> tauri::Result<()> {
    match app.get_webview_window(PANEL) {
        Some(panel) if panel.is_visible()? => panel.hide(),
        _ => show_panel(app, "notes", anchor),
    }
}

pub fn focus_notes(app: &AppHandle) -> tauri::Result<()> {
    let relay = app.state::<Arc<Relay>>();
    match app.get_webview_window(OVERLAY) {
        Some(overlay) if relay.display().has_overlay() => {
            app.state::<HitRegions>().hold(true);
            overlay.set_ignore_cursor_events(false)?;
            overlay.set_focus()?;
            overlay.emit(FOCUS_EVENT, ())
        }
        _ => show_panel(app, "notes", None),
    }
}

pub fn set_launch_at_login(app: &AppHandle, enabled: bool) {
    let launcher = app.autolaunch();
    let result = match (enabled, launcher.is_enabled().unwrap_or(!enabled)) {
        (true, false) => launcher.enable(),
        (false, true) => launcher.disable(),
        _ => Ok(()),
    };
    if let Err(e) = result {
        log::warn!("could not change start at login: {e}");
    }
}

pub fn sync_tray_items(app: &AppHandle) {
    let settings = app.state::<Arc<Relay>>().settings();
    let items = app.state::<TrayItems>();
    let _ = items.presenting.set_checked(settings.presenting);
    let _ = items.login.set_checked(settings.launch_at_login);
}

fn on_menu(app: &AppHandle, event: MenuEvent) {
    let relay = app.state::<Arc<Relay>>();
    let result = match event.id().as_ref() {
        id @ ("notes" | "chats" | "done") => show_panel(app, id, None),
        "settings" => show_settings(app, "setup"),
        "presenting" => {
            relay.update_settings(|s| s.presenting = !s.presenting);
            Ok(())
        }
        "login" => {
            let settings = relay.update_settings(|s| s.launch_at_login = !s.launch_at_login);
            set_launch_at_login(app, settings.launch_at_login);
            Ok(())
        }
        "quit" => {
            app.exit(0);
            Ok(())
        }
        _ => Ok(()),
    };
    if let Err(e) = result {
        log::warn!("tray menu: {e}");
    }
    sync_tray_items(app);
}

pub fn create_tray(app: &AppHandle) -> tauri::Result<TrayIcon> {
    let settings = app.state::<Arc<Relay>>().settings();
    let presenting = CheckMenuItem::with_id(
        app,
        "presenting",
        "Presenting",
        true,
        settings.presenting,
        None::<&str>,
    )?;
    let login = CheckMenuItem::with_id(
        app,
        "login",
        "Start at login",
        true,
        settings.launch_at_login,
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "notes", "Notes", true, None::<&str>)?,
            &MenuItem::with_id(app, "chats", "Chats", true, None::<&str>)?,
            &MenuItem::with_id(app, "done", "Done", true, None::<&str>)?,
            &MenuItem::with_id(app, "settings", "Settings", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &presenting,
            &login,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quit evo-pet", true, None::<&str>)?,
        ],
    )?;
    app.manage(TrayItems { presenting, login });
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(base_icon()?)
        .tooltip("evo-pet")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                let scale = tray
                    .app_handle()
                    .get_webview_window(PANEL)
                    .and_then(|p| p.scale_factor().ok())
                    .unwrap_or(1.0);
                let position = rect.position.to_physical::<i32>(scale);
                let size = rect.size.to_physical::<u32>(scale);
                let anchor = to_area(position, size);
                if let Err(e) = toggle_panel(tray.app_handle(), Some(anchor)) {
                    log::warn!("tray click: {e}");
                }
            }
        })
        .build(app)
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Area = Area {
        x: 0,
        y: 0,
        width: 1920,
        height: 1040,
    };

    #[test]
    fn the_panel_opens_beside_the_tray_icon_and_stays_on_screen() {
        let bottom_icon = Area {
            x: 1800,
            y: 1044,
            width: 24,
            height: 32,
        };
        let (x, y) = panel_origin(WORK, (380, 560), Some(bottom_icon));
        assert_eq!(x, 1920 - 380 - PANEL_MARGIN);
        assert!(y + 560 <= 1040);
        let top_icon = Area {
            x: 600,
            y: 0,
            width: 24,
            height: 24,
        };
        let (x, y) = panel_origin(WORK, (380, 560), Some(top_icon));
        assert_eq!(x, 612 - 190);
        assert_eq!(y, 24 + PANEL_MARGIN / 2);
    }

    #[test]
    fn a_chat_id_rides_in_the_fragment_escaped() {
        assert_eq!(chat_fragment("chat-1_a.b"), "chat-1_a.b");
        assert_eq!(chat_fragment("a b#c"), "a%20b%23c");
    }

    #[test]
    fn without_an_icon_the_panel_takes_the_corner() {
        let (x, y) = panel_origin(WORK, (380, 560), None);
        assert_eq!(x, 1920 - 380 - PANEL_MARGIN);
        if cfg!(target_os = "macos") {
            assert_eq!(y, PANEL_MARGIN);
        } else {
            assert_eq!(y, 1040 - 560 - PANEL_MARGIN);
        }
    }

    #[test]
    fn the_lamp_takes_the_corner_of_the_tray_icon() {
        let mut rgba = vec![0u8; 32 * 32 * 4];
        paint_lamp(&mut rgba, 32, 32, [229, 72, 77]);
        let at = |x: usize, y: usize| &rgba[(y * 32 + x) * 4..(y * 32 + x) * 4 + 4];
        assert_eq!(at(0, 0), [0, 0, 0, 0]);
        assert_eq!(at(24, 24), [229, 72, 77, 255]);
    }

    #[test]
    fn lamp_colours_are_hex() {
        assert_eq!(parse_hex_color("#e5484d"), Some([0xe5, 0x48, 0x4d]));
        assert_eq!(parse_hex_color("e5484d"), None);
        assert_eq!(parse_hex_color("#e5484"), None);
        assert_eq!(parse_hex_color("#zz484d"), None);
    }
}
