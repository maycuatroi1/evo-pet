import type { NoteKind, NoteState, NoteView, Settings, Snapshot } from "../src/model/types.ts";

export function note(
  key: string,
  kind: NoteKind,
  extra: { urgent?: boolean; state?: NoteState; source?: string; updated?: string; due?: string } = {},
): NoteView {
  return {
    note: {
      kind,
      key,
      title: key,
      urgent: extra.urgent,
      due: extra.due,
      options: kind === "decide" ? [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] : undefined,
    },
    state: extra.state ?? "open",
    seq: 1,
    source: extra.source ? { id: extra.source, name: extra.source } : null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: extra.updated ?? "2026-12-01T10:00:00Z",
  };
}

export const settings: Settings = {
  relayUrl: "https://relay.example.com",
  onScreen: { decide: true, do: true, step: true, fyi: false, visual: false },
  maxPinned: 3,
  mutedSources: [],
  presenting: false,
  launchAtLogin: true,
  quietHours: { enabled: false, start: "22:00", end: "07:00", days: [0, 1, 2, 3, 4, 5, 6], allowUrgent: true, followFocus: true },
  myNames: [],
};

export function snapshot(notes: NoteView[], extra: Partial<Snapshot> = {}): Snapshot {
  return {
    connection: "online",
    notes,
    chats: [],
    outbox: [],
    rejections: [],
    answeredHere: [],
    settings,
    display: "overlay",
    paired: true,
    quiet: { active: false, schedule: false, focus: null },
    ...extra,
  };
}
