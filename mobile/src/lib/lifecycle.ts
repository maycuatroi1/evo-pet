import type { Answer, NoteKind } from "@evo-pet/protocol";
import { motion } from "@evo-pet/tokens";
import type { NoteView } from "./types.ts";

export const UNDO_MS = motion.undoMs;

export type PendingAnswer = { answer: Answer; undoUntil: number };

export type CardStatus =
  | { kind: "open" }
  | { kind: "undo"; remainingMs: number; answer: Answer }
  | { kind: "queued"; answer: Answer }
  | { kind: "sending"; answer: Answer }
  | { kind: "sent"; answer: Answer }
  | { kind: "failed"; answer: Answer }
  | { kind: "answered_elsewhere"; text?: string }
  | { kind: "closed_by_hub"; reason: "expired" | "cancelled" | "closed"; text?: string };

export type LocalState = {
  pending: Readonly<Record<string, PendingAnswer>>;
  queued: Readonly<Record<string, Answer>>;
  online: boolean;
};

export function cardStatus(view: NoteView, local: LocalState, now: number): CardStatus {
  const key = view.note.key;
  if (view.closed) {
    if (view.closed.reason === "answered_elsewhere") return { kind: "answered_elsewhere", text: view.closed.text };
    return { kind: "closed_by_hub", reason: view.closed.reason, text: view.closed.text };
  }
  const pending = local.pending[key];
  if (pending && pending.undoUntil > now) {
    return { kind: "undo", remainingMs: pending.undoUntil - now, answer: pending.answer };
  }
  const queued = pending?.answer ?? local.queued[key];
  if (queued) return local.online ? { kind: "sending", answer: queued } : { kind: "queued", answer: queued };
  if (view.answer) {
    if (view.reply_status === "failed") return { kind: "failed", answer: view.answer };
    if (view.reply_status === "sent" || !view.note.reply) return { kind: "sent", answer: view.answer };
    return { kind: "sending", answer: view.answer };
  }
  return { kind: "open" };
}

export function isSnoozed(view: NoteView, now: number): boolean {
  if (view.state !== "snoozed") return false;
  return !view.snoozed_until || Date.parse(view.snoozed_until) > now;
}

export type Placement = "stack" | "tray" | "snoozed" | "done" | "hidden";

export type PlacementOptions = {
  onScreen: Readonly<Record<NoteKind, boolean>>;
  dismissed: ReadonlySet<string>;
  mutedSources: ReadonlySet<string>;
};

export function placement(view: NoteView, opts: PlacementOptions, now: number): Placement {
  const sourceId = view.source?.id;
  if (view.state === "done") return "done";
  if (view.state === "closed") return opts.dismissed.has(view.note.key) ? "done" : "stack";
  if (isSnoozed(view, now)) return "snoozed";
  if (sourceId && opts.mutedSources.has(sourceId) && !view.note.urgent) return "tray";
  return opts.onScreen[view.note.kind] || view.note.urgent ? "stack" : "tray";
}

const KIND_RANK: Record<NoteKind, number> = { decide: 4, do: 3, step: 2, visual: 1, fyi: 0 };

export function stackOrder(a: NoteView, b: NoteView): number {
  const closed = Number(a.state === "closed") - Number(b.state === "closed");
  if (closed !== 0) return closed;
  const urgent = Number(Boolean(b.note.urgent)) - Number(Boolean(a.note.urgent));
  if (urgent !== 0) return urgent;
  const answered = Number(Boolean(a.answer)) - Number(Boolean(b.answer));
  if (answered !== 0) return answered;
  const kind = KIND_RANK[b.note.kind] - KIND_RANK[a.note.kind];
  if (kind !== 0) return kind;
  return b.updated_at.localeCompare(a.updated_at);
}

export function recentFirst(a: NoteView, b: NoteView): number {
  return b.updated_at.localeCompare(a.updated_at);
}

export function stepProgress(view: NoteView): { done: number; total: number; current?: string; failed: boolean } {
  const steps = view.note.steps ?? [];
  const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  const current =
    steps.find((s) => s.status === "failed") ?? steps.find((s) => s.status === "running") ?? steps.find((s) => s.status === "pending");
  return { done, total: steps.length, current: current?.label, failed: steps.some((s) => s.status === "failed") };
}

export function answerLabel(view: NoteView, answer: Answer): string {
  if (answer.option) return view.note.options?.find((o) => o.id === answer.option)?.label ?? answer.option;
  return answer.text ?? "";
}

export function snoozeUntil(now: number, minutes: number): string {
  return new Date(now + minutes * 60_000).toISOString();
}

export function liveState(view: NoteView): {
  title: string;
  kind: string;
  state: string;
  urgent: boolean;
  done: number;
  total: number;
  current?: string;
  failed: boolean;
} {
  const { done, total, current, failed } = stepProgress(view);
  return { title: view.note.title, kind: view.note.kind, state: view.state, urgent: Boolean(view.note.urgent), done, total, current, failed };
}
