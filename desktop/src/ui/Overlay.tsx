import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, onFocus } from "../bridge.ts";
import { phaseOf, settlingNotes } from "../model/lifecycle.ts";
import { layout } from "../model/onscreen.ts";
import { isUrgent, type NoteView } from "../model/types.ts";
import { CloudOffIcon } from "./icons.tsx";
import { NoteCard, type NoteHandlers } from "./NoteCard.tsx";
import { Pip } from "./Pip.tsx";
import { expandVisual } from "./visual.ts";
import { quietGate } from "../model/quiet.ts";
import { PresentBar } from "./PresentBar.tsx";
import { lampNotes, pipMood, useHitRegions, useNoteKeys } from "./hooks.ts";
import { useEvo } from "./useEvo.ts";

const PIP_SIZE = 72;
const PIP_SIZE_PRESENTING = 44;

function inShownOrder(items: NoteView[], shown: readonly string[]): NoteView[] {
  const at = new Map(shown.map((k, i) => [k, i]));
  return items
    .map((n, i) => ({ n, i, was: at.get(n.note.key) }))
    .sort((a, b) => {
      if (a.was !== undefined && b.was !== undefined) return a.was - b.was;
      return a.i - b.i;
    })
    .map((x) => x.n);
}

export function Overlay() {
  const evo = useEvo();
  const { snapshot, life, now } = evo;
  const root = useRef<HTMLDivElement>(null);
  const pip = useRef<HTMLDivElement>(null);
  const shown = useRef<string[]>([]);
  const [focused, setFocused] = useState(false);
  const [selected, setSelected] = useState(0);
  const [replyFor, setReplyFor] = useState<{ key: string; n: number }>();

  const settings = snapshot?.settings;
  const open = useMemo(() => (snapshot?.notes ?? []).filter((n) => n.state === "open"), [snapshot]);
  const plan = useMemo(
    () => (settings ? layout(open, settings, quietGate(snapshot)) : { pinned: [], overflow: [], tray: [] }),
    [open, settings, snapshot],
  );

  const settling = settlingNotes(life, open).filter((n) => shown.current.includes(n.note.key));
  const presenting = settings?.presenting ?? false;
  const ordered = inShownOrder([...plan.pinned, ...settling], shown.current);
  const items = presenting ? ordered.filter(isUrgent) : ordered;
  useEffect(() => {
    shown.current = items.map((n) => n.note.key);
  });

  const mood = pipMood(snapshot, life, open, now);

  const release = useCallback(() => {
    setFocused(false);
    void api.releaseFocus().catch(() => undefined);
  }, []);

  useEffect(() => {
    const unlisten = onFocus(() => {
      setFocused(true);
      setSelected(0);
    });
    const blur = () => release();
    window.addEventListener("blur", blur);
    return () => {
      void unlisten.then((f) => f());
      window.removeEventListener("blur", blur);
    };
  }, [release]);

  useEffect(() => {
    if (selected >= items.length && items.length > 0) setSelected(items.length - 1);
  }, [items.length, selected]);

  useHitRegions(root, true);
  useNoteKeys(
    {
      notes: items,
      selected,
      select: setSelected,
      choose: evo.choose,
      undoLatest: evo.undoLatest,
      reply: (key) => setReplyFor((r) => ({ key, n: (r?.n ?? 0) + 1 })),
      release,
      isOpen: (key) => phaseOf(key, life, snapshot ?? { outbox: [], connection: "offline" }).kind === "open",
    },
    true,
  );

  const flyTarget = useCallback(() => pip.current?.getBoundingClientRect(), []);
  const handlersFor = (n: NoteView): NoteHandlers => ({
    choose: (intent) => evo.choose(n.note.key, intent),
    undo: () => evo.undo(n.note.key),
    dismiss: () => evo.dismiss(n.note.key),
    openLink: () => evo.run(() => api.openLink(n.note.key)),
    mute: () => {
      const id = n.source?.id;
      if (id) evo.run(() => api.muteSource(id, true));
    },
    expand: () => evo.run(() => expandVisual(n)),
  });

  const phaseFor = (n: NoteView) => phaseOf(n.note.key, life, snapshot ?? { outbox: [], connection: "offline" });
  const offline = snapshot?.connection === "offline";

  return (
    <div
      ref={root}
      className={`overlay${focused ? " overlay-focused" : ""}${presenting ? " overlay-presenting" : ""}`}
      onPointerDown={(e) => {
        if (focused && e.target === e.currentTarget) release();
      }}
    >
      <div className="overlay-dock">
        {presenting ? (
          <div className="present-stack">
            {items.map((n) => (
              <PresentBar key={n.note.key} view={n} phase={phaseFor(n)} handlers={handlersFor(n)} />
            ))}
          </div>
        ) : (
          <section className="note-stack" aria-label="Pinned notes">
            {items.map((n, i) => (
              <NoteCard
                key={n.note.key}
                view={n}
                phase={phaseFor(n)}
                now={now}
                selected={focused && i === selected}
                replySignal={replyFor?.key === n.note.key ? replyFor.n : undefined}
                flyTarget={flyTarget}
                handlers={handlersFor(n)}
              />
            ))}
          </section>
        )}
        <div className="pip-row">
          {evo.error && (
            <div className="toast" role="alert" data-hit>
              {evo.error}
            </div>
          )}
          {offline && (
            <span className="chip chip-muted pip-chip" data-hit title="Offline">
              <CloudOffIcon size={12} />
              Offline
            </span>
          )}
          {plan.overflow.length > 0 && !presenting && (
            <button
              type="button"
              className="more-pill"
              data-hit
              aria-label={`${plan.overflow.length} more notes`}
              onClick={() => evo.run(() => api.showPanel("notes"))}
            >
              +{plan.overflow.length}
            </button>
          )}
          <button
            type="button"
            className="pip-button"
            data-hit
            aria-label={`Pip, ${open.length} open notes`}
            onClick={() => evo.run(() => api.showPanel("notes"))}
          >
            <Pip ref={pip} mood={mood} notes={lampNotes(open)} size={presenting ? PIP_SIZE_PRESENTING : PIP_SIZE} />
          </button>
        </div>
      </div>
    </div>
  );
}
