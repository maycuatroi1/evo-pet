import type { QuietGate } from "./quiet.ts";
import { isUrgent, type NoteKind, type NoteView, type Settings } from "./types.ts";

export type Layout = {
  pinned: NoteView[];
  overflow: NoteView[];
  tray: NoteView[];
};

const KIND_RANK: Record<NoteKind, number> = { decide: 0, do: 1, step: 2, visual: 3, fyi: 4 };

const time = (iso: string | null | undefined): number => {
  if (!iso) return Number.POSITIVE_INFINITY;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
};

export function compareNotes(a: NoteView, b: NoteView): number {
  const urgent = Number(isUrgent(b)) - Number(isUrgent(a));
  if (urgent !== 0) return urgent;
  const kind = KIND_RANK[a.note.kind] - KIND_RANK[b.note.kind];
  if (kind !== 0) return kind;
  const due = time(a.note.due) - time(b.note.due);
  if (due !== 0 && Number.isFinite(due)) return due;
  if (a.note.due && !b.note.due) return -1;
  if (!a.note.due && b.note.due) return 1;
  return time(b.updated_at) - time(a.updated_at);
}

export function isMuted(note: NoteView, settings: Pick<Settings, "mutedSources">): boolean {
  const id = note.source?.id;
  return id !== undefined && settings.mutedSources.includes(id);
}

export function isHandPinned(note: NoteView, settings: Pick<Settings, "pinned">): boolean {
  return settings.pinned?.includes(note.note.key) ?? false;
}

export function wantsPin(
  note: NoteView,
  settings: Pick<Settings, "onScreen" | "mutedSources" | "presenting" | "pinned">,
  gate: QuietGate = "all",
): boolean {
  if (isMuted(note, settings) || gate === "none") return false;
  if (isUrgent(note)) return true;
  if (gate === "urgent") return false;
  if (settings.presenting) return false;
  return isHandPinned(note, settings) || settings.onScreen[note.note.kind];
}

export function layout(
  notes: readonly NoteView[],
  settings: Pick<Settings, "onScreen" | "mutedSources" | "presenting" | "maxPinned" | "pinned">,
  gate: QuietGate = "all",
): Layout {
  const open = notes.filter((n) => n.state === "open").sort(compareNotes);
  const rank = (n: NoteView) => (isUrgent(n) ? 0 : isHandPinned(n, settings) ? 1 : 2);
  const wanted = open.filter((n) => wantsPin(n, settings, gate)).sort((a, b) => rank(a) - rank(b));
  const max = Math.max(1, Math.floor(settings.maxPinned));
  return {
    pinned: wanted.slice(0, max),
    overflow: wanted.slice(max),
    tray: open,
  };
}
