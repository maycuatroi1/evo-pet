const COMMANDS: &[&str] = &[
    "snapshot",
    "answer",
    "pair",
    "snooze",
    "done",
    "reopen",
    "finished_notes",
    "open_link",
    "open_url",
    "mute_source",
    "set_presenting",
    "set_hit_regions",
    "release_focus",
    "show_panel",
    "hide_panel",
    "set_tray_lamp",
    "save_settings",
    "show_settings",
    "show_chat",
    "unpair",
    "list_sources",
    "create_source",
    "rotate_source",
    "delete_source",
    "create_cli_token",
    "link_hub",
    "list_devices",
    "delete_device",
    "create_pairing_code",
    "chat_messages",
    "send_message",
    "open_visual",
    "visual_frame",
    "visual_pin",
    "visual_open_browser",
    "visual_close",
];

fn main() {
    // An app manifest makes every command need a capability, so a webview no capability names can call none.
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri build");
}
