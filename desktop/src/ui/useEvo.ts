import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api, errorText, onSnapshot } from "../bridge.ts";
import { dueCommits, initialLife, reduceLife, type Intent, type Life } from "../model/lifecycle.ts";
import type { Snapshot } from "../model/types.ts";

const TICK_MS = 200;

export type Evo = {
  snapshot: Snapshot | undefined;
  life: Life;
  now: number;
  error: string | undefined;
  choose(key: string, intent: Intent): void;
  undo(key: string): void;
  dismiss(key: string): void;
  undoLatest(): boolean;
  run(task: () => Promise<unknown>): void;
};

async function send(key: string, intent: Intent): Promise<void> {
  switch (intent.kind) {
    case "answer":
      return api.answer(key, intent.option, intent.text);
    case "snooze":
      return api.snooze(key, intent.minutes);
    case "done":
      return api.done(key);
  }
}

export function useEvo(): Evo {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [life, dispatch] = useReducer(reduceLife, initialLife);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string>();
  const prevNotes = useRef<Snapshot["notes"]>([]);

  const report = useCallback((e: unknown) => {
    setError(errorText(e));
    setTimeout(() => setError(undefined), 4000);
  }, []);

  useEffect(() => {
    let live = true;
    const apply = (next: Snapshot) => {
      if (!live) return;
      dispatch({ type: "snapshot", prev: prevNotes.current, next, now: Date.now() });
      prevNotes.current = next.notes;
      setSnapshot(next);
    };
    const unlisten = onSnapshot(apply);
    api.snapshot().then(apply, report);
    return () => {
      live = false;
      void unlisten.then((f) => f());
    };
  }, [report]);

  const busy = Object.keys(life.pending).length > 0 || Object.keys(life.transients).length > 0 || life.cheerUntil > now;
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      dispatch({ type: "tick", now: t });
    }, TICK_MS);
    return () => clearInterval(id);
  }, [busy]);

  useEffect(() => {
    for (const p of dueCommits(life, now)) {
      dispatch({ type: "commit", key: p.key });
      send(p.key, p.intent).catch(report);
    }
  }, [life, now, report]);

  const choose = useCallback((key: string, intent: Intent) => {
    const t = Date.now();
    setNow(t);
    dispatch({ type: "choose", key, intent, now: t });
  }, []);

  const undo = useCallback((key: string) => dispatch({ type: "undo", key }), []);
  const dismiss = useCallback((key: string) => dispatch({ type: "dismiss", key }), []);

  const undoLatest = useCallback(() => {
    const latest = Object.values(life.pending).sort((a, b) => b.startedAt - a.startedAt)[0];
    if (!latest) return false;
    dispatch({ type: "undo", key: latest.key });
    return true;
  }, [life.pending]);

  const run = useCallback((task: () => Promise<unknown>) => void task().catch(report), [report]);

  return { snapshot, life, now, error, choose, undo, dismiss, undoLatest, run };
}
