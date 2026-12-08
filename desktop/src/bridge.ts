import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { NoteView, Snapshot } from "./model/types.ts";

export const SNAPSHOT_EVENT = "evo://snapshot";
export const TAB_EVENT = "evo://tab";
export const FOCUS_EVENT = "evo://focus";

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
  muteSource: (sourceId: string, muted: boolean) => invoke<void>("mute_source", { sourceId, muted }),
  setPresenting: (presenting: boolean) => invoke<void>("set_presenting", { presenting }),
  setHitRegions: (rects: HitRect[]) => invoke<void>("set_hit_regions", { rects }),
  releaseFocus: () => invoke<void>("release_focus"),
  showPanel: (tab: Tab) => invoke<void>("show_panel", { tab }),
  hidePanel: () => invoke<void>("hide_panel"),
  setTrayLamp: (color: string | null) => invoke<void>("set_tray_lamp", { color }),
  pair: (relayUrl: string, code: string, name: string) => invoke<void>("pair", { relayUrl, code, name }),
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

export function onFocus(handler: () => void): Promise<UnlistenFn> {
  return listen(FOCUS_EVENT, () => handler());
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e instanceof Error) return e.message;
  return "Something went wrong";
}
