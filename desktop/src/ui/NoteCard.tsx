import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { UNDO_MS, undoLeft, type Intent, type Phase } from "../model/lifecycle.ts";
import { SNOOZES, ago, dueIn } from "../model/time.ts";
import { isUrgent, sourceName, type NoteKind, type NoteView, type Queued } from "../model/types.ts";
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  CloudOffIcon,
  ExpandIcon,
  LinkIcon,
  MuteIcon,
  ReplyIcon,
  SendIcon,
  StepIcon,
  UndoIcon,
} from "./icons.tsx";
import { Menu, type MenuItem } from "./Menu.tsx";
import { svgDataUri, svgOf } from "../model/visual.ts";

export const KIND_LABEL: Record<NoteKind, string> = {
  decide: "Decide",
  do: "Do",
  fyi: "FYI",
  step: "Step",
  visual: "Visual",
};

const MAX_REPLY = 4000;

export type NoteHandlers = {
  choose(intent: Intent): void;
  undo(): void;
  openLink(): void;
  mute(): void;
  expand(): void;
};

type Props = {
  view: NoteView;
  phase: Phase;
  now: number;
  selected?: boolean;
  replySignal?: number;
  flyTarget?: () => DOMRect | undefined;
  handlers: NoteHandlers;
};

type Primary = { label: string; icon: ReactElement; run: () => void };

function primaryOf(view: NoteView, h: NoteHandlers): Primary | undefined {
  const n = view.note;
  switch (n.kind) {
    case "decide":
      return undefined;
    case "do":
      return { label: "Done", icon: <CheckIcon />, run: () => h.choose({ kind: "done", label: "Done" }) };
    case "step":
      return n.link
        ? { label: "Open run", icon: <LinkIcon />, run: h.openLink }
        : { label: "Done", icon: <CheckIcon />, run: () => h.choose({ kind: "done", label: "Done" }) };
    case "visual":
      return n.link
        ? { label: "Open", icon: <LinkIcon />, run: h.openLink }
        : { label: "Got it", icon: <CheckIcon />, run: () => h.choose({ kind: "done", label: "Got it" }) };
    case "fyi":
      return { label: "Got it", icon: <CheckIcon />, run: () => h.choose({ kind: "done", label: "Got it" }) };
  }
}

function queuedLabel(view: NoteView, item: Queued | undefined, intent: Intent | undefined): string {
  if (intent) return intent.label;
  if (!item) return "";
  switch (item.action) {
    case "answer": {
      const option = view.note.options?.find((o) => o.id === item.answer.option);
      return option?.label ?? "Reply";
    }
    case "snooze":
      return "Snoozed";
    case "done":
      return "Done";
    case "reopen":
      return "Reopened";
  }
}

function answerLabel(view: NoteView): string | undefined {
  const a = view.answer;
  if (!a) return undefined;
  const option = view.note.options?.find((o) => o.id === a.option);
  return option?.label ?? a.text ?? undefined;
}

function UndoBar({ label, left, onUndo }: { label: string; left: number; onUndo: () => void }) {
  const seconds = Math.ceil(left / 1000);
  return (
    <div className="status-bar" role="status">
      <span className="status-label">{label}</span>
      <span className="undo-track" aria-hidden="true">
        <span className="undo-fill" style={{ transform: `scaleX(${left / UNDO_MS})` }} />
      </span>
      <button type="button" className="button button-quiet" onClick={onUndo}>
        <UndoIcon />
        <span>Undo</span>
        <span className="key-hint" aria-hidden="true">
          {seconds}s
        </span>
      </button>
    </div>
  );
}

function StatusLine({ phase, view }: { phase: Phase; view: NoteView }) {
  switch (phase.kind) {
    case "queued":
      return (
        <div className="status-bar" role="status">
          <span className="status-label">{queuedLabel(view, phase.item, phase.intent)}</span>
          <span className="chip chip-muted">
            <CloudOffIcon size={12} />
            Queued
          </span>
        </div>
      );
    case "sending":
      return (
        <div className="status-bar" role="status">
          <span className="status-label">{queuedLabel(view, phase.item, phase.intent)}</span>
          <span className="chip chip-accent">
            <span className="spinner" aria-hidden="true" />
            Sending
          </span>
        </div>
      );
    case "transient": {
      const t = phase.transient;
      if (t.kind === "sent")
        return (
          <div className="status-bar" role="status">
            <span className="chip chip-calm">
              <CheckIcon size={12} />
              Sent
            </span>
          </div>
        );
      if (t.kind === "elsewhere") {
        const answer = answerLabel(t.note);
        return (
          <div className="status-bar" role="status">
            <span className="chip chip-muted">Answered elsewhere</span>
            {answer && <span className="status-label">{answer}</span>}
          </div>
        );
      }
      if (t.kind === "closed")
        return (
          <div className="status-bar" role="status">
            <span className="chip chip-muted">Closed by the hub</span>
            {t.text && <span className="status-label">{t.text}</span>}
          </div>
        );
      return (
        <div className="status-bar" role="alert">
          <span className="chip chip-urgent">
            <AlertIcon size={12} />
            Not sent
          </span>
          {t.text && <span className="status-label">{t.text}</span>}
        </div>
      );
    }
    default:
      return null;
  }
}

function Steps({ view }: { view: NoteView }) {
  const steps = view.note.steps ?? [];
  const done = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  return (
    <div className="steps">
      <div className="steps-progress" aria-hidden="true">
        <span style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} />
      </div>
      <ol className="steps-list" aria-label={`${done} of ${steps.length} steps`}>
        {steps.map((s) => {
          const status = s.status ?? "pending";
          const detail = view.step_details?.[s.id];
          return (
            <li key={s.id} className={`step step-${status}`}>
              <StepIcon status={status} size={14} />
              <span className="step-label">{s.label}</span>
              {detail && <span className="step-detail">{detail}</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function VisualPreview({ view, onExpand }: { view: NoteView; onExpand: () => void }) {
  const svg = svgOf(view.note);
  return (
    <button type="button" className="visual-preview" onClick={onExpand} aria-label={`Expand ${view.note.title}`}>
      {svg !== undefined ? (
        <img src={svgDataUri(svg)} alt="" draggable={false} />
      ) : (
        <span className="visual-placeholder">Opens in its own window</span>
      )}
    </button>
  );
}

export function NoteCard({ view, phase, now, selected, replySignal, flyTarget, handlers }: Props) {
  const n = view.note;
  const urgent = isUrgent(view);
  const [replying, setReplying] = useState(false);
  const [draft, setDraft] = useState("");
  const [fly, setFly] = useState<CSSProperties>();
  const card = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const interactive = phase.kind === "open";
  const source = sourceName(view);
  const due = n.due ? dueIn(n.due, now) : undefined;

  useEffect(() => {
    if (replySignal && n.kind === "decide" && interactive) setReplying(true);
  }, [replySignal, n.kind, interactive]);

  useEffect(() => {
    if (replying) field.current?.focus();
  }, [replying]);

  useEffect(() => {
    if (selected) card.current?.focus({ preventScroll: false });
  }, [selected]);

  const flying = phase.kind === "transient" && phase.transient.kind === "sent";
  useLayoutEffect(() => {
    if (!flying || !card.current) return;
    const target = flyTarget?.();
    if (!target) return;
    const from = card.current.getBoundingClientRect();
    const dx = target.left + target.width / 2 - (from.left + from.width / 2);
    const dy = target.top + target.height / 2 - (from.top + from.height / 2);
    setFly({ "--fly-x": `${dx}px`, "--fly-y": `${dy}px` } as CSSProperties);
  }, [flying, flyTarget]);

  const sendReply = () => {
    const text = draft.trim();
    if (!text) return;
    handlers.choose({ kind: "answer", text, label: "Reply" });
    setReplying(false);
    setDraft("");
  };

  const menu: MenuItem[] = SNOOZES.map((s) => ({
    label: s.label === "Tomorrow" ? "Snooze until tomorrow" : `Snooze ${s.label}`,
    icon: <ClockIcon />,
    onSelect: () => handlers.choose({ kind: "snooze", minutes: s.minutes(new Date()), label: "Snoozed" }),
  }));
  if (n.link) menu.push({ label: "Open link", icon: <LinkIcon />, onSelect: handlers.openLink, separatorBefore: true });
  if (view.source) {
    menu.push({ label: `Mute ${view.source.name}`, icon: <MuteIcon />, onSelect: handlers.mute, separatorBefore: !n.link });
  }

  const primary = primaryOf(view, handlers);
  const settled = phase.kind === "transient";
  const classes = [
    "note",
    `note-${n.kind}`,
    urgent ? "note-urgent" : "",
    selected ? "note-selected" : "",
    settled ? "note-settled" : "",
    flying ? "note-flying" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article
      ref={card}
      className={classes}
      style={fly}
      tabIndex={-1}
      aria-label={`${urgent ? "Urgent " : ""}${KIND_LABEL[n.kind]}: ${n.title}`}
      data-hit
      data-key={n.key}
    >
      <header className="note-head">
        <span className="kind-tag">{KIND_LABEL[n.kind]}</span>
        {urgent && (
          <span className="chip chip-urgent">
            <AlertIcon size={12} />
            Urgent
          </span>
        )}
        <span className="note-meta">
          {source && <span className="note-source">{source}</span>}
          {due ? (
            <span className={due.late ? "note-due note-late" : "note-due"}>{due.text}</span>
          ) : (
            <time dateTime={view.updated_at}>{ago(view.updated_at, now)}</time>
          )}
        </span>
        {interactive && <Menu items={menu} label="More" />}
      </header>
      <h3 className="note-title">{n.title}</h3>
      {n.body && n.kind !== "visual" && <p className="note-body">{n.body}</p>}
      {n.kind === "step" && <Steps view={view} />}
      {n.kind === "visual" && <VisualPreview view={view} onExpand={handlers.expand} />}

      {phase.kind === "undo" ? (
        <UndoBar label={phase.pending.intent.label} left={undoLeft(phase.pending, now)} onUndo={handlers.undo} />
      ) : phase.kind !== "open" ? (
        <StatusLine phase={phase} view={view} />
      ) : replying ? (
        <form
          className="reply"
          onSubmit={(e) => {
            e.preventDefault();
            sendReply();
          }}
        >
          <label className="sr-only" htmlFor={`reply-${n.key}`}>
            Reply
          </label>
          <textarea
            id={`reply-${n.key}`}
            ref={field}
            value={draft}
            maxLength={MAX_REPLY}
            rows={3}
            placeholder="Reply"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                sendReply();
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setReplying(false);
              }
            }}
          />
          <div className="actions">
            <button type="button" className="button button-quiet" onClick={() => setReplying(false)}>
              Cancel
            </button>
            <button type="submit" className="button button-primary" disabled={!draft.trim()}>
              <SendIcon />
              <span>Send</span>
            </button>
          </div>
        </form>
      ) : (
        <div className="actions">
          {n.kind === "decide" &&
            n.options?.map((o, i) => (
              <button
                key={o.id}
                type="button"
                className={o.id === n.recommended ? "button button-primary" : "button"}
                onClick={() => handlers.choose({ kind: "answer", option: o.id, label: o.label })}
              >
                <span>{o.label}</span>
                {i < 3 && (
                  <kbd className="key-hint" aria-hidden="true">
                    {i + 1}
                  </kbd>
                )}
              </button>
            ))}
          {n.kind === "decide" && (
            <button type="button" className="button button-quiet" onClick={() => setReplying(true)}>
              <ReplyIcon />
              <span>Reply</span>
              <kbd className="key-hint" aria-hidden="true">
                R
              </kbd>
            </button>
          )}
          {n.kind === "visual" && (
            <button type="button" className="button button-quiet" onClick={handlers.expand}>
              <ExpandIcon />
              <span>Expand</span>
            </button>
          )}
          {primary && (
            <button type="button" className="button button-primary" onClick={primary.run}>
              {primary.icon}
              <span>{primary.label}</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
}
