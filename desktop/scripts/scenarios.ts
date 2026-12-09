import type { LampNote, PipMood } from "@evo-pet/pip";
import type { ChatSummary, NoteBody, NoteView, Settings, Snapshot, StoredMessage } from "../src/model/types.ts";

export type Action = {
  at: number;
  click?: string;
  text?: string;
  key?: string;
  emit?: [string, unknown];
  type?: [string, string];
};

export type Scenario = {
  file: string;
  artboard: string;
  label: string;
  width: number;
  height: number;
  snapshot: Snapshot;
  hash?: string;
  responses?: Record<string, unknown>;
  actions?: Action[];
  budget?: number;
  css?: string;
  sheet?: { mood: PipMood; when: string; notes?: LampNote[] }[];
  bullets?: string[];
  expanded?: string;
};

const DESK = 1440;
const DESK_H = 900;
const PANEL = { width: 380, height: 560 };
const TRAY = { width: 440, height: 780 };
const CHAT = { width: 1200, height: 800 };
const SETUP = { width: 960, height: 640 };
const SETTINGS = { width: 1200, height: 760 };
const BACKDROP = "html[data-window],html[data-window] body{background:#cfd8e3!important}";

const SLIDES =
  "html[data-window],html[data-window] body{background:#2a2f3a!important}" +
  "html[data-window] body::before{content:'';position:fixed;left:120px;right:120px;top:300px;height:300px;" +
  "background:linear-gradient(#4a5164,#4a5164) 0 0/50% 44px no-repeat,linear-gradient(#3a4050,#3a4050) 0 80px/80% 24px no-repeat," +
  "linear-gradient(#3a4050,#3a4050) 0 128px/66% 24px no-repeat}";

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const SOURCES = {
  hub: { id: "src-hub", name: "Agent hub" },
  ci: { id: "src-ci", name: "CI" },
  cli: { id: "src-cli", name: "Laptop agent" },
  agents: { id: "src-agents", name: "evo-agents" },
  build: { id: "src-build", name: "build-01" },
  grafana: { id: "src-grafana", name: "grafana webhook" },
  actions: { id: "src-actions", name: "github-actions" },
  acme: { id: "src-acme", name: "acme-app" },
};

function view(note: NoteBody, extra: Partial<NoteView> & { ago?: number; source?: { id: string; name: string } } = {}): NoteView {
  const { ago = 5, ...rest } = extra;
  return {
    note,
    state: "open",
    seq: 1,
    source: SOURCES.hub,
    created_at: iso(ago),
    updated_at: iso(ago),
    ...rest,
  };
}

const CHART = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160"><rect width="320" height="160" fill="#fff"/><g fill="#6b8afd">
<rect x="20" y="90" width="28" height="50" rx="4"/><rect x="64" y="70" width="28" height="70" rx="4"/><rect x="108" y="60" width="28" height="80" rx="4"/>
<rect x="152" y="40" width="28" height="100" rx="4"/><rect x="196" y="50" width="28" height="90" rx="4"/><rect x="240" y="24" width="28" height="116" rx="4"/></g>
<line x1="12" y1="140" x2="308" y2="140" stroke="#9aa3b2"/></svg>`;

const decide = view(
  {
    kind: "decide",
    key: "release/0.4",
    title: "Ship 0.4 to the beta channel today?",
    body: "All checks passed. Two minor issues are open.",
    options: [
      { id: "ship", label: "Ship now" },
      { id: "wait", label: "Wait for fixes" },
      { id: "skip", label: "Skip this release" },
    ],
    recommended: "ship",
    reply: { url: "https://hooks.example.com/answer" },
    link: "https://ci.example.com/runs/412",
  },
  { ago: 3 },
);

const urgent = view(
  {
    kind: "decide",
    key: "db/migration",
    title: "Migration paused: drop the old index?",
    body: "Disk is at 91%. The run waits for you.",
    urgent: true,
    options: [
      { id: "drop", label: "Drop index" },
      { id: "hold", label: "Hold" },
    ],
    recommended: "hold",
    reply: { url: "https://hooks.example.com/answer" },
  },
  { ago: 1 },
);

const todo = view(
  {
    kind: "do",
    key: "keys/rotate",
    title: "Rotate the staging API key",
    body: "It expires on Friday.",
    due: new Date(Date.now() + 26 * 3_600_000).toISOString(),
    link: "https://docs.example.com/rotate",
  },
  { ago: 40, source: SOURCES.cli },
);

const step = view(
  {
    kind: "step",
    key: "plan/onboarding",
    title: "Onboarding flow, plan run",
    link: "https://ci.example.com/runs/415",
    steps: [
      { id: "1", label: "Write the schema", status: "done" },
      { id: "2", label: "API routes", status: "done" },
      { id: "3", label: "Screens", status: "running" },
      { id: "4", label: "Tests", status: "pending" },
      { id: "5", label: "Release", status: "pending" },
    ],
  },
  { ago: 12, source: SOURCES.ci, step_details: { "3": "2 of 5 screens" } },
);

const failedStep = view(
  {
    kind: "step",
    key: "plan/billing",
    title: "Billing export, plan run",
    urgent: true,
    link: "https://ci.example.com/runs/416",
    steps: [
      { id: "1", label: "Export job", status: "done" },
      { id: "2", label: "Upload", status: "failed" },
      { id: "3", label: "Notify", status: "pending" },
    ],
  },
  { ago: 2, source: SOURCES.ci, step_details: { "2": "403 from storage" } },
);

const visual = view(
  { kind: "visual", key: "chart/weekly", title: "Weekly signups", body: CHART, size: "medium" },
  { ago: 25 },
);

const fyi = view(
  { kind: "fyi", key: "news/backup", title: "Nightly backup finished", body: "42 GB in 18 minutes." },
  { ago: 90, source: SOURCES.ci },
);

const LATENCY = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 180"><rect width="400" height="180" fill="#f7f9fc"/>
<path d="M10 40 L45 34 L80 46 L115 28 L150 38 L185 32 L220 60 L255 92 L290 104 L325 98 L360 110 L390 104 L390 170 L10 170 Z" fill="#cfe3ff"/>
<path d="M10 40 L45 34 L80 46 L115 28 L150 38 L185 32 L220 60 L255 92 L290 104 L325 98 L360 110 L390 104" fill="none" stroke="#1f2430" stroke-width="3"/></svg>`;

const WORKERS = ["build-01", "build-02", "build-03", "m1-pc-an"];

const RUNS = `<canvas id="c" width="400" height="140"></canvas><script>
const g = document.getElementById("c").getContext("2d");
${JSON.stringify(WORKERS)}.forEach((w, r) => {
  g.font = "bold 12px sans-serif"; g.fillStyle = "#1f2430"; g.fillText(w, 4, 24 + r * 30);
  for (let i = 0; i < 12; i++) { g.fillStyle = ["#fff", "#cfe3ff", "#8db7ff", "#1f2430"][(i * 7 + r * 3) % 4]; g.fillRect(100 + i * 24, 10 + r * 30, 18, 22); }
});
</script>`;

const HEAT = ["#ffffff", "#dfeaff", "#8db7ff", "#1f2430"];
const HEATMAP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 128"><rect width="400" height="128" fill="#fff"/>
${WORKERS.map(
  (w, r) =>
    `<text x="10" y="${24 + r * 28}" font-family="sans-serif" font-weight="700" font-size="12" fill="#1f2430">${w}</text>` +
    Array.from({ length: 12 }, (_, i) => `<rect x="${130 + i * 22}" y="${9 + r * 28}" width="16" height="20" rx="3" fill="${HEAT[(i * 7 + r * 3 + (i * r) % 3) % 4]}" stroke="#9aa3b2"/>`).join(""),
).join("\n")}</svg>`;

const deploy = view(
  {
    kind: "decide",
    key: "hub/deploy-13021",
    title: "Deploy hub now or after run #13018?",
    body: "Migration 0306 is reversible. Run #13018 ends in about 20 min.",
    options: [
      { id: "now", label: "Deploy now" },
      { id: "wait", label: "Wait for #13018" },
    ],
    recommended: "now",
    reply: { url: "https://hooks.example.com/answer" },
  },
  { ago: 4, source: SOURCES.agents },
);

const codex = view(
  { kind: "do", key: "build-01/codex-login", title: "Sign in to Codex on build-01", body: "2 runs wait for the login." },
  { ago: 60, source: SOURCES.build },
);

const disk = view(
  { kind: "fyi", key: "build-01/disk", title: "Disk 91% on build-01", urgent: true },
  { ago: 2, source: SOURCES.grafana },
);

const icons = view(
  {
    kind: "decide",
    key: "acme/icons",
    title: "Pick the icon set for acme-app",
    options: [
      { id: "line", label: "Line icons" },
      { id: "solid", label: "Solid icons" },
    ],
    reply: { url: "https://hooks.example.com/answer" },
  },
  { ago: 40, source: SOURCES.acme },
);

const rollout = view(
  {
    kind: "step",
    key: "hub/rollout",
    title: "Deploy hub without downtime",
    link: "https://ci.example.com/runs/13021",
    steps: [
      { id: "1", label: "Build image", status: "done" },
      { id: "2", label: "Run migration 0306", status: "done" },
      { id: "3", label: "Start new api", status: "running" },
      { id: "4", label: "Switch the route", status: "pending" },
      { id: "5", label: "Drain old api", status: "pending" },
      { id: "6", label: "Probe for 5 min", status: "pending" },
    ],
  },
  { ago: 4, source: SOURCES.actions, step_details: { "1": "2m", "2": "40s", "3": "1m" } },
);

const latency = view(
  { kind: "visual", key: "grafana/kg-search-p95", title: "kg_search p95, last 24h", body: LATENCY, size: "small" },
  { ago: 1, source: SOURCES.grafana },
);

const runs = view(
  { kind: "visual", key: "hub/runs-by-worker", title: "Runs by worker, last hour", body: HEATMAP, content: RUNS, size: "small" },
  { ago: 0, source: { id: "src-hub", name: "hub" } },
);

const release = view(
  { kind: "fyi", key: "release/v0.82.0", title: "Release v0.82.0 out", body: "Notes and report are on the hub." },
  { ago: 300, source: SOURCES.agents },
);

const REPORT = `<!doctype html><html><body style="margin:0;padding:28px;font-family:sans-serif;background:#fff">
<div style="width:280px;height:24px;border-radius:6px;background:#1f2430"></div>
<div style="margin-top:18px;width:460px;height:10px;border-radius:5px;background:#e3e7ee"></div>
<div style="margin-top:14px;width:390px;height:10px;border-radius:5px;background:#e3e7ee"></div>
<div style="margin-top:20px;display:flex;align-items:flex-end;gap:14px;height:200px;padding:12px;border-radius:8px;background:#f3f5f9">
${[74, 118, 95, 160, 128].map((h, i) => `<div style="flex:1;height:${h}px;border:2px solid #1f2430;border-radius:3px;background:${i === 3 ? "#ffe27a" : "#cfe3ff"}"></div>`).join("")}
</div>
<div style="margin-top:20px;width:430px;height:10px;border-radius:5px;background:#e3e7ee"></div>
</body></html>`;

const report = view(
  { kind: "visual", key: "release/v0.82.0-report", title: "Release v0.82.0 report", content: REPORT, size: "large" },
  { ago: 3, source: SOURCES.agents },
);

const MAIN = [disk, deploy, codex, rollout, icons, latency, release];

const settings: Settings = {
  relayUrl: "https://pet.example.com",
  onScreen: { decide: true, do: true, step: true, fyi: false, visual: false },
  maxPinned: 3,
  mutedSources: [],
  presenting: false,
  launchAtLogin: true,
  quietHours: { enabled: true, start: "22:00", end: "07:00", days: [1, 2, 3, 4, 5], allowUrgent: true, followFocus: true },
  myNames: ["alex"],
};

const msg = (seq: number, chat: string, from: "owner" | "source", text: string, minutesAgo: number, name?: string): StoredMessage => ({
  seq,
  source_id: SOURCES.hub.id,
  message: { id: `m${seq}`, chat, from, name, text, sent_at: iso(minutesAgo) },
});

const ICONS = "chat-icons";

const THREAD: StoredMessage[] = [
  msg(1, ICONS, "owner", "@ea-researcher compare icon sets that fit a 2px outline style. @evo-agents wire the one I pick into acme-app.", 52),
  msg(
    2,
    ICONS,
    "source",
    "Lucide fits the 2px outline best. Phosphor has more weights. Tabler is close to Lucide with fewer icons.\nhttps://files.example.com/acme/icon-sets.md",
    46,
    "ea-researcher",
  ),
  msg(3, ICONS, "owner", "@evo-agents go with Lucide.", 44),
  msg(4, ICONS, "source", "Lucide is in, 14 files on branch icon-set-lucide.\nOpen a PR on acme-app?\n[[Open PR]] [[Not yet]]", 40, "evo-agents"),
];

const chats: ChatSummary[] = [
  { id: ICONS, source: { id: SOURCES.acme.id, name: "Icon set for acme-app" }, last: THREAD[3]!.message },
  {
    id: "chat-agents",
    source: { id: SOURCES.agents.id, name: "@evo-agents" },
    last: { id: "e1", chat: "chat-agents", from: "source", name: "evo-agents", text: "PR #1003 is open", sent_at: iso(70) },
  },
  {
    id: "chat-ops",
    source: { id: SOURCES.hub.id, name: "Ops: evo-agents" },
    last: { id: "o1", chat: "chat-ops", from: "source", name: "linh", text: "rerun #13044", sent_at: iso(95) },
  },
  {
    id: "chat-researcher",
    source: { id: SOURCES.hub.id, name: "@ea-researcher" },
    last: { id: "r1", chat: "chat-researcher", from: "owner", text: "Weekly notes are up", sent_at: iso(180) },
  },
];

function snap(notes: NoteView[], extra: Partial<Snapshot> = {}, patch: Partial<Settings> = {}): Snapshot {
  return {
    connection: "online",
    notes,
    chats,
    outbox: [],
    rejections: [],
    answeredHere: [],
    settings: { ...settings, ...patch },
    display: "overlay",
    paired: true,
    quiet: { active: false, schedule: false, focus: null },
    ...extra,
  };
}

const finished: NoteView[] = [
  view(
    { ...decide.note, key: "release/0.3", title: "Ship 0.3 to the beta channel?" },
    { state: "answered", ago: 60 * 26, answer: { key: "release/0.3", option: "ship", answered_at: iso(60 * 26) }, reply_status: "delivered" },
  ),
  view({ ...todo.note, key: "dns/renew", title: "Renew the domain" }, { state: "done", ago: 60 * 5, source: SOURCES.cli }),
  view(
    { kind: "decide", key: "deploy/41", title: "Deploy 41 now or after the backup?", options: [{ id: "now", label: "Now" }, { id: "later", label: "After backup" }] },
    { state: "closed", ago: 60 * 3, closed: { reason: "answered_elsewhere", text: "Answered on the web by Sam" } },
  ),
  view({ ...fyi.note }, { state: "done", ago: 90, source: SOURCES.ci }),
];

const hubSource = (id: string, name: string, path: string) => ({
  id,
  kind: "hub",
  name,
  inbound_url: `https://hub.example.com/v1/hooks/evo-pet/webhook/${path}`,
  created_at: iso(60 * 24 * 9),
});

const sources = [
  hubSource(SOURCES.agents.id, "evo-agents", "9f2c"),
  hubSource(SOURCES.acme.id, "acme-app", "41ad"),
  hubSource("src-demo", "demo-game", "7be0"),
  hubSource("src-lms", "lms-demo", "c3d9"),
  { id: SOURCES.actions.id, kind: "webhook", name: "GitHub", inbound_url: null, created_at: iso(60 * 24 * 6) },
  { id: SOURCES.grafana.id, kind: "webhook", name: "Grafana", inbound_url: null, created_at: iso(60 * 24 * 4) },
  { id: SOURCES.cli.id, kind: "cli", name: "evo-pet push and MCP", inbound_url: null, created_at: iso(60 * 24 * 2) },
];

const devices = [
  { id: "dev-1", name: "Work laptop", platform: "macos", push: false, created_at: iso(60 * 24 * 9), last_seen_at: iso(0) },
  { id: "dev-2", name: "Pixel 9", platform: "android", push: true, created_at: iso(60 * 24 * 8), last_seen_at: iso(14) },
  { id: "dev-3", name: "iPhone", platform: "ios", push: true, created_at: iso(60 * 24 * 3), last_seen_at: iso(60 * 5) },
];

const overlay = (file: string, artboard: string, snapshot: Snapshot, extra: Partial<Scenario> = {}): Scenario => ({
  file,
  artboard,
  label: "overlay",
  width: DESK,
  height: DESK_H,
  css: BACKDROP,
  snapshot,
  ...extra,
});

const SNAP = "evo://snapshot";

const PIP_SHEET: NonNullable<Scenario["sheet"]> = [
  { mood: "allClear", when: "nothing open" },
  { mood: "hasWork", when: "notes open", notes: [{ kind: "decide" }] },
  { mood: "urgent", when: "urgent or overdue", notes: [{ kind: "do", urgent: true }] },
  { mood: "sending", when: "your answer is on its way" },
  { mood: "quiet", when: "urgent still wakes it" },
  { mood: "cheer", when: "the last note is done" },
];

const PIP_FACTS = [
  "The light on the leaf takes the colour of the most urgent note.",
  "The belly pocket holds the top note; tap Pip to pull it out.",
  "Always: breathes, blinks every 4 s, the leaf sways.",
  "Urgent shakes for 3 s, then settles into Has work with an orange light.",
  "Reduce motion: Pip holds still, moods change only the face and the light.",
];

export function scenarios(): Scenario[] {
  const lifeNotes = [urgent, decide, todo, step];
  const lifeNext = snap(
    [
      urgent,
      decide,
      { ...todo, state: "done" as const, seq: 2, updated_at: iso(0) },
      { ...step, state: "closed" as const, seq: 2, closed: { reason: "cancelled", text: "The run was cancelled on the hub" } },
    ],
    {},
    { maxPinned: 4 },
  );
  return [
    {
      file: "desktop-pip-moods.png",
      artboard: "Pip: six moods (PipSheet)",
      label: "sheet",
      width: DESK,
      height: DESK_H,
      snapshot: snap([]),
      sheet: PIP_SHEET,
      bullets: PIP_FACTS,
    },
    overlay(
      "desktop-on-screen.png",
      "Desktop: notes pinned on screen with Pip and +N (Main)",
      snap([disk, deploy, codex, rollout, latency, release], {}, { onScreen: { decide: true, do: true, step: true, fyi: false, visual: true } }),
    ),
    overlay(
      "desktop-step-visual.png",
      "Desktop: steps and visual notes beside Pip (StepVisual)",
      snap([rollout, latency, runs], {}, { onScreen: { decide: true, do: true, step: true, fyi: false, visual: true } }),
      { expanded: "desktop-visual.png" },
    ),
    overlay("desktop-lifecycle.png", "Desktop: note lifecycle (Undo 5 s, Answered elsewhere, Closed by the hub)", snap(lifeNotes, {}, { maxPinned: 4 }), {
      actions: [
        { at: 300, click: "article[data-key='release/0.4'] button", text: "Ship now" },
        { at: 400, emit: [SNAP, lifeNext] },
      ],
      budget: 1400,
    }),
    overlay("desktop-sent.png", "Desktop: Sent, flying into Pip", snap([decide]), {
      actions: [
        { at: 300, click: "article[data-key='release/0.4'] button", text: "Ship now" },
        {
          at: 5500,
          emit: [
            SNAP,
            snap([{ ...decide, state: "answered", seq: 2, answer: { key: decide.note.key, option: "ship", answered_at: iso(0) } }], {
              answeredHere: [decide.note.key],
            }),
          ],
        },
      ],
      budget: 5650,
    }),
    overlay(
      "desktop-offline.png",
      "Desktop: offline, answers queued",
      snap([decide, todo], {
        connection: "offline",
        outbox: [{ id: 7, key: "release/0.4", queuedAt: iso(1), action: "answer", answer: { key: "release/0.4", option: "wait", answered_at: iso(1) } }],
      }),
    ),
    overlay("desktop-shortcuts.png", "Desktop: keyboard shortcuts, the key legend (Focus)", snap([decide, todo, step]), {
      actions: [{ at: 300, emit: ["evo://focus", null] }],
    }),
    overlay("desktop-presenting.png", "Desktop: presenting, urgent only as a thin bar (Focus)", snap([disk, decide, todo], {}, { presenting: true }), {
      css: SLIDES,
    }),
    {
      file: "desktop-tray-notes.png",
      artboard: "Desktop: tray, Notes (Tray)",
      label: "panel",
      ...TRAY,
      snapshot: snap(MAIN, {}, { maxPinned: 4, onScreen: { decide: true, do: true, step: true, fyi: false, visual: false }, pinned: [] }),
    },
    {
      file: "desktop-tray-done.png",
      artboard: "Desktop: tray, Done",
      label: "panel",
      ...TRAY,
      snapshot: snap([decide]),
      responses: { finished_notes: finished },
      actions: [{ at: 200, click: "#tab-done" }],
    },
    {
      file: "desktop-chats.png",
      artboard: "Desktop: tray, Chats",
      label: "panel",
      ...TRAY,
      snapshot: snap([decide]),
      actions: [{ at: 200, click: "#tab-chats" }],
    },
    {
      file: "desktop-chat-thread.png",
      artboard: "Desktop: chat window, list and thread (GroupChat)",
      label: "chat",
      ...CHAT,
      hash: ICONS,
      snapshot: snap([decide]),
      responses: { chat_messages: { __by: "chat", values: { [ICONS]: THREAD } } },
    },
    {
      file: "desktop-visual.png",
      artboard: "Desktop: visual expanded, Pin and Open in browser (StepVisual)",
      label: "visualbar-chart",
      width: 600,
      height: 640,
      snapshot: snap([report]),
      responses: { visual_frame: { key: "release/v0.82.0-report", title: "Release v0.82.0 report", link: "https://hub.example.com/r/0.82.0", pinned: false, format: "HTML" } },
    },
    {
      file: "desktop-pairing.png",
      artboard: "Desktop: first run, pair this device",
      label: "panel",
      ...PANEL,
      snapshot: snap([], { paired: false, connection: "unpaired" }, { relayUrl: null }),
    },
    {
      file: "desktop-setup.png",
      artboard: "Desktop: first run in Settings, pair this device",
      label: "settings",
      ...SETUP,
      hash: "setup",
      snapshot: snap([], { paired: false, connection: "unpaired" }, { relayUrl: null }),
    },
    {
      file: "desktop-settings-setup.png",
      artboard: "Desktop: Settings, Setup",
      label: "settings",
      ...SETTINGS,
      hash: "setup",
      snapshot: snap([]),
    },
    {
      file: "desktop-settings-sources.png",
      artboard: "Desktop: Settings, Sources (Settings)",
      label: "settings",
      ...SETTINGS,
      hash: "sources",
      snapshot: snap([], {}, { mutedSources: ["src-demo"] }),
      responses: { list_sources: sources },
    },
    {
      file: "desktop-settings-on-screen.png",
      artboard: "Desktop: Settings, On screen",
      label: "settings",
      ...SETTINGS,
      hash: "on-screen",
      snapshot: snap([]),
    },
    {
      file: "desktop-settings-quiet-hours.png",
      artboard: "Desktop: Settings, Quiet hours",
      label: "settings",
      ...SETTINGS,
      hash: "quiet-hours",
      snapshot: snap([]),
    },
    {
      file: "desktop-settings-devices.png",
      artboard: "Desktop: Settings, Devices (pair a phone by QR)",
      label: "settings",
      ...SETTINGS,
      hash: "devices",
      snapshot: snap([]),
      responses: { list_devices: devices, create_pairing_code: { code: "K7Q2M9XD", expires_at: new Date(Date.now() + 600_000).toISOString() } },
      actions: [{ at: 300, click: "button", text: "Show a code" }],
    },
  ];
}
