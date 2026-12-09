import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  CreatedSource,
  Device,
  Linked,
  NoteView,
  PairingCode,
  SettingsPatch,
  Snapshot,
  Source,
  StoredMessage,
} from "./model/types.ts";

export const SNAPSHOT_EVENT = "evo://snapshot";
export const TAB_EVENT = "evo://tab";
export const FOCUS_EVENT = "evo://focus";
export const PAGE_EVENT = "evo://page";
export const CHAT_EVENT = "evo://chat";

export type Page = "setup" | "sources" | "on-screen" | "quiet-hours" | "devices";
export const PAGES: readonly Page[] = ["setup", "sources", "on-screen", "quiet-hours", "devices"];

export type VisualFormat = "HTML" | "SVG" | "CANVAS";
export type VisualFrame = { key: string; title: string; link: string | null; pinned: boolean; format?: VisualFormat };

export type Tab = "notes" | "chats" | "done";
export const TABS: readonly Tab[] = ["notes", "chats", "done"];

export type HitRect = { x: number; y: number; width: number; height: number };

export const api = {
  snapshot: () => invoke<Snapshot>("snapshot"),
  answer: (key: string, option?: string, text?: string) => invoke<void>("answer", { key, option, text }),
  snooze: (key: string, minutes: number) => invoke<void>("snooze", { key, minutes }),
  done: (key: string) => invoke<void>("done", { key }),
  reopen: (key: string) => invoke<void>("reopen", { key }),
  finishedNotes: () => invoke<NoteView[]>("finished_notes"),
  openLink: (key: string) => invoke<void>("open_link", { key }),
  openUrl: (url: string) => invoke<void>("open_url", { url }),
  muteSource: (sourceId: string, muted: boolean) => invoke<void>("mute_source", { sourceId, muted }),
  setPresenting: (presenting: boolean) => invoke<void>("set_presenting", { presenting }),
  setHitRegions: (rects: HitRect[]) => invoke<void>("set_hit_regions", { rects }),
  releaseFocus: () => invoke<void>("release_focus"),
  showPanel: (tab: Tab) => invoke<void>("show_panel", { tab }),
  hidePanel: () => invoke<void>("hide_panel"),
  setTrayLamp: (color: string | null) => invoke<void>("set_tray_lamp", { color }),
  pair: (relayUrl: string, code: string, name: string) => invoke<void>("pair", { relayUrl, code, name }),
  unpair: () => invoke<void>("unpair"),
  saveSettings: (patch: SettingsPatch) => invoke<void>("save_settings", { patch }),
  showSettings: (page: Page) => invoke<void>("show_settings", { page }),
  showChat: (chat?: string) => invoke<void>("show_chat", { chat }),
  listSources: () => invoke<Source[]>("list_sources"),
  createSource: (name: string) => invoke<CreatedSource>("create_source", { name }),
  rotateSource: (sourceId: string, hubCode?: string) => invoke<CreatedSource>("rotate_source", { sourceId, hubCode }),
  deleteSource: (sourceId: string) => invoke<void>("delete_source", { sourceId }),
  createCliToken: (name: string) => invoke<CreatedSource>("create_cli_token", { name }),
  linkHub: (hubUrl: string, code: string) => invoke<Linked>("link_hub", { hubUrl, code }),
  listDevices: () => invoke<Device[]>("list_devices"),
  deleteDevice: (deviceId: string) => invoke<void>("delete_device", { deviceId }),
  createPairingCode: () => invoke<PairingCode>("create_pairing_code"),
  chatMessages: (chat: string, since = 0) => invoke<StoredMessage[]>("chat_messages", { chat, since }),
  sendMessage: (chat: string, text: string) => invoke<unknown>("send_message", { chat, text }),
  openVisual: (key: string, html: string) => invoke<void>("open_visual", { key, html }),
  visualFrame: () => invoke<VisualFrame>("visual_frame"),
  visualPin: (pinned: boolean) => invoke<void>("visual_pin", { pinned }),
  visualOpenBrowser: () => invoke<void>("visual_open_browser"),
  visualClose: () => invoke<void>("visual_close"),
};

export function onSnapshot(handler: (s: Snapshot) => void): Promise<UnlistenFn> {
  return listen<Snapshot>(SNAPSHOT_EVENT, (e) => handler(e.payload));
}

export function onTab(handler: (tab: Tab) => void): Promise<UnlistenFn> {
  return listen<string>(TAB_EVENT, (e) => {
    const tab = TABS.find((t) => t === e.payload);
    if (tab) handler(tab);
  });
}

export function onPage(handler: (page: Page) => void): Promise<UnlistenFn> {
  return listen<string>(PAGE_EVENT, (e) => {
    const page = PAGES.find((p) => p === e.payload);
    if (page) handler(page);
  });
}

export function onChat(handler: (chat: string) => void): Promise<UnlistenFn> {
  return listen<string>(CHAT_EVENT, (e) => handler(e.payload));
}

export function onFocus(handler: () => void): Promise<UnlistenFn> {
  return listen(FOCUS_EVENT, () => handler());
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
