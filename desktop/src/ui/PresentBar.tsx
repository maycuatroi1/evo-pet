import type { Phase } from "../model/lifecycle.ts";
import { KEY_SNOOZE_MINUTES } from "../model/time.ts";
import { sourceName, type NoteView } from "../model/types.ts";
import { UndoIcon } from "./icons.tsx";
import type { NoteHandlers } from "./NoteCard.tsx";
import "./focus.css";

type Props = { view: NoteView; phase: Phase; handlers: NoteHandlers };

export function PresentBar({ view, phase, handlers }: Props) {
  const n = view.note;
  const source = sourceName(view);
  const status =
    phase.kind === "undo"
      ? phase.pending.intent.label
      : phase.kind === "queued"
        ? "Queued"
        : phase.kind === "sending"
          ? "Sending"
          : phase.kind === "transient"
            ? phase.transient.kind === "sent"
              ? "Sent"
              : phase.transient.kind === "elsewhere"
                ? "Answered elsewhere"
                : phase.transient.kind === "closed"
                  ? "Closed by the hub"
                  : "Not sent"
            : undefined;
  const recommended = n.options?.find((o) => o.id === n.recommended);
  const later = () => handlers.choose({ kind: "snooze", minutes: KEY_SNOOZE_MINUTES, label: "Snoozed" });

  return (
    <article className="present-bar" data-hit data-key={n.key} aria-label={`Urgent: ${n.title}`}>
      <span className="present-dot" aria-hidden="true" />
      <span className="present-title">{n.title}</span>
      {source && <span className="present-source">{source}</span>}
      {status ? (
        <span className="present-status" role="status">
          {status}
          {phase.kind === "undo" && (
            <button type="button" className="present-button" onClick={handlers.undo}>
              <UndoIcon size={12} />
              <span>Undo</span>
            </button>
          )}
        </span>
      ) : (
        <>
          {recommended ? (
            <button
              type="button"
              className="present-button present-button-ink"
              onClick={() => handlers.choose({ kind: "answer", option: recommended.id, label: recommended.label })}
            >
              {recommended.label}
            </button>
          ) : n.kind !== "decide" ? (
            <button type="button" className="present-button present-button-ink" onClick={() => handlers.choose({ kind: "done", label: "Ack" })}>
              Ack
            </button>
          ) : null}
          <button type="button" className="present-button" onClick={later}>
            Later
          </button>
        </>
      )}
    </article>
  );
}
