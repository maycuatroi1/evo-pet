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
import { Pip } from "./Pip.tsx";
import { useEvo, type Evo } from "./useEvo.ts";
import "./settings.css";

const since = (iso: string, now: number) => {
  const a = ago(iso, now);
  return a === "now" ? "just now" : `${a} ago`;
};

type SetPage = (p: Page) => void;

const PAGE_LABEL: Record<Page, string> = {
  setup: "Setup",
  sources: "Sources",
  "on-screen": "On screen",
  "quiet-hours": "Quiet hours",
  devices: "Devices",
};

const RAIL: readonly Page[] = ["sources", "on-screen", "quiet-hours", "devices", "setup"];

const FIRST_RUN: readonly { page: Page; label: string }[] = [
  { page: "setup", label: "Pair this device" },
  { page: "on-screen", label: "What goes on screen" },
  { page: "devices", label: "Add your phone" },
  { page: "sources", label: "Webhooks and agents" },
];

const KINDS: readonly { kind: NoteKind; label: string }[] = [
  { kind: "decide", label: "Decide" },
  { kind: "do", label: "Do" },
  { kind: "step", label: "Steps" },
  { kind: "visual", label: "Visual" },
  { kind: "fyi", label: "FYI" },
];

const MAX_PINNED = 6;
const QR_SIZE = 176;
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
const DAY_MINUTES = 24 * 60;

const PLATFORM: Record<string, string> = { macos: "macOS", ios: "iOS", android: "Android", windows: "Windows", linux: "Linux" };
const ICON = {
  laptop: "M4 6h16v10H4zM2 19h20",
  phone: "M8 3h8v18H8zM11 18h2",
  desk: "M3 5h18v11H3zM9 20h6M12 16v4",
};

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

function Head({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <header className="set-head">
      <h1 className="set-title">{title}</h1>
      {aside}
    </header>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h2 className="set-group-title">{title}</h2>
      {children}
    </section>
  );
}

function useCopy(): [boolean, (value: string) => void] {
  const [copied, setCopied] = useState(false);
  const copy = (value: string) => {
    void navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return [copied, copy];
}

function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <button type="button" className="set-btn" onClick={() => copy(value)}>
      {copied ? "Copied" : label}
    </button>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, copy] = useCopy();
  return (
    <div className="set-field">
      <span className="set-label">{label}</span>
      <div className="set-copy">
        <code>{value}</code>
        <button type="button" className="set-btn" onClick={() => copy(value)}>
          <CopyIcon size={14} />
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
    </div>
  );
}

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange(v: boolean): void; hint?: string }) {
  return (
    <label className="set-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="set-check-text">
        <span>{label}</span>
        {hint && <span className="set-sub">{hint}</span>}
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
    <div className="set-card set-card-lift set-secrets" role="status">
      <p className="set-strong">Copy these now. The relay keeps only a hash and cannot show them again.</p>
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
      <button type="button" className="set-btn set-btn-ink set-self-start" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function FirstRunPage({ relayUrl }: { relayUrl: string | null }) {
  return (
    <>
      <Head title="Pair this device" />
      <Pairing relayUrl={relayUrl} heading={false} />
    </>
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

  return (
    <>
      <Head title="Setup" />
      <Group title="RELAY">
        <div className="set-card set-row">
          <span className="set-main">
            <span className="set-name">{snapshot.settings.relayUrl}</span>
            <span className={`set-sub${snapshot.connection === "online" ? "" : " set-warn"}`}>
              {snapshot.connection === "online" ? "Connected" : snapshot.connection}
            </span>
          </span>
          <button
            type="button"
            className="set-btn"
            onClick={() => {
              if (window.confirm("Unpair this computer? Notes stop arriving until you pair again.")) evo.run(api.unpair);
            }}
          >
            Unpair
          </button>
        </div>
      </Group>
      <Group title="LINK A HUB">
        <form className="set-card set-card-lift set-form" onSubmit={link}>
          <p className="set-sub">On the hub, start the Evo Pet link and copy the code it shows. Notes from the hub then arrive here as their own source.</p>
          <div className="set-fields">
            <label className="set-field set-grow">
              <span className="set-label">Hub</span>
              <input className="set-input" type="url" spellCheck={false} placeholder="https://hub.example.com" required value={hubUrl} onChange={(e) => setHubUrl(e.target.value)} />
            </label>
            <label className="set-field">
              <span className="set-label">Link code</span>
              <input className="set-input set-mono" spellCheck={false} autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
          </div>
          <Problem text={error} />
          {linked && <p className="set-ok">{linked}</p>}
          <button type="submit" className="set-btn set-btn-ink set-btn-big set-self-start" disabled={busy || !hubUrl.trim() || !code.trim()} aria-busy={busy}>
            {busy ? "Linking" : "Link hub"}
          </button>
        </form>
      </Group>
    </>
  );
}

const hostOf = (url: string | null | undefined): string | undefined => {
  try {
    return url ? new URL(url).host : undefined;
  } catch {
    return undefined;
  }
};

function useSourceActions(source: Source, evo: Evo, onChanged: () => void, onCreated: (c: CreatedSource) => void) {
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState<string>();
  const hub = isHubSource(source);

  const rotate = async (hubCode?: string) => {
    const warn = hub
      ? "Rotate this hub's token? The hub is relinked with the new one."
      : "Rotate this source's token and secret? The old ones stop working now.";
    if (!window.confirm(warn)) return false;
    setRotating(true);
    setError(undefined);
    try {
      onCreated(await api.rotateSource(source.id, hubCode));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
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

  return { rotating, error, rotate, remove };
}

type RowProps = { source: Source; snapshot: Snapshot; evo: Evo; onChanged(): void; onCreated(c: CreatedSource): void };

type HubProps = { host: string; sources: Source[]; snapshot: Snapshot; evo: Evo; onChanged(): void; onCreated(c: CreatedSource): void };

function HubCard({ host, sources, snapshot, evo, onChanged, onCreated }: HubProps) {
  const [pick, setPick] = useState(sources[0]?.id ?? "");
  const picked = sources.find((s) => s.id === pick) ?? sources[0];
  const { rotating, error, rotate } = useSourceActions(picked ?? sources[0]!, evo, onChanged, onCreated);
  const [asking, setAsking] = useState(false);
  const [hubCode, setHubCode] = useState("");
  const oldest = sources.reduce((a, s) => (s.created_at < a ? s.created_at : a), sources[0]?.created_at ?? "");

  const remove = () => {
    if (!window.confirm(`Remove ${host} and its ${sources.length} project${sources.length === 1 ? "" : "s"}? Their tokens stop working.`)) return;
    evo.run(async () => {
      for (const s of sources) await api.deleteSource(s.id);
      onChanged();
    });
  };

  return (
    <li className="set-card">
      <div className="set-row">
        <span className="set-main">
          <span className="set-name">{host}</span>
          <span className="set-chips">
            {sources.map((s) => {
              const muted = snapshot.settings.mutedSources.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`set-chip${muted ? " set-chip-off" : " set-chip-on"}`}
                  aria-pressed={!muted}
                  title={muted ? `Unmute ${s.name}` : `Mute ${s.name}`}
                  onClick={() => evo.run(() => api.muteSource(s.id, !muted))}
                >
                  {s.name}
                </button>
              );
            })}
          </span>
        </span>
        <span className="set-meta">added {since(oldest, evo.now)}</span>
        <button type="button" className="set-btn" aria-expanded={asking} onClick={() => setAsking((a) => !a)}>
          Rotate
        </button>
        <button type="button" className="set-btn" onClick={remove}>
          Remove
        </button>
      </div>
      {asking && (
        <form
          className="set-fields set-inline"
          onSubmit={(e) => {
            e.preventDefault();
            void rotate(hubCode.trim()).then((ok) => {
              if (!ok) return;
              setHubCode("");
              setAsking(false);
            });
          }}
        >
          {sources.length > 1 && (
            <label className="set-field">
              <span className="set-label">Project</span>
              <select className="set-input" value={picked?.id} onChange={(e) => setPick(e.target.value)}>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="set-field set-grow">
            <span className="set-label">New link code from the hub, to rotate</span>
            <input className="set-input set-mono" spellCheck={false} value={hubCode} onChange={(e) => setHubCode(e.target.value)} />
          </label>
          <button type="submit" className="set-btn set-btn-ink" disabled={rotating || !hubCode.trim()}>
            {rotating ? "Rotating" : "Rotate"}
          </button>
        </form>
      )}
      <Problem text={error} />
    </li>
  );
}

function hubGroups(hubs: readonly Source[]): [string, Source[]][] {
  const groups = new Map<string, Source[]>();
  for (const s of hubs) {
    const host = hostOf(s.inbound_url) ?? s.name;
    groups.set(host, [...(groups.get(host) ?? []), s]);
  }
  return [...groups];
}

function HookRow({ source, snapshot, evo, onChanged, onCreated }: RowProps) {
  const { rotating, error, rotate, remove } = useSourceActions(source, evo, onChanged, onCreated);
  const muted = snapshot.settings.mutedSources.includes(source.id);
  const url = webhookUrl(snapshot.settings.relayUrl ?? "");
  return (
    <li className="set-card">
      <div className="set-row">
        <span className="set-hook">
          <span className="set-name set-hook-name">{source.name}</span>
          <code className="set-url">{url}</code>
        </span>
        <span className="set-meta">{muted ? "muted" : `added ${since(source.created_at, evo.now)}`}</span>
        <CopyButton value={url} />
        <button type="button" className="set-btn" aria-pressed={muted} onClick={() => evo.run(() => api.muteSource(source.id, !muted))}>
          {muted ? "Unmute" : "Mute"}
        </button>
        <button type="button" className="set-btn" disabled={rotating} onClick={() => void rotate()}>
          {rotating ? "Rotating" : "Rotate"}
        </button>
        <button type="button" className="set-btn" onClick={remove}>
          Remove
        </button>
      </div>
      <Problem text={error} />
    </li>
  );
}

function AgentRow({ source, evo, onChanged, onCreated }: RowProps) {
  const { rotating, error, rotate, remove } = useSourceActions(source, evo, onChanged, onCreated);
  return (
    <li className="set-card">
      <div className="set-row">
        <span className="set-main">
          <span className="set-name">{source.name}</span>
          <code className="set-url">EVO_PET_TOKEN=evp_c_••••••</code>
        </span>
        <span className="set-meta">added {since(source.created_at, evo.now)}</span>
        <button type="button" className="set-btn" disabled={rotating} onClick={() => void rotate()}>
          {rotating ? "Rotating" : "Rotate"}
        </button>
        <button type="button" className="set-btn" onClick={remove}>
          Remove
        </button>
      </div>
      <Problem text={error} />
    </li>
  );
}

function NameForm({ label, placeholder, submit, onCancel }: { label: string; placeholder: string; submit(name: string): Promise<void>; onCancel?(): void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="set-card set-row set-dashed"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(name.trim()).then(() => setName(""));
      }}
    >
      <input className="set-input set-grow" aria-label={placeholder} placeholder={placeholder} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="set-btn set-btn-ink" disabled={!name.trim()}>
        {label}
      </button>
      {onCancel && (
        <button type="button" className="set-btn" onClick={onCancel}>
          Cancel
        </button>
      )}
    </form>
  );
}

function SourcesPage({ snapshot, evo, setPage }: { snapshot: Snapshot; evo: Evo; setPage: SetPage }) {
  const sources = useLoad(api.listSources, []);
  const [created, setCreated] = useState<CreatedSource>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string>();
  const relayUrl = snapshot.settings.relayUrl ?? "";

  const made = (c: CreatedSource) => {
    setCreated(c);
    sources.reload();
  };

  const create = (kind: "source" | "cli") => async (name: string) => {
    setError(undefined);
    try {
      made(kind === "source" ? await api.createSource(name) : await api.createCliToken(name));
      if (kind === "source") setAdding(false);
    } catch (err) {
      setError(errorText(err));
      throw err;
    }
  };

  const all = sources.value ?? [];
  const hubs = all.filter((s) => s.kind !== "cli" && isHubSource(s));
  const hooks = all.filter((s) => s.kind !== "cli" && !isHubSource(s));
  const clis = all.filter((s) => s.kind === "cli");
  const row = (Row: (p: RowProps) => ReactNode) => (s: Source) => (
    <Row key={s.id} source={s} snapshot={snapshot} evo={evo} onChanged={sources.reload} onCreated={made} />
  );

  return (
    <>
      <Head
        title="Sources"
        aside={
          <button type="button" className="set-btn set-btn-ink set-btn-big" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
            New webhook
          </button>
        }
      />
      {created && <Secrets created={created} relayUrl={relayUrl} onDone={() => setCreated(undefined)} />}
      <Problem text={sources.error ?? error} />
      {!sources.value && !sources.error && <div className="spinner" role="status" aria-label="Loading" />}
      <Group title="HUBS">
        <ul className="set-list">
          {hubGroups(hubs).map(([host, group]) => (
            <HubCard key={host} host={host} sources={group} snapshot={snapshot} evo={evo} onChanged={sources.reload} onCreated={made} />
          ))}
        </ul>
        {sources.value && hubs.length === 0 && (
          <div className="set-card set-row set-dashed">
            <span className="set-main set-sub">No hub linked yet. A hub posts through its link ({HUB_WEBHOOK_PATH}...), so it needs no webhook.</span>
            <button type="button" className="set-btn" onClick={() => setPage("setup")}>
              Link a hub
            </button>
          </div>
        )}
      </Group>
      <Group title="WEBHOOKS">
        {adding && <NameForm label="Add webhook" placeholder="Webhook name, e.g. GitHub" submit={create("source")} onCancel={() => setAdding(false)} />}
        <ul className="set-list">{hooks.map(row(HookRow))}</ul>
        {sources.value && hooks.length === 0 && !adding && <p className="set-sub">No webhooks yet. Sources post notes to {webhookUrl(relayUrl)} with their own token.</p>}
      </Group>
      <Group title="AGENTS ON YOUR MACHINES">
        <ul className="set-list">{clis.map(row(AgentRow))}</ul>
        <NameForm label="New token" placeholder="Token name, e.g. laptop" submit={create("cli")} />
      </Group>
    </>
  );
}

const KIND_SWATCH: Record<NoteKind | "urgent", string> = {
  urgent: "var(--urgent)",
  decide: "var(--note-decide)",
  do: "var(--note-do)",
  step: "var(--note-step)",
  visual: "var(--note-visual)",
  fyi: "var(--note-fyi)",
};

function KindRow({ id, label, pinned, fixed, onChange }: { id: string; label: string; pinned: boolean; fixed?: boolean; onChange?(pinned: boolean): void }) {
  return (
    <tr>
      <th scope="row">
        <span className="set-kind">
          <span className="set-swatch" aria-hidden="true" style={{ background: KIND_SWATCH[id as NoteKind | "urgent"] }} />
          {label}
        </span>
      </th>
      <td>
        <input type="radio" name={`pin-${id}`} aria-label={`${label}: pinned on screen`} checked={pinned} disabled={fixed} onChange={() => onChange?.(true)} />
      </td>
      <td>
        <input type="radio" name={`pin-${id}`} aria-label={`${label}: tray only`} checked={!pinned} disabled={fixed} onChange={() => onChange?.(false)} />
      </td>
    </tr>
  );
}

function OnScreenPage({ snapshot, evo }: { snapshot: Snapshot; evo: Evo }) {
  const { onScreen, maxPinned, presenting, launchAtLogin } = snapshot.settings;
  const setMax = (n: number) => evo.run(() => api.saveSettings({ maxPinned: Math.min(MAX_PINNED, Math.max(1, n)) }));
  return (
    <>
      <Head title="On screen" />
      <table className="set-table">
        <thead>
          <tr>
            <th scope="col">Kind</th>
            <th scope="col">Pinned on screen</th>
            <th scope="col">Tray only</th>
          </tr>
        </thead>
        <tbody>
          <KindRow id="urgent" label="Urgent" pinned fixed />
          {KINDS.map(({ kind, label }) => (
            <KindRow key={kind} id={kind} label={label} pinned={onScreen[kind]} onChange={(v) => evo.run(() => api.saveSettings({ onScreen: { ...onScreen, [kind]: v } }))} />
          ))}
        </tbody>
      </table>
      <div className="set-pair">
        <div className="set-card set-box">
          <span className="set-strong">At most on screen</span>
          <div className="set-stepper">
            <button type="button" className="set-step-btn" aria-label="Fewer" disabled={maxPinned <= 1} onClick={() => setMax(maxPinned - 1)}>
              -
            </button>
            <output className="set-count" aria-label="Notes pinned at once">
              {maxPinned}
            </output>
            <button type="button" className="set-step-btn" aria-label="More" disabled={maxPinned >= MAX_PINNED} onClick={() => setMax(maxPinned + 1)}>
              +
            </button>
          </div>
          <span className="set-sub">The rest wait in the tray behind +N.</span>
        </div>
        <div className="set-card set-box">
          <span className="set-strong">While you present</span>
          <div className="set-pills" role="radiogroup" aria-label="Presenting">
            <button type="button" role="radio" aria-checked={!presenting} className={presenting ? "pill" : "pill pill-ink"} onClick={() => evo.run(() => api.setPresenting(false))}>
              Show all notes
            </button>
            <button type="button" role="radio" aria-checked={presenting} className={presenting ? "pill pill-ink" : "pill"} onClick={() => evo.run(() => api.setPresenting(true))}>
              Urgent only, as a thin bar
            </button>
          </div>
        </div>
      </div>
      <div className="set-checks">
        <Check label="Start at login" checked={launchAtLogin} onChange={(v) => evo.run(() => api.saveSettings({ launchAtLogin: v }))} />
      </div>
    </>
  );
}

function quietSpans(q: QuietHours, day: number): [number, number][] {
  const start = parseClock(q.start);
  const end = parseClock(q.end);
  if (!q.enabled || start === undefined || end === undefined || start === end) return [];
  if (start < end) return q.days.includes(day) ? [[start, end]] : [];
  const spans: [number, number][] = [];
  if (q.days.includes((day + 6) % 7)) spans.push([0, end]);
  if (q.days.includes(day)) spans.push([start, DAY_MINUTES]);
  return spans;
}

function quietState(snapshot: Snapshot): string {
  const { quiet, settings } = snapshot;
  const q = settings.quietHours;
  if (!quiet.active) return q.enabled ? `Now: awake until ${q.start}` : "Now: awake";
  if (quiet.schedule) return `Now: quiet until ${q.end}`;
  return "Now: quiet, focus mode";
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
      <Head
        title="Quiet hours"
        aside={
          <span className={`set-now${snapshot.quiet.active ? " set-now-quiet" : ""}`} role="status">
            <Pip mood={snapshot.quiet.active ? "quiet" : "allClear"} notes={[]} size={24} />
            {quietState(snapshot)}
          </span>
        }
      />
      <div className={`set-card set-week${q.enabled ? "" : " set-week-off"}`}>
        <div className="set-hours" aria-hidden="true">
          <span>0:00</span>
          <span>6:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
        <div role="group" aria-label="Days">
          {WEEK.map((day) => (
            <div key={day} className="set-day">
              <button type="button" className="set-day-name" aria-pressed={q.days.includes(day)} disabled={!q.enabled} onClick={() => save({ days: toggleDay(q.days, day) })}>
                {DAY_LABELS[day]}
              </button>
              <span className="set-bar" aria-hidden="true">
                {quietSpans(q, day).map(([a, b]) => (
                  <span key={a} className="set-bar-quiet" style={{ left: `${(a / DAY_MINUTES) * 100}%`, width: `${((b - a) / DAY_MINUTES) * 100}%` }} />
                ))}
              </span>
            </div>
          ))}
        </div>
        <div className="set-week-controls">
          <Check label="Quiet on a schedule" checked={q.enabled} onChange={(v) => save({ enabled: v })} />
          <label className="set-clock">
            <span>From</span>
            <input type="time" value={start} disabled={!q.enabled} onChange={(e) => setStart(e.target.value)} onBlur={() => saveClock("start", start)} />
          </label>
          <label className="set-clock">
            <span>to</span>
            <input type="time" value={end} disabled={!q.enabled} onChange={(e) => setEnd(e.target.value)} onBlur={() => saveClock("end", end)} />
          </label>
        </div>
        <span className="set-sub set-week-note">Tap a day to add or drop it. A window past midnight belongs to the day it starts.</span>
      </div>
      <div className="set-checks set-checks-grid">
        <Check label="Urgent still wakes Pip" checked={q.allowUrgent} onChange={(v) => save({ allowUrgent: v })} />
        <Check label="Follow the system's focus mode" hint="Do Not Disturb on macOS, notification banners off on Linux." checked={q.followFocus} onChange={(v) => save({ followFocus: v })} />
      </div>
      <label className="set-field set-names">
        <span className="set-label">Names that mention you in chats, comma separated</span>
        <input className="set-input" spellCheck={false} value={names} onChange={(e) => setNames(e.target.value)} onBlur={saveNames} />
      </label>
    </>
  );
}

function left(expiresAt: string, now: number): string {
  const s = Math.max(0, Math.round((Date.parse(expiresAt) - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function AddPhone({ relayUrl }: { relayUrl: string }) {
  const [code, setCode] = useState<PairingCode>();
  const [qr, setQr] = useState<string>();
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(Date.now);
  const uri = code ? pairingUri({ relay: relayUrl, code: code.code }) : undefined;

  useEffect(() => {
    if (!uri) return;
    let live = true;
    QRCode.toDataURL(uri, { width: QR_SIZE * 2, margin: 0, errorCorrectionLevel: "M", color: { dark: "#1F2430", light: "#FFFFFF" } }).then(
      (url) => live && setQr(url),
      (e: unknown) => live && setError(errorText(e)),
    );
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [uri]);

  const make = () => {
    setError(undefined);
    setQr(undefined);
    api.createPairingCode().then(setCode, (e) => setError(errorText(e)));
  };

  return (
    <section className="set-card set-card-lift set-phone" aria-label="Add a phone">
      <h2 className="set-phone-title">Add a phone</h2>
      {uri && code ? (
        <>
          <div className="set-qr">{qr ? <img src={qr} width={QR_SIZE} height={QR_SIZE} alt="Pairing QR code" /> : <div className="spinner" />}</div>
          <div className="set-code">{code.code}</div>
          <div className="set-sub">Expires in {left(code.expires_at, now)}, works once</div>
          <div className="set-pills">
            <CopyButton value={uri} label="Copy link" />
            <button type="button" className="set-btn" onClick={make}>
              New code
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="set-sub">Scan a code with the Evo Pet app on your phone, or type it in.</p>
          <button type="button" className="set-btn set-btn-ink set-btn-big" onClick={make}>
            Show a code
          </button>
        </>
      )}
      <Problem text={error} />
    </section>
  );
}

function deviceIcon(platform: string): string {
  if (platform === "ios" || platform === "android") return ICON.phone;
  if (platform === "macos") return ICON.laptop;
  return ICON.desk;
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
    <div className="set-devices">
      <div className="set-devices-list">
        <Head
          title="Devices"
          aside={
            <button type="button" className="set-btn" onClick={devices.reload}>
              Refresh
            </button>
          }
        />
        <Problem text={devices.error} />
        <ul className="set-list">
          {(devices.value ?? []).map((d) => (
            <li key={d.id} className="set-card set-row">
              <span className="set-device-icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={deviceIcon(d.platform)} />
                </svg>
              </span>
              <span className="set-main">
                <span className="set-name">{d.name}</span>
                <span className="set-chips">
                  <span className="set-tag">{PLATFORM[d.platform] ?? d.platform}</span>
                  {d.push && <span className="set-tag set-tag-on">Push on</span>}
                  {d.last_seen_at && <span className="set-tag">Seen {since(d.last_seen_at, evo.now)}</span>}
                </span>
              </span>
              <button type="button" className="set-btn" onClick={() => remove(d)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      </div>
      <AddPhone relayUrl={snapshot.settings.relayUrl ?? ""} />
    </div>
  );
}

function Rail({ paired, page, setPage }: { paired: boolean; page: Page; setPage: SetPage }) {
  if (!paired) {
    return (
      <nav className="set-rail set-rail-wizard" aria-label="First run">
        <div className="set-rail-pip">
          <Pip mood="cheer" notes={[]} size={110} />
        </div>
        <ol className="set-steps">
          {FIRST_RUN.map((s, i) => (
            <li key={s.page}>
              <button type="button" className="set-rail-item" aria-current={s.page === page ? "step" : undefined} onClick={() => setPage(s.page)}>
                <span className="set-step-n">{i + 1}</span>
                {s.label}
              </button>
            </li>
          ))}
        </ol>
      </nav>
    );
  }
  return (
    <nav className="set-rail" aria-label="Settings">
      {RAIL.map((p) => (
        <button key={p} type="button" className={`set-rail-item${p === "setup" ? " set-rail-last" : ""}`} aria-current={p === page ? "page" : undefined} onClick={() => setPage(p)}>
          {PAGE_LABEL[p]}
        </button>
      ))}
    </nav>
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

  if (!snapshot) return <div className="set" />;
  const needsPairing = !snapshot.paired && page !== "setup" && page !== "on-screen" && page !== "quiet-hours";

  return (
    <div className="set">
      <Rail paired={snapshot.paired} page={page} setPage={setPage} />
      <main className="set-body">
        {needsPairing ? (
          <>
            <Head title={page === "devices" ? "Add your phone" : "Webhooks and agents"} />
            <div className="set-card set-row set-dashed">
              <span className="set-main set-sub">Pair this device with your relay first.</span>
              <button type="button" className="set-btn set-btn-ink" onClick={() => setPage("setup")}>
                Pair this device
              </button>
            </div>
          </>
        ) : (
          <>
            {page === "setup" && (snapshot.paired ? <SetupPage snapshot={snapshot} evo={evo} /> : <FirstRunPage relayUrl={snapshot.settings.relayUrl} />)}
            {page === "sources" && <SourcesPage snapshot={snapshot} evo={evo} setPage={setPage} />}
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
