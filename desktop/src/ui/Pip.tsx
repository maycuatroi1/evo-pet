import { mountPip, type PipWebHandle } from "@evo-pet/pip/web";
import { pipHeight, type LampNote, type PipMood } from "@evo-pet/pip";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

type Props = { mood: PipMood; notes: readonly LampNote[]; size: number; light?: string };

export const Pip = forwardRef<HTMLDivElement, Props>(function Pip({ mood, notes, size, light }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const handle = useRef<PipWebHandle>(undefined);
  useImperativeHandle(ref, () => host.current as HTMLDivElement);

  useEffect(() => {
    if (!host.current) return;
    const pip = mountPip(host.current, { mood, notes, size, light });
    handle.current = pip;
    return () => {
      pip.destroy();
      handle.current = undefined;
    };
  }, []);

  const notesKey = notes.map((n) => `${n.kind}${n.urgent ? "!" : ""}`).join(",");
  const latest = useRef(notes);
  latest.current = notes;
  useEffect(() => {
    handle.current?.update({ mood, notes: latest.current, size, light });
  }, [mood, notesKey, size, light]);

  return <div className="pip" ref={host} style={{ width: size, height: pipHeight(size) }} />;
});
