import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, errorText, onTab, type Tab, TABS } from "../bridge.ts";
import { phaseOf, settlingNotes } from "../model/lifecycle.ts";
import { isHandPinned, layout } from "../model/onscreen.ts";
import { defaultQuietHours, quietGate } from "../model/quiet.ts";
import { headline, nextClock, quietUntilActive, stepAt } from "../model/summary.ts";
import { ago } from "../model/time.ts";
import { isUrgent, type Connection, type NoteView, type Settings, type Snapshot } from "../model/types.ts";
import { chatFor } from "../model/chat.ts";
import { ChatRows, waitingChats } from "./Chat.tsx";
import { GearIcon, UndoIcon } from "./icons.tsx";
import { KIND_LABEL, NoteCard, type NoteHandlers } from "./NoteCard.tsx";
import { Pairing } from "./Pairing.tsx";
import { Pip } from "./Pip.tsx";
import { expandVisual } from "./visual.ts";
import { lampNotes, pipMood, trayLamp, useNoteKeys } from "./hooks.ts";
import { useEvo, type Evo } from "./useEvo.ts";
import "./tray.css";

const FALLBACK: Settings = {
  relayUrl: null,
  onScreen: { decide: true, do: true, step: true, fyi: false, visual: false },
  maxPinned: 3,
  mutedSources: [],
  presenting: false,
  launchAtLogin: true,
  quietHours: defaultQuietHours,
  myNames: [],
};

const SNOOZE_MINUTES = 30;
const TAB_LABEL: Record<Tab, string> = { notes: "Notes", chats: "Chats", done: "Done" };
const CONNECTION_LABEL: Record<Connection, string> = {
  unpaired: "Not paired",
  connecting: "Connecting",
  online: "Online",
  offline: "Offline",
};

function Empty({ text }: { text: string }) {
  return <p className="empty">{text}</p>;
}

function rowMeta(n: NoteView, now: number): string {
  const source = n.source?.name;
  if (n.note.kind === "step" && n.note.steps?.length) {
    const at = stepAt(n);
    return [`Step ${at.index} of ${at.total}`, source].filter(Boolean).join(", ");
  }
  return [isUrgent(n) ? "Urgent" : KIND_LABEL[n.note.kind], source, ago(n.updated_at, now)].filter(Boolean).join(", ");
}

function swatchOf(n: NoteView): string {
  return isUrgent(n) ? "urgent" : n.note.kind;
}

function clockLabel(hhmm: string): string {
  return hhmm.replace(/^0(\d)/, "$1");
}

type RowProps = {
  view: NoteView;
  now: number;
  selected: boolean;
  expanded: boolean;
  onScreen: boolean;
  handPinned: boolean;
  toggle(): void;
  pin(on: boolean): void;
};

function NoteRow({ view, now, selected, expanded, onScreen, handPinned, toggle, pin }: RowProps) {
  const n = view.note;
  return (
    <div className={`tray-row${isUrgent(view) ? " tray-row-urgent" : ""}${selected ? " tray-row-selected" : ""}`} data-key={n.key}>
      <button type="button" className="tray-row-main" aria-expanded={expanded} onClick={toggle}>
        <span className={`tray-swatch tray-swatch-${swatchOf(view)}`} aria-hidden="true" />
        <span className="tray-row-text">
          <span className="tray-row-title">{n.title}</span>
          <span className="tray-row-meta">{rowMeta(view, now)}</span>
        </span>
      </button>
      {handPinned ? (
        <button type="button" className="tray-row-end tray-row-pin" aria-label={`Unpin ${n.title}`} onClick={() => pin(false)}>
          {onScreen ? "On screen" : "Pinned"}
        </button>
      ) : onScreen ? (
        <span className="tray-row-end">On screen</span>
      ) : (
        <button type="button" className="tray-row-end tray-row-pin" aria-label={`Pin ${n.title}`} onClick={() => pin(true)}>
          Pin
        </button>
      )}
    </div>
  );
}

function NotesTab({ evo, snapshot, open, onScreen }: { evo: Evo; snapshot: Snapshot; open: NoteView[]; onScreen: Set<string> }) {
  const { life, now } = evo;
  const [selected, setSelected] = useState(0);
  const [keyed, setKeyed] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const [replyFor, setReplyFor] = useState<{ key: string; n: number }>();
  const shown = useMemo(() => [...open, ...settlingNotes(life, open)], [life, open]);
  const pinned = snapshot.settings.pinned ?? [];

  useNoteKeys(
    {
      notes: shown,
      selected,
      select: (i) => {
        setKeyed(true);
        setSelected(i);
      },
      choose: evo.choose,
      undoLatest: evo.undoLatest,
      reply: (key) => {
        setExpanded(key);
        setReplyFor((r) => ({ key, n: (r?.n ?? 0) + 1 }));
      },
      chat: (view) => evo.run(() => api.showChat(chatFor(snapshot.chats, view))),
      release: () => void api.hidePanel(),
      isOpen: (key) => phaseOf(key, life, snapshot).kind === "open",
    },
    true,
  );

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

  const pin = (key: string, on: boolean) =>
    evo.run(() => api.saveSettings({ pinned: on ? [...pinned.filter((k) => k !== key), key] : pinned.filter((k) => k !== key) }));

  if (shown.length === 0) return <Empty text="All clear" />;
  return (
    <div className="tray-list">
      {shown.map((n, i) => {
        const key = n.note.key;
        const phase = phaseOf(key, life, snapshot);
        const card = (
          <NoteCard
            key={`${key}-card`}
            view={n}
            phase={phase}
            now={now}
            selected={keyed && i === selected}
            flat
            replySignal={replyFor?.key === key ? replyFor.n : undefined}
            handlers={handlersFor(n)}
          />
        );
        if (phase.kind !== "open") return card;
        return (
          <div key={key} className="tray-item">
            <NoteRow
              view={n}
              now={now}
              selected={keyed && i === selected}
              expanded={expanded === key}
              onScreen={onScreen.has(key)}
              handPinned={isHandPinned(n, snapshot.settings)}
              toggle={() => {
                setSelected(i);
                setExpanded((e) => (e === key ? undefined : key));
              }}
              pin={(on) => pin(key, on)}
            />
            {expanded === key && card}
          </div>
        );
      })}
      {snapshot.settings.mutedSources.length > 0 && <MutedSources snapshot={snapshot} evo={evo} />}
    </div>
  );
}

function MutedSources({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const names = new Map(snapshot.notes.flatMap((n) => (n.source ? [[n.source.id, n.source.name] as const] : [])));
  return (
    <section className="tray-muted" aria-label="Muted">
      <h2 className="tray-section">Muted</h2>
      {snapshot.settings.mutedSources.map((id) => (
        <div key={id} className="tray-row tray-row-flat">
          <span className="tray-row-title">{names.get(id) ?? id}</span>
          <button type="button" className="pill" onClick={() => evo.run(() => api.muteSource(id, false))}>
            Unmute
          </button>
        </div>
      ))}
    </section>
  );
}

function DoneTab({ evo, snapshot }: { evo: Evo; snapshot: Snapshot }) {
  const [notes, setNotes] = useState<NoteView[]>();
  const [error, setError] = useState<string>();
  const reopening = new Set(snapshot.outbox.filter((q) => q.action === "reopen").map((q) => q.key));
  const version = snapshot.notes.map((n) => `${n.note.key}:${n.seq}`).join(",");

  useEffect(() => {
    let live = true;
    api.finishedNotes().then(
      (list) => {
        if (!live) return;
        setNotes(list);
        setError(undefined);
      },
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [version]);

  if (error && !notes) return <Empty text={error} />;
  if (!notes) return <div className="spinner spinner-center" role="status" aria-label="Loading" />;
  const finished = notes.filter((n) => n.state !== "open").sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  if (finished.length === 0) return <Empty text="Nothing done yet" />;
  return (
    <div className="tray-list">
      {finished.map((n) => (
        <div key={n.note.key} className="tray-row tray-row-done">
          <span className={`tray-swatch tray-swatch-${n.note.kind}`} aria-hidden="true" />
          <span className="tray-row-text">
            <span className="tray-row-title">{n.note.title}</span>
            <span className="tray-row-meta">
              {[KIND_LABEL[n.note.kind], n.source?.name, n.state === "closed" ? "closed" : n.state, ago(n.updated_at, evo.now)]
                .filter(Boolean)
                .join(", ")}
            </span>
          </span>
          <button
            type="button"
            className="tray-row-end tray-row-pin"
            disabled={reopening.has(n.note.key) || n.state === "closed"}
            onClick={() => evo.run(() => api.reopen(n.note.key))}
          >
            <UndoIcon size={12} />
            <span>{reopening.has(n.note.key) ? "Reopening" : "Reopen"}</span>
          </button>
        </div>
      ))}
    </div>
  );
}

function Footer({ evo, snapshot, open }: { evo: Evo; snapshot: Snapshot; open: NoteView[] }) {
  const { quietHours, quietUntil } = snapshot.settings;
  const quiet = quietUntilActive(quietUntil, evo.now);
  const snoozeAll = () => evo.run(() => Promise.all(open.map((n) => api.snooze(n.note.key, SNOOZE_MINUTES))));
  const quietUntilEnd = () =>
    evo.run(async () => {
      const until = nextClock(quietHours.end, new Date());
      if (until) await api.saveSettings({ quietUntil: until.toISOString() });
    });
  return (
    <footer className="tray-foot">
      <button type="button" className="tray-foot-button" disabled={open.length === 0} onClick={snoozeAll}>
        Snooze all {SNOOZE_MINUTES}m
      </button>
      {quiet ? (
        <button type="button" className="tray-foot-button tray-foot-ink" onClick={() => evo.run(() => api.saveSettings({ quietUntil: null }))}>
          Quiet off
        </button>
      ) : (
        <button type="button" className="tray-foot-button tray-foot-ink" onClick={quietUntilEnd}>
          Quiet until {clockLabel(quietHours.end)}
        </button>
      )}
    </footer>
  );
}

export function Panel() {
  const evo = useEvo();
  const { snapshot, life, now } = evo;
  const [tab, setTab] = useState<Tab>("notes");
  const tabs = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unlisten = onTab(setTab);
    return () => void unlisten.then((f) => f());
  }, []);

  const plan = useMemo(() => layout(snapshot?.notes ?? [], snapshot?.settings ?? FALLBACK, quietGate(snapshot)), [snapshot]);
  const open = plan.tray;
  const onScreen = useMemo(() => new Set(plan.pinned.map((n) => n.note.key)), [plan]);
  const mood = pipMood(snapshot, life, open, now);
  const lamp = snapshot ? trayLamp(mood, open) : null;

  useEffect(() => {
    void api.setTrayLamp(lamp).catch(() => undefined);
  }, [lamp]);

  const onTabKey = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      const at = TABS.indexOf(tab);
      const next = TABS[(at + (e.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length] ?? "notes";
      setTab(next);
      tabs.current?.querySelector<HTMLElement>(`#tab-${next}`)?.focus();
    },
    [tab],
  );

  if (!snapshot) return <div className="panel tray" />;
  const connection = snapshot.connection;
  const queued = snapshot.outbox.length;
  const head = headline(open);
  const waiting = waitingChats(snapshot.chats).length;
  const sub = [
    connection !== "online" ? CONNECTION_LABEL[connection] : "",
    queued > 0 ? `${queued} queued` : "",
    head.detail,
    waiting > 0 ? `${waiting} new in chats` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const counts: Record<Tab, number | undefined> = { notes: open.length, chats: waiting, done: undefined };

  return (
    <div className="panel tray">
      <header className="tray-head">
        <Pip mood={mood} notes={lampNotes(open)} size={52} />
        <div className="tray-heading">
          <h1 className="tray-title">{snapshot.paired ? head.text : "evo-pet"}</h1>
          <p className={`tray-sub connection-${connection}`}>{sub || CONNECTION_LABEL[connection]}</p>
        </div>
        <button type="button" className="tray-gear" aria-label="Settings" onClick={() => evo.run(() => api.showSettings("setup"))}>
          <GearIcon size={22} />
        </button>
      </header>

      {!snapshot.paired ? (
        <Pairing relayUrl={snapshot.settings.relayUrl} />
      ) : (
        <>
          <div className="tray-tabs" role="tablist" aria-label="Views" ref={tabs} onKeyDown={onTabKey}>
            {TABS.map((t) => (
              <button
                key={t}
                id={`tab-${t}`}
                type="button"
                role="tab"
                className="tray-tab"
                aria-selected={tab === t}
                aria-controls={`tabpanel-${t}`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
              >
                {TAB_LABEL[t]}
                {counts[t] ? ` ${counts[t]}` : ""}
              </button>
            ))}
          </div>
          <main className="tray-body" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "notes" && <NotesTab evo={evo} snapshot={snapshot} open={open} onScreen={onScreen} />}
            {tab === "chats" && <ChatRows evo={evo} snapshot={snapshot} onOpen={(id) => evo.run(() => api.showChat(id))} />}
            {tab === "done" && <DoneTab evo={evo} snapshot={snapshot} />}
          </main>
          <Footer evo={evo} snapshot={snapshot} open={open} />
        </>
      )}
      {evo.error && (
        <div className="toast toast-panel" role="alert">
          {evo.error}
        </div>
      )}
    </div>
  );
}
