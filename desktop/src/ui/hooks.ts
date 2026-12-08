import { lampColor, moodFor, type LampNote, type PipMood } from "@evo-pet/pip";
import { useEffect, useRef, type RefObject } from "react";
import { api, type HitRect } from "../bridge.ts";
import { isCheering, type Intent, type Life } from "../model/lifecycle.ts";
import { keyCommand, moveSelection } from "../model/keys.ts";
import { KEY_SNOOZE_MINUTES } from "../model/time.ts";
import { isUrgent, type NoteView, type Snapshot } from "../model/types.ts";

export function lampNotes(notes: readonly NoteView[]): LampNote[] {
  return notes.map((n) => ({ kind: n.note.kind, urgent: isUrgent(n) }));
}

export function pipMood(snapshot: Snapshot | undefined, life: Life, open: readonly NoteView[], now: number): PipMood {
  const sending = snapshot?.connection === "online" && (snapshot.outbox.length > 0 || Object.keys(life.mine).length > 0);
  return moodFor({ notes: lampNotes(open), sending, cheering: isCheering(life, now), quietHours: snapshot?.connection === "unpaired" || snapshot?.quiet.active === true });
}

export function trayLamp(mood: PipMood, open: readonly NoteView[]): string | null {
  return open.length === 0 && mood !== "sending" ? null : lampColor(mood, lampNotes(open));
}

const sameRects = (a: HitRect[], b: HitRect[]) =>
  a.length === b.length &&
  a.every((r, i) => {
    const o = b[i];
    return o !== undefined && r.x === o.x && r.y === o.y && r.width === o.width && r.height === o.height;
  });

export function useHitRegions(root: RefObject<HTMLElement | null>, enabled: boolean) {
  const last = useRef<HitRect[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rects = [...(root.current?.querySelectorAll<HTMLElement>("[data-hit]") ?? [])]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: Math.floor(r.left), y: Math.floor(r.top), width: Math.ceil(r.width), height: Math.ceil(r.height) }));
      if (sameRects(rects, last.current)) return;
      last.current = rects;
      void api.setHitRegions(rects).catch(() => undefined);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    const mutate = new MutationObserver(() => {
      resize.disconnect();
      if (root.current) resize.observe(root.current);
      root.current?.querySelectorAll("[data-hit]").forEach((el) => resize.observe(el));
      schedule();
    });
    if (root.current) {
      mutate.observe(root.current, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
      resize.observe(root.current);
      root.current.querySelectorAll("[data-hit]").forEach((el) => resize.observe(el));
    }
    window.addEventListener("resize", schedule);
    document.addEventListener("transitionend", schedule);
    document.addEventListener("animationend", schedule);
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      mutate.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule);
      document.removeEventListener("animationend", schedule);
    };
  }, [root, enabled]);
}

export type KeyTarget = {
  notes: readonly NoteView[];
  selected: number;
  select(index: number): void;
  choose(key: string, intent: Intent): void;
  undoLatest(): boolean;
  reply(key: string): void;
  release(): void;
  isOpen(key: string): boolean;
};

export function useNoteKeys(target: KeyTarget, enabled: boolean) {
  const ref = useRef(target);
  ref.current = target;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const inField = !!el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.isContentEditable);
      const command = keyCommand({ key: e.key, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, inField });
      if (!command) return;
      const t = ref.current;
      const note = t.notes[t.selected];
      const key = note?.note.key;
      const ready = key !== undefined && t.isOpen(key);
      switch (command.type) {
        case "release":
          t.release();
          break;
        case "undo":
          if (!t.undoLatest()) return;
          break;
        case "move":
          t.select(moveSelection(t.selected, command.by, t.notes.length));
          break;
        case "option": {
          const option = note?.note.kind === "decide" ? note.note.options?.[command.index] : undefined;
          if (!ready || !option) return;
          t.choose(key, { kind: "answer", option: option.id, label: option.label });
          break;
        }
        case "reply":
          if (!ready || note?.note.kind !== "decide") return;
          t.reply(key);
          break;
        case "done":
          if (!ready) return;
          t.choose(key, { kind: "done", label: "Done" });
          break;
        case "snooze":
          if (!ready) return;
          t.choose(key, { kind: "snooze", minutes: KEY_SNOOZE_MINUTES, label: "Snoozed" });
          break;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}
