import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { api, errorText, onTab, type Tab, TABS } from "../bridge.ts";
import { phaseOf, settlingNotes } from "../model/lifecycle.ts";
import { layout } from "../model/onscreen.ts";
import { ago } from "../model/time.ts";
import type { ChatSummary, Connection, NoteView, Settings, Snapshot } from "../model/types.ts";
import { CloseIcon, UndoIcon } from "./icons.tsx";
import { KIND_LABEL, NoteCard, type NoteHandlers } from "./NoteCard.tsx";
import { Pairing } from "./Pairing.tsx";
import { Pip } from "./Pip.tsx";
import { lampNotes, pipMood, trayLamp, useNoteKeys } from "./hooks.ts";
import { useEvo, type Evo } from "./useEvo.ts";

const FALLBACK: Settings = {
  relayUrl: null,
  onScreen: { decide: true, do: true, step: true, fyi: false, visual: false },
  maxPinned: 3,
  mutedSources: [],
  presenting: false,
  launchAtLogin: true,
};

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

function NotesTab({ evo, snapshot, open }: { evo: Evo; snapshot: Snapshot; open: NoteView[] }) {
  const { life, now } = evo;
  const [selected, setSelected] = useState(0);
  const [replyFor, setReplyFor] = useState<{ key: string; n: number }>();
  const shown = useMemo(() => {
    const settling = settlingNotes(life, open);
    return [...open, ...settling];
  }, [life, open]);

  useNoteKeys(
    {
      notes: shown,
      selected,
      select: setSelected,
      choose: evo.choose,
      undoLatest: evo.undoLatest,
      reply: (key) => setReplyFor((r) => ({ key, n: (r?.n ?? 0) + 1 })),
      release: () => void api.hidePanel(),
      isOpen: (key) => phaseOf(key, life, snapshot).kind === "open",
    },
    true,
  );

  const handlersFor = (n: NoteView): NoteHandlers => ({
    choose: (intent) => evo.choose(n.note.key, intent),
    undo: () => evo.undo(n.note.key),
    openLink: () => evo.run(() => api.openLink(n.note.key)),
    mute: () => {
      const id = n.source?.id;
      if (id) evo.run(() => api.muteSource(id, true));
    },
  });

  if (shown.length === 0) return <Empty text="All clear" />;
  return (
    <div className="list">
      {shown.map((n, i) => (
        <NoteCard
          key={n.note.key}
          view={n}
          phase={phaseOf(n.note.key, life, snapshot)}
          now={now}
          selected={i === selected}
          replySignal={replyFor?.key === n.note.key ? replyFor.n : undefined}
          handlers={handlersFor(n)}
        />
      ))}
      {snapshot.settings.mutedSources.length > 0 && <MutedSources snapshot={snapshot} evo={evo} />}
    </div>
  );
}

function MutedSources({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const names = new Map(snapshot.notes.flatMap((n) => (n.source ? [[n.source.id, n.source.name] as const] : [])));
  return (
    <section className="muted" aria-label="Muted">
      <h2 className="section-title">Muted</h2>
      <ul className="rows">
        {snapshot.settings.mutedSources.map((id) => (
          <li key={id} className="row">
            <span className="row-title">{names.get(id) ?? id}</span>
            <button type="button" className="button button-quiet button-small" onClick={() => evo.run(() => api.muteSource(id, false))}>
              Unmute
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChatsTab({ chats, now }: { chats: ChatSummary[]; now: number }) {
  if (chats.length === 0) return <Empty text="No chats" />;
  const sorted = [...chats].sort((a, b) => (b.last?.sent_at ?? "").localeCompare(a.last?.sent_at ?? ""));
  return (
    <ul className="rows">
      {sorted.map((c) => (
        <li key={c.id} className="row row-chat">
          <span className="avatar" aria-hidden="true">
            {c.source.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="row-main">
            <span className="row-title">{c.source.name}</span>
            {c.last && (
              <span className="row-sub">
                {c.last.from === "owner" ? "You: " : ""}
                {c.last.text}
              </span>
            )}
          </span>
          {c.last && (
            <time className="row-time" dateTime={c.last.sent_at}>
              {ago(c.last.sent_at, now)}
            </time>
          )}
        </li>
      ))}
    </ul>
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
    <ul className="rows">
      {finished.map((n) => (
        <li key={n.note.key} className="row">
          <span className={`kind-dot kind-dot-${n.note.kind}`} aria-hidden="true" />
          <span className="row-main">
            <span className="row-title">{n.note.title}</span>
            <span className="row-sub">
              {KIND_LABEL[n.note.kind]}
              {n.source ? `, ${n.source.name}` : ""}
              {`, ${n.state === "closed" ? "closed" : n.state}`}
            </span>
          </span>
          <time className="row-time" dateTime={n.updated_at}>
            {ago(n.updated_at, evo.now)}
          </time>
          <button
            type="button"
            className="button button-quiet button-small"
            disabled={reopening.has(n.note.key) || n.state === "closed"}
            onClick={() => evo.run(() => api.reopen(n.note.key))}
          >
            <UndoIcon size={12} />
            <span>{reopening.has(n.note.key) ? "Reopening" : "Reopen"}</span>
          </button>
        </li>
      ))}
    </ul>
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

  const open = useMemo(() => layout(snapshot?.notes ?? [], snapshot?.settings ?? FALLBACK).tray, [snapshot]);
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

  if (!snapshot) return <div className="panel" />;
  const connection = snapshot.connection;
  const queued = snapshot.outbox.length;

  return (
    <div className="panel">
      <header className="panel-head">
        <Pip mood={mood} notes={lampNotes(open)} size={32} />
        <div className="panel-heading">
          <h1 className="panel-title">evo-pet</h1>
          <span className={`connection connection-${connection}`}>
            <span className="connection-dot" aria-hidden="true" />
            {CONNECTION_LABEL[connection]}
            {queued > 0 && `, ${queued} queued`}
          </span>
        </div>
        <button type="button" className="icon-button" aria-label="Close" onClick={() => evo.run(api.hidePanel)}>
          <CloseIcon />
        </button>
      </header>

      {!snapshot.paired ? (
        <Pairing relayUrl={snapshot.settings.relayUrl} />
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Views" ref={tabs} onKeyDown={onTabKey}>
            {TABS.map((t) => (
              <button
                key={t}
                id={`tab-${t}`}
                type="button"
                role="tab"
                className="tab"
                aria-selected={tab === t}
                aria-controls={`tabpanel-${t}`}
                tabIndex={tab === t ? 0 : -1}
                onClick={() => setTab(t)}
              >
                {TAB_LABEL[t]}
                {t === "notes" && open.length > 0 && <span className="tab-count">{open.length}</span>}
              </button>
            ))}
          </div>
          <main className="panel-body" role="tabpanel" id={`tabpanel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "notes" && <NotesTab evo={evo} snapshot={snapshot} open={open} />}
            {tab === "chats" && <ChatsTab chats={snapshot.chats} now={now} />}
            {tab === "done" && <DoneTab evo={evo} snapshot={snapshot} />}
          </main>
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
