import { motion } from "@evo-pet/tokens";
import type { NoteView, Queued, Rejection, Snapshot } from "./types.ts";

export const UNDO_MS = motion.undoMs;
export const SENT_MS = 1200;
export const NOTICE_MS = 4000;
export const CHEER_MS = 1600;

export type Intent =
  | { kind: "answer"; option?: string; text?: string; label: string }
  | { kind: "snooze"; minutes: number; label: string }
  | { kind: "done"; label: string };

export type Pending = { key: string; intent: Intent; startedAt: number };

export type TransientKind = "sent" | "elsewhere" | "closed" | "failed";

export type Transient = { key: string; kind: TransientKind; note: NoteView; until: number; text?: string; label?: string };

export type Life = {
  pending: Record<string, Pending>;
  mine: Record<string, Intent>;
  transients: Record<string, Transient>;
  seenRejections: number[];
  cheerUntil: number;
  primed: boolean;
};

export const initialLife: Life = {
  pending: {},
  mine: {},
  transients: {},
  seenRejections: [],
  cheerUntil: 0,
  primed: false,
};

export type LifeAction =
  | { type: "choose"; key: string; intent: Intent; now: number }
  | { type: "undo"; key: string }
  | { type: "commit"; key: string }
  | { type: "dismiss"; key: string }
  | { type: "snapshot"; prev: readonly NoteView[]; next: Snapshot; now: number }
  | { type: "tick"; now: number };

const without = <T>(record: Record<string, T>, key: string): Record<string, T> => {
  if (!(key in record)) return record;
  const copy = { ...record };
  delete copy[key];
  return copy;
};

const CONFLICT = 409;

function rejectionNotice(r: Rejection, note: NoteView | undefined, now: number): Transient | undefined {
  if (!note) return undefined;
  if (r.status === CONFLICT) return { key: r.key, kind: "elsewhere", note, until: now + NOTICE_MS };
  return { key: r.key, kind: "failed", note, until: now + NOTICE_MS, text: `${r.status}` };
}

function settle(prev: NoteView, next: NoteView | undefined, mine: boolean, now: number): Transient | undefined {
  if (!next || next.state === "open") return undefined;
  const key = prev.note.key;
  if (next.state === "closed") {
    return { key, kind: "closed", note: next, until: now + NOTICE_MS, text: next.closed?.text ?? undefined };
  }
  if (mine) return { key, kind: "sent", note: next, until: now + SENT_MS };
  if (next.state === "answered" || next.state === "done") {
    return { key, kind: "elsewhere", note: next, until: now + NOTICE_MS };
  }
  return undefined;
}

export function reduceLife(life: Life, action: LifeAction): Life {
  switch (action.type) {
    case "choose": {
      const transients = without(life.transients, action.key);
      return {
        ...life,
        transients,
        pending: { ...life.pending, [action.key]: { key: action.key, intent: action.intent, startedAt: action.now } },
      };
    }
    case "undo":
      return { ...life, pending: without(life.pending, action.key) };
    case "commit": {
      const pending = life.pending[action.key];
      if (!pending) return life;
      return {
        ...life,
        pending: without(life.pending, action.key),
        mine: { ...life.mine, [action.key]: pending.intent },
      };
    }
    case "snapshot": {
      const { prev, next, now } = action;
      const byKey = new Map(next.notes.map((n) => [n.note.key, n]));
      const here = new Set(next.answeredHere);
      let transients = life.transients;
      let mine = life.mine;
      let pending = life.pending;
      let cheerUntil = life.cheerUntil;
      if (life.primed) {
        for (const before of prev) {
          if (before.state !== "open") continue;
          const key = before.note.key;
          const after = byKey.get(key);
          const ours = key in mine || (here.has(key) && after?.state === "answered");
          const settled = settle(before, after, ours, now);
          if (!settled) continue;
          const label = mine[key]?.label;
          const notice = settled.kind === "sent" && label ? { ...settled, label } : settled;
          transients = { ...transients, [key]: notice };
          mine = without(mine, key);
          pending = without(pending, key);
          if (notice.kind === "sent") cheerUntil = now + CHEER_MS;
        }
      }
      const seen = new Set(life.seenRejections);
      for (const r of next.rejections) {
        if (seen.has(r.id)) continue;
        if (life.primed) {
          const notice = rejectionNotice(r, byKey.get(r.key) ?? prev.find((n) => n.note.key === r.key), now);
          if (notice) transients = { ...transients, [r.key]: notice };
          mine = without(mine, r.key);
        }
      }
      return {
        ...life,
        transients,
        mine,
        pending,
        cheerUntil,
        primed: true,
        seenRejections: next.rejections.map((r) => r.id),
      };
    }
    case "dismiss": {
      const transients = without(life.transients, action.key);
      return transients === life.transients ? life : { ...life, transients };
    }
    case "tick": {
      let transients = life.transients;
      for (const t of Object.values(life.transients)) {
        if (t.until <= action.now) transients = without(transients, t.key);
      }
      return transients === life.transients ? life : { ...life, transients };
    }
  }
}

export function dueCommits(life: Life, now: number): Pending[] {
  return Object.values(life.pending).filter((p) => p.startedAt + UNDO_MS <= now);
}

export function undoLeft(pending: Pending, now: number): number {
  return Math.max(0, pending.startedAt + UNDO_MS - now);
}

export type Phase =
  | { kind: "open" }
  | { kind: "undo"; pending: Pending }
  | { kind: "queued"; item?: Queued; intent?: Intent }
  | { kind: "sending"; item?: Queued; intent?: Intent }
  | { kind: "transient"; transient: Transient };

export function phaseOf(key: string, life: Life, snapshot: Pick<Snapshot, "outbox" | "connection">): Phase {
  const transient = life.transients[key];
  if (transient) return { kind: "transient", transient };
  const pending = life.pending[key];
  if (pending) return { kind: "undo", pending };
  const item = snapshot.outbox.find((q) => q.key === key && q.action !== "reopen");
  const intent = life.mine[key];
  if (item || intent) {
    const kind = snapshot.connection === "online" ? "sending" : "queued";
    return { kind, item, intent };
  }
  return { kind: "open" };
}

export function settlingNotes(life: Life, open: readonly NoteView[]): NoteView[] {
  const keys = new Set(open.map((n) => n.note.key));
  return Object.values(life.transients)
    .filter((t) => !keys.has(t.key))
    .map((t) => t.note);
}

export const isCheering = (life: Life, now: number): boolean => life.cheerUntil > now;
