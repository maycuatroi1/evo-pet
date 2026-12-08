mod alerts;
mod clickthrough;
mod commands;
mod config;
mod display;
mod model;
mod outbox;
mod relay;
mod shell;

use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{Builder as ShortcutBuilder, ShortcutState};

use crate::clickthrough::HitRegions;
use crate::config::ConfigStore;
use crate::relay::Relay;

const FOCUS_SHORTCUT: &str = "Alt+Space";

pub fn run() {
    let display = display::prepare();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            let _ = shell::show_panel(app, "notes", None);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            ShortcutBuilder::new()
                .with_handler(|app, _, event| {
                    if event.state == ShortcutState::Pressed {
                        if let Err(e) = shell::focus_notes(app) {
                            log::warn!("focus shortcut: {e}");
                        }
                    }
                })
                .build(),
        )
        .manage(HitRegions::default())
        .invoke_handler(tauri::generate_handler![
            commands::snapshot,
            commands::answer,
            commands::pair,
            commands::snooze,
            commands::done,
            commands::reopen,
            commands::finished_notes,
            commands::open_link,
            commands::mute_source,
            commands::set_presenting,
            commands::set_hit_regions,
            commands::release_focus,
            commands::show_panel,
            commands::hide_panel,
            commands::set_tray_lamp,
        ])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let handle = app.handle().clone();
            let store = ConfigStore::new(app.path().app_config_dir()?);
            let relay = Relay::new(handle.clone(), store, display);
            app.manage(relay.clone());
            shell::set_launch_at_login(&handle, relay.settings().launch_at_login);
            shell::create_panel(&handle)?;
            if display.has_overlay() {
                shell::create_overlay(&handle)?;
                clickthrough::spawn(handle.clone());
            }
            shell::create_tray(&handle)?;
            {
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                if let Err(e) = handle.global_shortcut().register(FOCUS_SHORTCUT) {
                    log::warn!("could not register {FOCUS_SHORTCUT}: {e}");
                }
            }
            relay.start();
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("evo-pet failed to start")
        .run(|_, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                if code.is_none() {
                    api.prevent_exit();
                }
            }
        });
}
