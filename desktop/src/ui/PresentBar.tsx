import type { Phase } from "../model/lifecycle.ts";
import { sourceName, type NoteView } from "../model/types.ts";
import { AlertIcon, UndoIcon } from "./icons.tsx";
import type { NoteHandlers } from "./NoteCard.tsx";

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

  return (
    <article className="present-bar" data-hit data-key={n.key} aria-label={`Urgent: ${n.title}`}>
      <AlertIcon size={14} className="present-icon" />
      <span className="present-title">{n.title}</span>
      {source && <span className="present-source">{source}</span>}
      {status ? (
        <span className="present-status" role="status">
          {status}
          {phase.kind === "undo" && (
            <button type="button" className="button button-quiet button-small" onClick={handlers.undo}>
              <UndoIcon size={12} />
              <span>Undo</span>
            </button>
          )}
        </span>
      ) : recommended ? (
        <button
          type="button"
          className="button button-primary button-small"
          onClick={() => handlers.choose({ kind: "answer", option: recommended.id, label: recommended.label })}
        >
          {recommended.label}
        </button>
      ) : n.kind !== "decide" ? (
        <button type="button" className="button button-primary button-small" onClick={() => handlers.choose({ kind: "done", label: "Done" })}>
          Done
        </button>
      ) : null}
    </article>
  );
}
