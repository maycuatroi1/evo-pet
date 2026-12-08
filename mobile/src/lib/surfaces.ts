import type { Answer } from "@evo-pet/protocol";
import type { NoteView } from "./types.ts";

export const LIVE_OPTIONS_SHOWN = 3;

export type SurfaceNote = { key: string; title: string; kind: string; urgent: boolean };
export type SurfaceSnapshot = { open: number; urgent: number; top: SurfaceNote | null };
export type LiveOption = { id: string; label: string };
export type WidgetAnswer = { key: string; option: string; answeredAt: string };

export function isWaiting(view: NoteView): boolean {
  return view.state === "open" && !view.closed && !view.answer;
}

export function surfaceSnapshot(ordered: NoteView[]): SurfaceSnapshot {
  const waiting = ordered.filter(isWaiting);
  const first = waiting[0];
  return {
    open: waiting.length,
    urgent: waiting.filter((v) => v.note.urgent).length,
    top: first ? { key: first.note.key, title: first.note.title, kind: first.note.kind, urgent: Boolean(first.note.urgent) } : null,
  };
}

export function liveKind(view: NoteView): "decide" | "step" | null {
  if (view.note.kind === "step") return "step";
  if (view.note.kind === "decide" && (view.note.options?.length ?? 0) > 0) return "decide";
  return null;
}

export function liveOptions(view: NoteView): LiveOption[] {
  return (view.note.options ?? []).slice(0, LIVE_OPTIONS_SHOWN).map((o) => ({ id: o.id, label: o.label }));
}

export function decisionsToStart(notes: Record<string, NoteView>, active: string[], seen: Set<string>): NoteView[] {
  const running = new Set(active);
  return Object.values(notes).filter((v) => liveKind(v) === "decide" && isWaiting(v) && !running.has(v.note.key) && !seen.has(v.note.key));
}

export function activitiesToEnd(notes: Record<string, NoteView>, active: string[]): string[] {
  return active.filter((key) => {
    const view = notes[key];
    if (!view) return false;
    if (view.note.kind === "step") return view.state === "done" || view.state === "closed";
    return !isWaiting(view);
  });
}

export function widgetAnswer(a: WidgetAnswer): Answer {
  return { key: a.key, option: a.option, answered_at: a.answeredAt };
}
