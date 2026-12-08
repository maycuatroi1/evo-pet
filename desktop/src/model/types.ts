import type { NoteKind } from "@evo-pet/protocol";

export type { NoteKind };

export type NoteState = "open" | "snoozed" | "answered" | "done" | "closed";
export type StepStatus = "pending" | "running" | "done" | "failed" | "skipped";

export type NoteBody = {
  kind: NoteKind;
  key: string;
  title: string;
  body?: string;
  source?: string;
  link?: string;
  urgent?: boolean;
  due?: string;
  options?: { id: string; label: string }[];
  recommended?: string;
  reply?: { url: string };
  steps?: { id: string; label: string; status?: StepStatus }[];
  content?: string;
  size?: "small" | "medium" | "large";
};

export type AnswerBody = { key: string; option?: string; text?: string; answered_at: string };

export type NoteView = {
  note: NoteBody;
  state: NoteState;
  seq: number;
  source?: { id: string; name: string } | null;
  snoozed_until?: string | null;
  answer?: AnswerBody | null;
  reply_status?: string | null;
  closed?: { reason: string; text?: string | null } | null;
  step_details?: Record<string, string>;
  auto_done_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type ChatMessage = {
  id: string;
  chat: string;
  from: "owner" | "source";
  name?: string;
  text: string;
  sent_at: string;
};

export type ChatSummary = { id: string; source: { id: string; name: string }; last: ChatMessage | null };

export type QueuedAction =
  | { action: "answer"; answer: AnswerBody }
  | { action: "snooze"; until: string }
  | { action: "done" }
  | { action: "reopen" };

export type Queued = { id: number; key: string; queuedAt: string } & QueuedAction;

export type Rejection = { id: number; key: string; action: QueuedAction["action"]; status: number };

export type OnScreen = Record<NoteKind, boolean>;

export type Settings = {
  relayUrl: string | null;
  onScreen: OnScreen;
  maxPinned: number;
  mutedSources: string[];
  presenting: boolean;
  launchAtLogin: boolean;
};

export type Connection = "unpaired" | "connecting" | "online" | "offline";
export type DisplayMode = "overlay" | "xwayland" | "trayOnly";

export type Snapshot = {
  connection: Connection;
  notes: NoteView[];
  chats: ChatSummary[];
  outbox: Queued[];
  rejections: Rejection[];
  answeredHere: string[];
  settings: Settings;
  display: DisplayMode;
  paired: boolean;
};

export const isUrgent = (n: NoteView): boolean => n.note.urgent === true;
export const sourceName = (n: NoteView): string => n.source?.name ?? n.note.source ?? "";
