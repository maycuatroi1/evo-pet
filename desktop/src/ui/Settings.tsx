import QRCode from "qrcode";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, errorText, onPage, PAGES, type Page } from "../bridge.ts";
import { pairingUri } from "../model/pairing.ts";
import { DAY_LABELS, parseClock, toggleDay } from "../model/quiet.ts";
import { ago } from "../model/time.ts";
import type { CreatedSource, Device, NoteKind, PairingCode, QuietHours, Snapshot, Source } from "../model/types.ts";
import { HUB_WEBHOOK_PATH, isHubSource, mcpConfig, shellExports, webhookUrl } from "../model/sources.ts";
import { CopyIcon } from "./icons.tsx";
import { Pairing } from "./Pairing.tsx";
import { useEvo, type Evo } from "./useEvo.ts";

const PAGE_LABEL: Record<Page, string> = {
  setup: "Setup",
  sources: "Sources",
  "on-screen": "On screen",
  "quiet-hours": "Quiet hours",
  devices: "Devices",
};

const KIND_LABEL: Record<NoteKind, string> = {
  decide: "Decide",
  do: "Do",
  step: "Steps",
  fyi: "FYI",
  visual: "Visuals",
};

const QR_SIZE = 220;

const pageFromHash = (): Page => PAGES.find((p) => `#${p}` === window.location.hash) ?? "setup";

function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (v) => {
        if (!live) return;
        setValue(v);
        setError(undefined);
      },
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { value, error, reload };
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h2 className="section-title">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="copy-field">
        <code>{value}</code>
        <button type="button" className="button button-quiet button-small" onClick={copy}>
          <CopyIcon size={14} />
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange(v: boolean): void; hint?: string }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-text">
        <span>{label}</span>
        {hint && <span className="row-sub">{hint}</span>}
      </span>
    </label>
  );
}

function Problem({ text }: { text: string | undefined }) {
  if (!text) return null;
  return (
    <p className="field-error" role="alert">
      {text}
    </p>
  );
}

function Secrets({ created, relayUrl, onDone }: { created: CreatedSource; relayUrl: string; onDone(): void }) {
  const cli = created.source.kind === "cli";
  return (
    <div className="secrets" role="status">
      <p className="secrets-note">Copy these now. The relay keeps only a hash and cannot show them again.</p>
      <CopyField label="Token" value={created.token} />
      {!cli && created.secret && <CopyField label="Signing secret" value={created.secret} />}
      {cli ? (
        <>
          <CopyField label="Shell" value={shellExports(relayUrl, created.token)} />
          <CopyField label="MCP" value={mcpConfig(relayUrl, created.token)} />
        </>
      ) : (
        <CopyField label="Webhook" value={webhookUrl(relayUrl)} />
      )}
      <button type="button" className="button button-quiet button-small" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function SetupPage({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const [hubUrl, setHubUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [linked, setLinked] = useState<string>();

  const link = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.linkHub(hubUrl.trim(), code.trim());
      setLinked(result.login ? `Linked as ${result.login}, source "${result.name}"` : `Linked, source "${result.name}"`);
      setCode("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (!snapshot.paired) {
    return (
      <Section title="Relay login">
        <p className="settings-hint">Enter your relay and a pairing code from another device, or a CLI token (evp_c_...). A CLI token is used once to make a code and is not stored.</p>
        <Pairing relayUrl={snapshot.settings.relayUrl} />
      </Section>
    );
  }

  return (
    <>
      <Section title="Relay">
        <div className="row row-flat">
          <span className="row-main">
            <span className="row-title">{snapshot.settings.relayUrl}</span>
            <span className="row-sub">{snapshot.connection === "online" ? "Connected" : snapshot.connection}</span>
          </span>
          <button
            type="button"
            className="button button-quiet button-small"
            onClick={() => {
              if (window.confirm("Unpair this computer? Notes stop arriving until you pair again.")) evo.run(api.unpair);
            }}
          >
            Unpair
          </button>
        </div>
      </Section>
      <Section title="Link a hub">
        <p className="settings-hint">On the hub, start the evo-pet link and copy the code it shows. Notes from the hub then arrive here as their own source.</p>
        <form className="settings-form" onSubmit={link}>
          <label className="field">
            <span className="field-label">Hub URL</span>
            <input type="url" spellCheck={false} placeholder="https://hub.example.com" required value={hubUrl} onChange={(e) => setHubUrl(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Link code</span>
            <input spellCheck={false} autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <Problem text={error} />
          {linked && <p className="settings-ok">{linked}</p>}
          <button type="submit" className="button button-primary" disabled={busy || !hubUrl.trim() || !code.trim()} aria-busy={busy}>
            {busy ? "Linking" : "Link hub"}
          </button>
        </form>
      </Section>
    </>
  );
}

function SourceRow({ source, snapshot, evo, onChanged, onCreated }: { source: Source; snapshot: Snapshot; evo: Evo; onChanged(): void; onCreated(c: CreatedSource): void }) {
  const [hubCode, setHubCode] = useState("");
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState<string>();
  const hub = isHubSource(source);
  const muted = snapshot.settings.mutedSources.includes(source.id);

  const rotate = async () => {
    const warn = hub
      ? "Rotate this hub's token? The hub is relinked with the new one."
      : "Rotate this source's token and secret? The old ones stop working now.";
    if (!window.confirm(warn)) return;
    setRotating(true);
    setError(undefined);
    try {
      onCreated(await api.rotateSource(source.id, hub ? hubCode.trim() : undefined));
      setHubCode("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setRotating(false);
    }
  };

  const remove = () => {
    if (!window.confirm(`Remove ${source.name}? Its token stops working.`)) return;
    evo.run(async () => {
      await api.deleteSource(source.id);
      onChanged();
    });
  };

  return (
    <li className="source">
      <div className="row row-flat">
        <span className="avatar" aria-hidden="true">
          {source.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="row-main">
          <span className="row-title">
            {source.name} {hub && <span className="chip chip-calm">hub</span>}
          </span>
          <span className="row-sub">added {ago(source.created_at, evo.now)}</span>
        </span>
        {source.kind !== "cli" && <Toggle label="Muted" checked={muted} onChange={(m) => evo.run(() => api.muteSource(source.id, m))} />}
        <button type="button" className="button button-quiet button-small" disabled={rotating || (hub && !hubCode.trim())} onClick={() => void rotate()}>
          {rotating ? "Rotating" : "Rotate"}
        </button>
        <button type="button" className="button button-quiet button-small" onClick={remove}>
          Remove
        </button>
      </div>
      {hub && (
        <label className="field field-inline">
          <span className="field-label">New link code from the hub, to rotate</span>
          <input spellCheck={false} value={hubCode} onChange={(e) => setHubCode(e.target.value)} />
        </label>
      )}
      <Problem text={error} />
    </li>
  );
}

function SourcesPage({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const sources = useLoad(api.listSources, []);
  const [created, setCreated] = useState<CreatedSource>();
  const [name, setName] = useState("");
  const [cliName, setCliName] = useState("");
  const [error, setError] = useState<string>();
  const relayUrl = snapshot.settings.relayUrl ?? "";

  const made = (c: CreatedSource) => {
    setCreated(c);
    sources.reload();
  };

  const create = (kind: "source" | "cli") => async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    try {
      made(kind === "source" ? await api.createSource(name.trim()) : await api.createCliToken(cliName.trim()));
      if (kind === "source") setName("");
      else setCliName("");
    } catch (err) {
      setError(errorText(err));
    }
  };

  const all = sources.value ?? [];
  const feeds = all.filter((s) => s.kind !== "cli");
  const clis = all.filter((s) => s.kind === "cli");
  const hubs = feeds.filter(isHubSource).length;

  return (
    <>
      {created && <Secrets created={created} relayUrl={relayUrl} onDone={() => setCreated(undefined)} />}
      <Section title="Webhook">
        <p className="settings-hint">
          Sources post notes here with their own token. A hub posts through its link ({HUB_WEBHOOK_PATH}...), so it needs no setup here.
        </p>
        <CopyField label="Notes webhook" value={webhookUrl(relayUrl)} />
      </Section>
      <Section title={`Sources${hubs > 0 ? `, ${hubs} hub${hubs > 1 ? "s" : ""}` : ""}`}>
        <Problem text={sources.error} />
        {!sources.value && !sources.error && <div className="spinner" role="status" aria-label="Loading" />}
        <ul className="rows">
          {feeds.map((s) => (
            <SourceRow key={s.id} source={s} snapshot={snapshot} evo={evo} onChanged={sources.reload} onCreated={made} />
          ))}
        </ul>
        <form className="settings-inline" onSubmit={create("source")}>
          <input aria-label="Source name" placeholder="New source name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="button button-quiet" disabled={!name.trim()}>
            Add source
          </button>
        </form>
      </Section>
      <Section title="CLI and MCP tokens">
        <ul className="rows">
          {clis.map((s) => (
            <SourceRow key={s.id} source={s} snapshot={snapshot} evo={evo} onChanged={sources.reload} onCreated={made} />
          ))}
        </ul>
        <form className="settings-inline" onSubmit={create("cli")}>
          <input aria-label="Token name" placeholder="Token name, e.g. laptop" maxLength={80} value={cliName} onChange={(e) => setCliName(e.target.value)} />
          <button type="submit" className="button button-quiet" disabled={!cliName.trim()}>
            New token
          </button>
        </form>
      </Section>
      <Problem text={error} />
    </>
  );
}

function OnScreenPage({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const { onScreen, maxPinned, presenting, launchAtLogin } = snapshot.settings;
  return (
    <>
      <Section title="Pin on screen">
        <p className="settings-hint">Kinds left off stay in the tray. Urgent notes always pin.</p>
        <div className="toggles">
          {(Object.keys(KIND_LABEL) as NoteKind[]).map((k) => (
            <Toggle key={k} label={KIND_LABEL[k]} checked={onScreen[k]} onChange={(v) => evo.run(() => api.saveSettings({ onScreen: { ...onScreen, [k]: v } }))} />
          ))}
        </div>
      </Section>
      <Section title="At most">
        <label className="field field-inline">
          <span className="field-label">Notes pinned at once</span>
          <input
            type="number"
            min={1}
            max={6}
            value={maxPinned}
            onChange={(e) => {
              const n = Math.min(6, Math.max(1, Number(e.target.value) || 1));
              evo.run(() => api.saveSettings({ maxPinned: n }));
            }}
          />
        </label>
      </Section>
      <Section title="Presenting">
        <Toggle label="Presenting" hint="Only urgent notes show while you present." checked={presenting} onChange={(v) => evo.run(() => api.setPresenting(v))} />
      </Section>
      <Section title="Start">
        <Toggle label="Open at login" checked={launchAtLogin} onChange={(v) => evo.run(() => api.saveSettings({ launchAtLogin: v }))} />
      </Section>
    </>
  );
}

function quietState(snapshot: Snapshot): string {
  const { quiet } = snapshot;
  if (!quiet.active) return "Pip is awake";
  if (quiet.schedule) return "Quiet now, by the schedule";
  return "Quiet now, because the system is in focus mode";
}

function QuietPage({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const q = snapshot.settings.quietHours;
  const [start, setStart] = useState(q.start);
  const [end, setEnd] = useState(q.end);
  const [names, setNames] = useState(snapshot.settings.myNames.join(", "));
  const save = (patch: Partial<QuietHours>) => evo.run(() => api.saveSettings({ quietHours: { ...q, ...patch } }));
  const saveClock = (which: "start" | "end", value: string) => {
    if (parseClock(value) !== undefined) save({ [which]: value });
  };
  const saveNames = () => {
    const list = names
      .split(",")
      .map((n) => n.trim().replace(/^@/, ""))
      .filter(Boolean);
    evo.run(() => api.saveSettings({ myNames: list }));
  };

  return (
    <>
      <p className={`quiet-state ${snapshot.quiet.active ? "quiet-state-on" : ""}`} role="status">
        {quietState(snapshot)}
        {snapshot.quiet.focus !== null && `, focus mode ${snapshot.quiet.focus ? "on" : "off"}`}
      </p>
      <Section title="Schedule">
        <Toggle label="Quiet on a schedule" checked={q.enabled} onChange={(v) => save({ enabled: v })} />
        <div className="settings-inline">
          <label className="field field-inline">
            <span className="field-label">From</span>
            <input type="time" value={start} disabled={!q.enabled} onChange={(e) => setStart(e.target.value)} onBlur={() => saveClock("start", start)} />
          </label>
          <label className="field field-inline">
            <span className="field-label">To</span>
            <input type="time" value={end} disabled={!q.enabled} onChange={(e) => setEnd(e.target.value)} onBlur={() => saveClock("end", end)} />
          </label>
        </div>
        <div className="days" role="group" aria-label="Days">
          {DAY_LABELS.map((label, day) => (
            <button
              key={label}
              type="button"
              className="day"
              aria-pressed={q.days.includes(day)}
              disabled={!q.enabled}
              onClick={() => save({ days: toggleDay(q.days, day) })}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="settings-hint">A window past midnight belongs to the day it starts.</p>
      </Section>
      <Section title="While quiet">
        <Toggle label="Urgent notes still wake Pip" checked={q.allowUrgent} onChange={(v) => save({ allowUrgent: v })} />
        <Toggle label="Follow the system's focus mode" hint="Do Not Disturb on macOS, notification banners off on Linux." checked={q.followFocus} onChange={(v) => save({ followFocus: v })} />
        <p className="settings-hint">Presenting (On screen page) shows urgent notes only.</p>
      </Section>
      <Section title="Mentions">
        <label className="field">
          <span className="field-label">Names that mention you in chats, comma separated</span>
          <input spellCheck={false} value={names} onChange={(e) => setNames(e.target.value)} onBlur={saveNames} />
        </label>
      </Section>
    </>
  );
}

function PairPhone({ relayUrl }: { relayUrl: string }) {
  const [code, setCode] = useState<PairingCode>();
  const [qr, setQr] = useState<string>();
  const [error, setError] = useState<string>();
  const uri = code ? pairingUri({ relay: relayUrl, code: code.code }) : undefined;

  useEffect(() => {
    if (!uri) return;
    let live = true;
    QRCode.toDataURL(uri, { width: QR_SIZE, margin: 1, errorCorrectionLevel: "M" }).then(
      (url) => live && setQr(url),
      (e: unknown) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [uri]);

  const make = () => {
    setError(undefined);
    setQr(undefined);
    api.createPairingCode().then(setCode, (e) => setError(errorText(e)));
  };

  return (
    <div className="pair-phone">
      {uri ? (
        <>
          {qr ? <img className="qr" src={qr} width={QR_SIZE} height={QR_SIZE} alt="Pairing QR code" /> : <div className="qr spinner" />}
          <div className="pair-phone-text">
            <p>Scan with the evo-pet app on your phone, or type the code.</p>
            <p className="pair-code">{code?.code}</p>
            <CopyField label="Link" value={uri} />
            {code && <p className="row-sub">Expires {new Date(code.expires_at).toLocaleTimeString()}, works once.</p>}
            <button type="button" className="button button-quiet button-small" onClick={make}>
              New code
            </button>
          </div>
        </>
      ) : (
        <button type="button" className="button button-primary" onClick={make}>
          Pair a phone
        </button>
      )}
      <Problem text={error} />
    </div>
  );
}

function DevicesPage({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const devices = useLoad(api.listDevices, []);
  const remove = (d: Device) => {
    if (!window.confirm(`Remove ${d.name}? It stops getting notes.`)) return;
    evo.run(async () => {
      await api.deleteDevice(d.id);
      devices.reload();
    });
  };
  return (
    <>
      <Section title="Pair a phone">
        <PairPhone relayUrl={snapshot.settings.relayUrl ?? ""} />
      </Section>
      <Section title="Devices" aside={<button type="button" className="button button-quiet button-small" onClick={devices.reload}>Refresh</button>}>
        <Problem text={devices.error} />
        <ul className="rows">
          {(devices.value ?? []).map((d) => (
            <li key={d.id} className="row row-flat">
              <span className="row-main">
                <span className="row-title">{d.name}</span>
                <span className="row-sub">
                  {d.platform}
                  {d.push ? ", push on" : ""}
                  {d.last_seen_at ? `, seen ${ago(d.last_seen_at, evo.now)}` : ""}
                </span>
              </span>
              <button type="button" className="button button-quiet button-small" onClick={() => remove(d)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

export function Settings() {
  const evo = useEvo();
  const { snapshot } = evo;
  const [page, setPage] = useState<Page>(pageFromHash);

  useEffect(() => {
    const unlisten = onPage(setPage);
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("hashchange", onHash);
      void unlisten.then((f) => f());
    };
  }, []);

  if (!snapshot) return <div className="settings" />;
  const needsPairing = !snapshot.paired && page !== "setup" && page !== "on-screen" && page !== "quiet-hours";

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="Settings">
        {PAGES.map((p) => (
          <button key={p} type="button" className="settings-nav-item" aria-current={p === page ? "page" : undefined} onClick={() => setPage(p)}>
            {PAGE_LABEL[p]}
          </button>
        ))}
      </nav>
      <main className="settings-body">
        <h1 className="settings-title">{PAGE_LABEL[page]}</h1>
        {needsPairing ? (
          <p className="settings-hint">Pair with a relay on the Setup page first.</p>
        ) : (
          <>
            {page === "setup" && <SetupPage snapshot={snapshot} evo={evo} />}
            {page === "sources" && <SourcesPage snapshot={snapshot} evo={evo} />}
            {page === "on-screen" && <OnScreenPage snapshot={snapshot} evo={evo} />}
            {page === "quiet-hours" && <QuietPage snapshot={snapshot} evo={evo} />}
            {page === "devices" && <DevicesPage snapshot={snapshot} evo={evo} />}
          </>
        )}
      </main>
      {evo.error && (
        <div className="toast toast-panel" role="alert">
          {evo.error}
        </div>
      )}
    </div>
  );
}
