import { useState, type FormEvent } from "react";
import { api, errorText } from "../bridge.ts";

const deviceName = () => {
  const ua = navigator.userAgent;
  if (ua.includes("Mac")) return "Mac";
  if (ua.includes("Windows")) return "Windows PC";
  return "Linux PC";
};

export function Pairing({ relayUrl }: { relayUrl: string | null }) {
  const [url, setUrl] = useState(relayUrl ?? "");
  const [code, setCode] = useState("");
  const [name, setName] = useState(deviceName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const valid = /^https?:\/\/\S+$/.test(url.trim()) && code.trim().length > 0 && name.trim().length > 0;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api.pair(url.trim(), code.trim(), name.trim());
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="pairing" onSubmit={submit} aria-describedby={error ? "pair-error" : undefined}>
      <h2 className="section-title">Pair this device</h2>
      <label className="field">
        <span className="field-label">Relay URL</span>
        <input type="url" inputMode="url" autoComplete="url" spellCheck={false} required value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Pairing code</span>
        <input autoComplete="one-time-code" spellCheck={false} required value={code} onChange={(e) => setCode(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">Device name</span>
        <input maxLength={80} required value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {error && (
        <p className="field-error" id="pair-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button button-primary button-wide" disabled={!valid || busy} aria-busy={busy}>
        {busy && <span className="spinner" aria-hidden="true" />}
        <span>{busy ? "Pairing" : "Pair"}</span>
      </button>
    </form>
  );
}
