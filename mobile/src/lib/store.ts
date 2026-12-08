import type { ChatMessage, NoteKind } from "@evo-pet/protocol";
import type { PendingAnswer } from "./lifecycle.ts";
import type { OutboxItem } from "./outbox.ts";
import { defaultQuietHours, type QuietHours } from "./quiet.ts";
import type { Chat, NoteView, StoredMessage, WsEvent } from "./types.ts";

export type ReduceMotion = "system" | "on" | "off";

export type Settings = {
  onScreen: Record<NoteKind, boolean>;
  quietHours: QuietHours;
  mutedSources: string[];
  reduceMotion: ReduceMotion;
  myNames: string[];
  haptics: boolean;
  liveDecisions: boolean;
  bubble: boolean;
};

export const defaultSettings: Settings = {
  onScreen: { decide: true, do: true, step: true, visual: true, fyi: false },
  quietHours: defaultQuietHours,
  mutedSources: [],
  reduceMotion: "system",
  myNames: ["me", "owner"],
  haptics: true,
  liveDecisions: true,
  bubble: false,
};

export type ChatLog = { messages: StoredMessage[]; sourceId?: string; title?: string; readSeq: number };

export type Store = {
  seq: number;
  connected: boolean;
  notes: Record<string, NoteView>;
  chats: Record<string, ChatLog>;
  pending: Record<string, PendingAnswer>;
  outbox: OutboxItem[];
  dismissed: string[];
  failures: { key?: string; message: string; at: number }[];
  cheerUntil: number;
};

export const emptyStore: Store = {
  seq: 0,
  connected: false,
  notes: {},
  chats: {},
  pending: {},
  outbox: [],
  dismissed: [],
  failures: [],
  cheerUntil: 0,
};

export type Action =
  | { type: "hydrate"; store: Partial<Store> }
  | { type: "event"; event: WsEvent }
  | { type: "notes"; notes: NoteView[] }
  | { type: "messages"; chat: string; messages: StoredMessage[] }
  | { type: "chats"; chats: Chat[] }
  | { type: "connected"; connected: boolean }
  | { type: "answer"; key: string; pending: PendingAnswer }
  | { type: "undo"; key: string }
  | { type: "commit"; key: string; item: OutboxItem }
  | { type: "enqueue"; item: OutboxItem; optimistic?: NoteView; message?: ChatMessage }
  | { type: "flushed"; sent: string[]; dropped: { id: string; key?: string; message: string }[]; notes: NoteView[]; at: number }
  | { type: "dismiss"; key: string }
  | { type: "read"; chat: string }
  | { type: "cheer"; until: number }
  | { type: "reset" };

function upsertNote(notes: Record<string, NoteView>, view: NoteView): Record<string, NoteView> {
  const prev = notes[view.note.key];
  if (prev && prev.seq > view.seq) return notes;
  return { ...notes, [view.note.key]: view };
}

function addMessages(chats: Record<string, ChatLog>, chat: string, incoming: StoredMessage[]): Record<string, ChatLog> {
  const log = chats[chat] ?? { messages: [], readSeq: 0 };
  const byId = new Map(log.messages.map((m) => [m.message.id, m]));
  for (const m of incoming) byId.set(m.message.id, m);
  const messages = [...byId.values()].sort((a, b) => a.seq - b.seq || a.message.sent_at.localeCompare(b.message.sent_at));
  const sourceId = incoming.find((m) => m.source_id)?.source_id ?? log.sourceId;
  return { ...chats, [chat]: { ...log, messages, sourceId } };
}

function localMessage(message: ChatMessage, sourceId: string | undefined): StoredMessage {
  return { seq: Number.MAX_SAFE_INTEGER, source_id: sourceId ?? "", message };
}

export function reduce(state: Store, action: Action): Store {
  switch (action.type) {
    case "hydrate":
      return { ...state, ...action.store, connected: false };
    case "reset":
      return emptyStore;
    case "connected":
      return { ...state, connected: action.connected };
    case "event": {
      const e = action.event;
      const seq = Math.max(state.seq, e.seq);
      if (e.type === "ready") return { ...state, seq, connected: true };
      if (e.type === "note") return { ...state, seq, notes: upsertNote(state.notes, e.note) };
      return { ...state, seq, chats: addMessages(state.chats, e.message.chat, [{ seq: e.seq, source_id: e.source_id, message: e.message }]) };
    }
    case "notes":
      return { ...state, notes: action.notes.reduce(upsertNote, state.notes) };
    case "messages":
      return { ...state, chats: addMessages(state.chats, action.chat, action.messages) };
    case "chats": {
      const chats = { ...state.chats };
      for (const c of action.chats) {
        chats[c.id] = { ...(chats[c.id] ?? { messages: [], readSeq: 0 }), sourceId: c.source.id, title: c.source.name || undefined };
      }
      return { ...state, chats };
    }
    case "answer":
      return { ...state, pending: { ...state.pending, [action.key]: action.pending } };
    case "undo": {
      const { [action.key]: _, ...pending } = state.pending;
      return { ...state, pending };
    }
    case "commit": {
      const { [action.key]: _, ...pending } = state.pending;
      return { ...state, pending, outbox: [...state.outbox, action.item] };
    }
    case "enqueue": {
      let next: Store = { ...state, outbox: [...state.outbox, action.item] };
      if (action.optimistic) next = { ...next, notes: { ...next.notes, [action.optimistic.note.key]: action.optimistic } };
      if (action.message) {
        const chat = action.message.chat;
        next = { ...next, chats: addMessages(next.chats, chat, [localMessage(action.message, state.chats[chat]?.sourceId)]) };
      }
      return next;
    }
    case "flushed": {
      const gone = new Set([...action.sent, ...action.dropped.map((d) => d.id)]);
      const failures = [
        ...state.failures,
        ...action.dropped.map((d) => ({ key: d.key, message: d.message, at: action.at })),
      ].slice(-20);
      return {
        ...state,
        outbox: state.outbox.filter((i) => !gone.has(i.id)),
        notes: action.notes.reduce(upsertNote, state.notes),
        failures,
      };
    }
    case "dismiss":
      return state.dismissed.includes(action.key) ? state : { ...state, dismissed: [...state.dismissed, action.key] };
    case "read": {
      const log = state.chats[action.chat];
      if (!log) return state;
      const last = log.messages.filter((m) => m.seq !== Number.MAX_SAFE_INTEGER).at(-1)?.seq ?? log.readSeq;
      return { ...state, chats: { ...state.chats, [action.chat]: { ...log, readSeq: last } } };
    }
    case "cheer":
      return { ...state, cheerUntil: action.until };
  }
}

export function unread(log: ChatLog): number {
  return log.messages.filter((m) => m.message.from === "source" && m.seq > log.readSeq && m.seq !== Number.MAX_SAFE_INTEGER).length;
}

export function persisted(state: Store): Partial<Store> {
  return { seq: state.seq, notes: state.notes, chats: state.chats, outbox: state.outbox, dismissed: state.dismissed };
}
