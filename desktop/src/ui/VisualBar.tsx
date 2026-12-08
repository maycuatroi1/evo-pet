import { useEffect, useState } from "react";
import { api, errorText, type VisualFrame } from "../bridge.ts";
import { CloseIcon, LinkIcon, PinIcon } from "./icons.tsx";

export function VisualBar() {
  const [frame, setFrame] = useState<VisualFrame>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    api.visualFrame().then(setFrame, (e) => setError(errorText(e)));
  }, []);

  const run = (task: () => Promise<void>) => {
    task().catch((e) => setError(errorText(e)));
  };

  const togglePin = () => {
    if (!frame) return;
    const pinned = !frame.pinned;
    run(async () => {
      await api.visualPin(pinned);
      setFrame({ ...frame, pinned });
    });
  };

  return (
    <header className="visual-bar" role="toolbar" aria-label="Visual">
      <span className="kind-dot kind-dot-visual" aria-hidden="true" />
      <span className="visual-bar-title" title={error ?? frame?.title}>
        {error ?? frame?.title ?? ""}
      </span>
      <button type="button" className="button button-quiet button-small" aria-pressed={frame?.pinned ?? false} disabled={!frame} onClick={togglePin}>
        <PinIcon size={14} />
        <span>{frame?.pinned ? "Pinned" : "Pin"}</span>
      </button>
      <button type="button" className="button button-quiet button-small" disabled={!frame} onClick={() => run(api.visualOpenBrowser)}>
        <LinkIcon size={14} />
        <span>Open in browser</span>
      </button>
      <button type="button" className="icon-button" aria-label="Close" onClick={() => run(api.visualClose)}>
        <CloseIcon />
      </button>
    </header>
  );
}
