mod account;
mod alerts;
mod clickthrough;
mod commands;
mod config;
mod display;
mod model;
mod outbox;
mod quiet;
mod relay;
mod shell;
mod visual;

use tauri::Manager;
use tauri_plugin_autostart::MacosLauncher;
use tauri_plugin_global_shortcut::{Builder as ShortcutBuilder, ShortcutState};

use crate::clickthrough::HitRegions;
use crate::config::ConfigStore;
use crate::relay::Relay;
use crate::visual::Frames;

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
        .manage(Frames::default())
        .register_uri_scheme_protocol(visual::SCHEME, visual::respond)
        .invoke_handler(tauri::generate_handler![
            commands::snapshot,
            commands::answer,
            commands::pair,
            commands::snooze,
            commands::done,
            commands::reopen,
            commands::finished_notes,
            commands::open_link,
            commands::open_url,
            commands::mute_source,
            commands::set_presenting,
            commands::set_hit_regions,
            commands::release_focus,
            commands::show_panel,
            commands::hide_panel,
            commands::set_tray_lamp,
            commands::save_settings,
            commands::show_settings,
            commands::show_chat,
            commands::unpair,
            commands::list_sources,
            commands::create_source,
            commands::rotate_source,
            commands::delete_source,
            commands::create_cli_token,
            commands::link_hub,
            commands::list_devices,
            commands::delete_device,
            commands::create_pairing_code,
            commands::chat_messages,
            commands::send_message,
            commands::open_visual,
            commands::visual_frame,
            commands::visual_pin,
            commands::visual_open_browser,
            commands::visual_close,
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
