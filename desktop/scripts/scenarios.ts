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
  sheet?: { file: string; label: string }[];
  part?: boolean;
};

const DESK = 1440;
const DESK_H = 900;
const PANEL = { width: 380, height: 560 };
const SETUP = { width: 960, height: 640 };
const SETTINGS = { width: 1200, height: 760 };
const BACKDROP = "html[data-window],html[data-window] body{background:#cfd8e3!important}";

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const SOURCES = {
  hub: { id: "src-hub", name: "Agent hub" },
  ci: { id: "src-ci", name: "CI" },
  cli: { id: "src-cli", name: "Laptop agent" },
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

const THREAD: StoredMessage[] = [
  msg(1, "chat-release", "source", "Release notes for 0.4 are ready: https://files.example.com/notes/release-0.4.pdf", 34, "Linh"),
  msg(2, "chat-release", "owner", "Thanks, reading now.", 30),
  msg(3, "chat-release", "source", "@alex the beta group asked for a Friday window. Which one works?\n[[Friday 10:00]] [[Friday 16:00]] [[Next week]]", 4, "Release agent"),
];

const chats: ChatSummary[] = [
  { id: "chat-release", source: { id: SOURCES.hub.id, name: "Release" }, last: THREAD[2]!.message },
  {
    id: "chat-design",
    source: { id: SOURCES.hub.id, name: "Design review" },
    last: { id: "d1", chat: "chat-design", from: "source", name: "Sam", text: "New onboarding screens are up.", sent_at: iso(55) },
  },
  {
    id: "chat-alex",
    source: { id: SOURCES.hub.id, name: "Alex" },
    last: { id: "a1", chat: "chat-alex", from: "owner", text: "Ping me when the run is green.", sent_at: iso(180) },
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

const sources = [
  { id: SOURCES.hub.id, kind: "hub", name: "Agent hub", inbound_url: "https://hub.example.com/v1/hooks/evo-pet/webhook/9f2c", created_at: iso(60 * 24 * 9) },
  { id: SOURCES.ci.id, kind: "webhook", name: "CI", inbound_url: null, created_at: iso(60 * 24 * 6) },
  { id: SOURCES.cli.id, kind: "cli", name: "Laptop agent", inbound_url: null, created_at: iso(60 * 24 * 2) },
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

function moods(): Scenario[] {
  const none = { decide: false, do: false, step: false, fyi: false, visual: false };
  const quietSettings = { onScreen: none };
  const hasWork = view({ ...todo.note, key: "w" });
  const cheerBefore = snap([view({ ...todo.note, key: "c" })], {}, quietSettings);
  const cheerAfter = snap([view({ ...todo.note, key: "c" }, { state: "answered" })], { answeredHere: ["c"] }, quietSettings);
  const m = (file: string, label: string, s: Snapshot, extra: Partial<Scenario> = {}) =>
    overlay(file, label, s, { part: true, css: "html[data-window],html[data-window] body{background:#eef1f5!important}", ...extra });
  return [
    m("pip-all-clear.png", "All clear", snap([], {}, quietSettings)),
    m("pip-has-work.png", "Has work", snap([hasWork], {}, quietSettings)),
    m("pip-urgent.png", "Urgent", snap([view({ ...todo.note, key: "u", urgent: true })], {}, quietSettings), {
      css: "html[data-window],html[data-window] body{background:#eef1f5!important}[data-key]{display:none!important}",
    }),
    m(
      "pip-sending.png",
      "Sending",
      snap([hasWork], { outbox: [{ id: 1, key: "w", queuedAt: iso(0), action: "done" }] }, quietSettings),
    ),
    m("pip-quiet.png", "Quiet hours", snap([hasWork], { quiet: { active: true, schedule: true, focus: null } }, quietSettings)),
    m("pip-cheer.png", "Cheer", cheerBefore, { actions: [{ at: 400, emit: [SNAP, cheerAfter] }], budget: 900 }),
  ];
}

export function scenarios(): Scenario[] {
  const pips = moods();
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
    ...pips,
    {
      file: "desktop-pip-moods.png",
      artboard: "Pip: six moods (All clear, Has work, Urgent, Sending, Quiet hours, Cheer)",
      label: "sheet",
      width: 880,
      height: 200,
      snapshot: snap([]),
      sheet: pips.map((p) => ({ file: p.file, label: p.artboard })),
    },
    overlay("desktop-on-screen.png", "Desktop: notes pinned on screen with Pip and +N", snap([urgent, decide, todo, step, fyi, visual])),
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
    overlay("desktop-shortcuts.png", "Desktop: keyboard shortcuts (Alt Space, 1 to 3, R, C, Z)", snap([decide, todo, step]), {
      actions: [{ at: 300, emit: ["evo://focus", null] }],
    }),
    overlay("desktop-presenting.png", "Desktop: presenting, urgent only as a thin bar", snap([urgent, decide, todo], {}, { presenting: true })),
    {
      file: "desktop-tray-notes.png",
      artboard: "Desktop: tray, Notes",
      label: "panel",
      ...PANEL,
      snapshot: snap([urgent, decide, todo, step, failedStep, visual, fyi], {}, { mutedSources: [] }),
    },
    {
      file: "desktop-tray-done.png",
      artboard: "Desktop: tray, Done",
      label: "panel",
      ...PANEL,
      snapshot: snap([decide]),
      responses: { finished_notes: finished },
      actions: [{ at: 200, click: "#tab-done" }],
    },
    {
      file: "desktop-chats.png",
      artboard: "Desktop: chat list",
      label: "panel",
      ...PANEL,
      snapshot: snap([decide]),
      actions: [{ at: 200, click: "#tab-chats" }],
    },
    {
      file: "desktop-chat-thread.png",
      artboard: "Desktop: chat thread (mention, file, question with buttons)",
      label: "panel",
      ...PANEL,
      snapshot: snap([decide]),
      responses: { chat_messages: { __by: "chat", values: { "chat-release": THREAD } } },
      actions: [
        { at: 200, click: "#tab-chats" },
        { at: 400, click: ".row-chat", text: "Release" },
      ],
    },
    {
      file: "desktop-visual.png",
      artboard: "Desktop: visual expanded (Pin, Open in browser)",
      label: "visualbar-chart",
      width: 960,
      height: 600,
      snapshot: snap([visual]),
      responses: { visual_frame: { key: visual.note.key, title: visual.note.title, link: null, pinned: false } },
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
      artboard: "Desktop: Settings, Sources",
      label: "settings",
      ...SETTINGS,
      hash: "sources",
      snapshot: snap([]),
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
