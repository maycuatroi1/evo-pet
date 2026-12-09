import type { Answer, ChatMessage, Note } from "@evo-pet/protocol";

export type NoteState = "open" | "snoozed" | "answered" | "done" | "closed";
export type CloseReason = "answered_elsewhere" | "expired" | "cancelled" | "closed";
export type ReplyStatus = "pending" | "sent" | "failed";

export type SourceRef = { id: string; name: string };

export type NoteView = {
  note: Note;
  state: NoteState;
  seq: number;
  source?: SourceRef;
  snoozed_until?: string;
  answer?: Answer;
  reply_status?: ReplyStatus;
  closed?: { reason: CloseReason; text?: string };
  step_details?: Record<string, string>;
  auto_done_at?: string;
  created_at: string;
  updated_at: string;
};

export type StoredMessage = { seq: number; source_id: string; message: ChatMessage };

export type Chat = { id: string; source: SourceRef; created_at: string };

export type Source = { id: string; kind: string; name: string; inbound_url?: string; created_at: string };

export type CreatedSource = { source: Source; token: string; secret: string };

export type Device = {
  id: string;
  name: string;
  platform: string;
  push: boolean;
  created_at: string;
  last_seen_at?: string;
};

export type PairingCode = { code: string; expires_at: string };

export type Paired = { device: Device; token: string };

export type PushTokens = {
  apns?: string | null;
  fcm?: string | null;
  live_activity_start?: string | null;
};

export type WsEvent =
  | { type: "ready"; seq: number }
  | ({ type: "note" } & { seq: number; note: NoteView })
  | { type: "message"; seq: number; source_id: string; message: ChatMessage };
