import { useEffect, useState } from "react";
import { api, errorText, type VisualFrame } from "../bridge.ts";
import { CloseIcon } from "./icons.tsx";
import "./visual.css";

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
    <header className="vbar" role="toolbar" aria-label="Visual">
      <span className="vbar-format">{frame?.format ?? "HTML"}</span>
      <span className="vbar-title" title={error ?? frame?.title}>
        {error ?? frame?.title ?? ""}
      </span>
      <button type="button" className={`vbar-pill${frame?.pinned ? " vbar-pill-on" : ""}`} aria-pressed={frame?.pinned ?? false} disabled={!frame} onClick={togglePin}>
        {frame?.pinned ? "Pinned" : "Pin"}
      </button>
      <button type="button" className="vbar-pill" disabled={!frame} onClick={() => run(api.visualOpenBrowser)}>
        Open in browser
      </button>
      <button type="button" className="vbar-close" aria-label="Close" onClick={() => run(api.visualClose)}>
        <CloseIcon size={16} />
      </button>
    </header>
  );
}
