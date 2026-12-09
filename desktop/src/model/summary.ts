import { parseClock } from "./quiet.ts";
import { isUrgent, type NoteView } from "./types.ts";

export function needsYou(view: NoteView): boolean {
  return isUrgent(view) || view.note.kind === "decide" || view.note.kind === "do";
}

export type Headline = { needed: number; urgent: number; text: string; detail: string };

export function headline(open: readonly NoteView[]): Headline {
  const needed = open.filter(needsYou).length;
  const urgent = open.filter(isUrgent).length;
  const count = needed === 0 ? "All clear" : `${needed} ${needed === 1 ? "needs" : "need"} you`;
  return { needed, urgent, text: count, detail: urgent > 0 ? `${urgent} urgent` : "" };
}

export function bubbleText(open: readonly NoteView[]): string | undefined {
  const h = headline(open);
  if (h.needed > 0) return h.detail ? `${h.text}, ${h.detail}` : h.text;
  const run = open.find((n) => n.note.kind === "step" && n.note.steps?.length);
  if (!run) return undefined;
  const at = stepAt(run);
  const name = run.note.title.split(/\s+/)[0] ?? run.note.title;
  return `${name} at step ${at.index} of ${at.total}`;
}

export function stepAt(view: NoteView): { index: number; total: number } {
  const steps = view.note.steps ?? [];
  const live = steps.findIndex((s) => s.status === "running" || s.status === "failed");
  const finished = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  return { index: live >= 0 ? live + 1 : Math.min(finished + 1, steps.length), total: steps.length };
}

export function nextClock(hhmm: string, now: Date): Date | undefined {
  const minute = parseClock(hhmm);
  if (minute === undefined) return undefined;
  const at = new Date(now);
  at.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at;
}

export function quietUntilActive(until: string | null | undefined, now: number): boolean {
  if (!until) return false;
  const t = Date.parse(until);
  return !Number.isNaN(t) && t > now;
}
