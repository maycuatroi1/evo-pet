import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { UNDO_MS, undoLeft, type Intent, type Phase, type Transient } from "../model/lifecycle.ts";
import { stepAt } from "../model/summary.ts";
import { noteTilt } from "../model/tilt.ts";
import { SNOOZES, ago, dueIn } from "../model/time.ts";
import { isUrgent, sourceName, type NoteKind, type NoteView, type Queued, type StepStatus } from "../model/types.ts";
import { AlertIcon, CheckIcon, ClockIcon, CloudOffIcon, LinkIcon, MuteIcon, SendIcon } from "./icons.tsx";
import { Menu, type MenuItem } from "./Menu.tsx";
import { liveOf, svgDataUri, svgOf } from "../model/visual.ts";

export const KIND_LABEL: Record<NoteKind, string> = {
  decide: "Decide",
  do: "Do",
  fyi: "FYI",
  step: "Step",
  visual: "Visual",
};

export const CHIP_LABEL: Record<NoteKind, string> = {
  decide: "DECIDE",
  do: "DO",
  fyi: "FYI",
  step: "STEPS",
  visual: "VISUAL",
};

export type VisualFormat = "SVG" | "HTML" | "CANVAS";

export function visualFormat(view: NoteView): VisualFormat {
  const live = liveOf(view.note);
  if (live === undefined && svgOf(view.note) !== undefined) return "SVG";
  return /<canvas[\s>]/i.test(live ?? view.note.body ?? "") ? "CANVAS" : "HTML";
}

export function chipLabel(view: NoteView): string {
  if (isUrgent(view)) return "URGENT";
  if (view.note.kind === "visual") return `${CHIP_LABEL.visual}, ${visualFormat(view)}`;
  return CHIP_LABEL[view.note.kind];
}

const MAX_REPLY = 4000;

export type NoteHandlers = {
  choose(intent: Intent): void;
  undo(): void;
  dismiss(): void;
  openLink(): void;
  mute(): void;
  expand(): void;
};

export type NoteCardProps = {
  view: NoteView;
  phase: Phase;
  now: number;
  selected?: boolean;
  flat?: boolean;
  replySignal?: number;
  flyTarget?: () => DOMRect | undefined;
  handlers: NoteHandlers;
};

type Primary = { label: string; icon?: ReactElement; run: () => void; pill?: boolean };

const done = (h: NoteHandlers, label: string): Primary => ({ label, run: () => h.choose({ kind: "done", label }) });

function primaryOf(view: NoteView, h: NoteHandlers): Primary | undefined {
  const n = view.note;
  if (n.kind === "decide") return undefined;
  if (n.kind === "visual") return { label: "Expand", run: h.expand, pill: true };
  if (isUrgent(view)) return done(h, "Ack");
  if (n.kind === "do") return done(h, "Done");
  if (n.kind === "step") return n.link ? { label: "Open run", icon: <LinkIcon />, run: h.openLink, pill: true } : done(h, "Done");
  return done(h, "Got it");
}

function chosenLabel(view: NoteView, item: Queued | undefined, intent: Intent | undefined): string {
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

function Chosen({ label }: { label: string }) {
  return (
    <div className="chosen">
      <CheckIcon size={14} />
      <span>{label}</span>
    </div>
  );
}

function UndoRow({ left, onUndo }: { left: number; onUndo: () => void }) {
  return (
    <div className="undo-row" role="status">
      <span className="undo-track" aria-hidden="true">
        <span className="undo-fill" style={{ transform: `scaleX(${left / UNDO_MS})` }} />
      </span>
      <span className="sr-only">{Math.ceil(left / 1000)} seconds to undo</span>
      <button type="button" className="pill" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

function settledText(t: Transient): { line: string; button: string } {
  switch (t.kind) {
    case "elsewhere": {
      const answer = answerLabel(t.note);
      return { line: answer ? `Answered elsewhere: ${answer}` : "Answered elsewhere", button: "OK" };
    }
    case "closed":
      return { line: t.text || "Closed by the hub", button: "Dismiss" };
    default:
      return { line: t.text ? `Not sent, the hub said ${t.text}` : "Not sent", button: "Dismiss" };
  }
}

function SentPill({ view, transient }: { view: NoteView; transient: Transient }) {
  const label = transient.label ?? answerLabel(transient.note) ?? "Done";
  const source = sourceName(view);
  return (
    <div className="sent-pill" role="status">
      <span className="sent-check" aria-hidden="true">
        <CheckIcon size={12} />
      </span>
      <span>{source ? `${label}, sent to ${source}` : `${label}, sent`}</span>
    </div>
  );
}

const STEP_GLYPH: Partial<Record<StepStatus, string>> = {
  done: "m5 12 5 5 9-10",
  running: "M12 6v6l4 2",
  failed: "M6 6l12 12M18 6 6 18",
  skipped: "M6 12h12",
};

function Steps({ view }: { view: NoteView }) {
  const steps = view.note.steps ?? [];
  const finished = steps.filter((s) => s.status === "done" || s.status === "skipped").length;
  const at = stepAt(view);
  return (
    <div className="steps">
      <div className="steps-progress">
        <span className="steps-track" aria-hidden="true">
          <span style={{ width: `${steps.length ? (finished / steps.length) * 100 : 0}%` }} />
        </span>
        <span className="steps-count">
          {at.index} of {at.total}
        </span>
      </div>
      <ol className="steps-list" aria-label={`step ${at.index} of ${at.total}`}>
        {steps.map((s) => {
          const status = s.status ?? "pending";
          const glyph = STEP_GLYPH[status];
          const detail = view.step_details?.[s.id];
          return (
            <li key={s.id} className={`step step-${status}`}>
              <span className="step-dot" aria-hidden="true">
                {glyph && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d={glyph} />
                  </svg>
                )}
              </span>
              <span className="step-label">{s.label}</span>
              {detail && (
                <span className={status === "failed" ? "step-detail" : "step-time"} title={detail}>
                  {detail}
                </span>
              )}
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

export function NoteCard({ view, phase, now, selected, flat, replySignal, flyTarget, handlers }: NoteCardProps) {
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

  const transient = phase.kind === "transient" ? phase.transient : undefined;
  const flying = transient?.kind === "sent";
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
  if (n.kind === "visual") {
    menu.push({ label: "Unpin", icon: <CheckIcon />, onSelect: () => handlers.choose({ kind: "done", label: "Unpinned" }), separatorBefore: true });
  }
  if (n.link) menu.push({ label: "Open link", icon: <LinkIcon />, onSelect: handlers.openLink, separatorBefore: n.kind !== "visual" });
  if (view.source) {
    menu.push({ label: `Mute ${view.source.name}`, icon: <MuteIcon />, onSelect: handlers.mute, separatorBefore: !n.link && n.kind !== "visual" });
  }

  const primary = primaryOf(view, handlers);
  const settled = transient !== undefined && transient.kind !== "sent";
  const classes = [
    "note",
    `note-${n.kind}`,
    urgent ? "note-urgent" : "",
    selected ? "note-selected" : "",
    settled ? "note-settled" : "",
    flying ? "note-flying" : "",
    flat ? "note-flat" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const style = { "--tilt": `${flat ? 0 : noteTilt(n.key)}deg`, ...fly } as CSSProperties;
  const label = `${urgent ? "Urgent " : ""}${KIND_LABEL[n.kind]}: ${n.title}`;

  if (transient?.kind === "sent") {
    return (
      <article ref={card} className={`${classes} note-sent`} style={style} aria-label={label} data-hit data-key={n.key}>
        <SentPill view={view} transient={transient} />
      </article>
    );
  }

  const options = [...(n.options ?? [])]
    .map((o, i) => ({ ...o, hint: i + 1 }))
    .sort((a, b) => Number(b.id === n.recommended) - Number(a.id === n.recommended));

  return (
    <article ref={card} className={classes} style={style} tabIndex={-1} aria-label={label} data-hit data-key={n.key}>
      {interactive && (
        <header className="note-head">
          <span className="type-chip">{chipLabel(view)}</span>
          <span className="note-meta">
            {source && <span className="note-source">{source}</span>}
            {due ? (
              <span className={due.late ? "note-due note-late" : "note-due"}>{due.text}</span>
            ) : (
              <time dateTime={view.updated_at}>{ago(view.updated_at, now)}</time>
            )}
          </span>
        </header>
      )}
      <h3 className="note-title">{n.title}</h3>
      {interactive && n.body && n.kind !== "visual" && <p className="note-body">{n.body}</p>}
      {interactive && n.kind === "step" && <Steps view={view} />}
      {interactive && n.kind === "visual" && <VisualPreview view={view} onExpand={handlers.expand} />}

      {transient ? (
        <>
          <p className="settled-line" role="status">
            {transient.kind === "failed" && <AlertIcon size={14} />}
            {settledText(transient).line}
          </p>
          <button type="button" className="option" onClick={handlers.dismiss}>
            {settledText(transient).button}
          </button>
        </>
      ) : phase.kind === "undo" ? (
        <>
          <Chosen label={phase.pending.intent.label} />
          <UndoRow left={undoLeft(phase.pending, now)} onUndo={handlers.undo} />
        </>
      ) : phase.kind === "queued" || phase.kind === "sending" ? (
        <>
          <Chosen label={chosenLabel(view, phase.item, phase.intent)} />
          <div className="status-line" role="status">
            {phase.kind === "queued" ? <CloudOffIcon size={14} /> : <span className="spinner" aria-hidden="true" />}
            <span>{phase.kind === "queued" ? "Waits for the hub" : "Sending"}</span>
          </div>
        </>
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
          <div className="note-row">
            <button type="button" className="pill" onClick={() => setReplying(false)}>
              Cancel
            </button>
            <button type="submit" className="pill pill-ink" disabled={!draft.trim()}>
              <SendIcon size={14} />
              <span>Send</span>
            </button>
          </div>
        </form>
      ) : (
        <>
          {options.length > 0 && (
            <div className="options">
              {options.map((o) => {
                const recommended = o.id === n.recommended;
                return (
                  <button
                    key={o.id}
                    type="button"
                    className={recommended ? "option option-ink" : "option"}
                    onClick={() => handlers.choose({ kind: "answer", option: o.id, label: o.label })}
                  >
                    <span className="option-label">{o.label}</span>
                    {recommended && <span className="option-tag">RECOMMENDED</span>}
                    {o.hint <= 3 && (
                      <kbd className="key-hint" aria-hidden="true">
                        {o.hint}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          <div className="note-row">
            {n.kind === "decide" && (
              <button type="button" className="pill" onClick={() => setReplying(true)}>
                <span>Reply</span>
                <kbd className="key-hint" aria-hidden="true">
                  R
                </kbd>
              </button>
            )}
            {primary && (
              <button type="button" className={primary.pill ? `pill${n.kind === "visual" ? " pill-ink" : ""}` : "option option-ink note-primary"} onClick={primary.run}>
                {primary.icon}
                <span>{primary.label}</span>
              </button>
            )}
            <Menu items={menu} label="More: snooze, open link, mute source" buttonClass="round-button" up />
          </div>
        </>
      )}
    </article>
  );
}
