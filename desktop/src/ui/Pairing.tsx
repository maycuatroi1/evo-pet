import { useState, type FormEvent } from "react";
import { api, errorText } from "../bridge.ts";
import "./pairing.css";

const deviceName = () => {
  const ua = navigator.userAgent;
  if (ua.includes("Mac")) return "Mac";
  if (ua.includes("Windows")) return "Windows PC";
  return "Linux PC";
};

export function Pairing({ relayUrl, heading = true }: { relayUrl: string | null; heading?: boolean }) {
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
      {heading && <h2 className="pairing-title">Pair this device</h2>}
      <label className="pairing-field">
        <span className="pairing-label">Relay</span>
        <input
          className="pairing-input"
          type="url"
          inputMode="url"
          autoComplete="url"
          spellCheck={false}
          placeholder="https://pet.example.com"
          required
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      <div className="pairing-card">
        <label className="pairing-field">
          <span className="pairing-label">Pairing code from another device, or a CLI token</span>
          <input
            className="pairing-code"
            autoComplete="one-time-code"
            spellCheck={false}
            placeholder="K7Q2M9XD"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <label className="pairing-field">
          <span className="pairing-label">This device is called</span>
          <input className="pairing-input" maxLength={80} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {error && (
          <p className="field-error" id="pair-error" role="alert">
            {error}
          </p>
        )}
        <div className="pairing-actions">
          <button type="submit" className="pairing-button" disabled={!valid || busy} aria-busy={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            <span>{busy ? "Pairing" : "Pair"}</span>
          </button>
        </div>
        <p className="pairing-note">A CLI token (evp_c_...) is used once to make a code and is not stored.</p>
      </div>
    </form>
  );
}
