import type { Answer, ChatMessage } from "@evo-pet/protocol";
import { RelayError, type RelayClient } from "./api.ts";
import type { NoteView } from "./types.ts";

export type OutboxItem =
  | { id: string; type: "answer"; key: string; answer: Answer }
  | { id: string; type: "snooze"; key: string; until: string }
  | { id: string; type: "done"; key: string }
  | { id: string; type: "reopen"; key: string }
  | { id: string; type: "message"; message: ChatMessage };

export type FlushResult = {
  sent: OutboxItem[];
  dropped: { item: OutboxItem; error: RelayError }[];
  remaining: OutboxItem[];
  notes: NoteView[];
};

type Client = Pick<RelayClient, "answer" | "snooze" | "done" | "reopen" | "send">;

async function deliver(client: Client, item: OutboxItem): Promise<NoteView | undefined> {
  switch (item.type) {
    case "answer":
      return client.answer(item.key, item.answer);
    case "snooze":
      return client.snooze(item.key, item.until);
    case "done":
      return client.done(item.key);
    case "reopen":
      return client.reopen(item.key);
    case "message":
      await client.send(item.message);
      return undefined;
  }
}

export async function flush(client: Client, items: readonly OutboxItem[]): Promise<FlushResult> {
  const result: FlushResult = { sent: [], dropped: [], remaining: [], notes: [] };
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    try {
      const note = await deliver(client, item);
      if (note) result.notes.push(note);
      result.sent.push(item);
    } catch (err) {
      const error = err instanceof RelayError ? err : new RelayError(0, "network", String(err));
      if (error.retryable) {
        result.remaining = items.slice(i);
        return result;
      }
      result.dropped.push({ item, error });
    }
  }
  return result;
}

export function queuedAnswers(items: readonly OutboxItem[]): Record<string, Answer> {
  return Object.fromEntries(items.flatMap((i) => (i.type === "answer" ? [[i.key, i.answer] as const] : [])));
}

export function newId(now: number = Date.now()): string {
  return `m${now.toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
