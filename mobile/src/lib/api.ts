import type { Answer, ChatMessage } from "@evo-pet/protocol";
import type {
  Chat,
  CreatedSource,
  Device,
  NoteView,
  PairingCode,
  Paired,
  PushTokens,
  Source,
  StoredMessage,
  CloseReason,
} from "./types.ts";

export class RelayError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }

  get retryable(): boolean {
    return this.status === 0 || this.status >= 500 || [408, 425, 429].includes(this.status);
  }
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function normalizeRelayUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export function wsUrl(relay: string, token: string, since: number): string {
  const base = relay.replace(/^http/i, "ws");
  return `${base}/v1/ws?since=${since}&token=${encodeURIComponent(token)}`;
}

async function call<T>(fetchImpl: Fetch, relay: string, token: string | undefined, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(`${relay}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new RelayError(0, "network", err instanceof Error ? err.message : String(err));
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const e = (json ?? {}) as { error?: string; message?: string };
    throw new RelayError(res.status, e.error ?? "http", e.message ?? `HTTP ${res.status}`);
  }
  return json as T;
}

export async function pairDevice(fetchImpl: Fetch, relay: string, code: string, name: string, platform: "ios" | "android"): Promise<Paired> {
  return call<Paired>(fetchImpl, relay, undefined, "POST", "/v1/devices", { code, name, platform });
}

export class RelayClient {
  readonly relay: string;
  readonly token: string;
  private readonly fetchImpl: Fetch;

  constructor(relay: string, token: string, fetchImpl: Fetch = (input, init) => fetch(input, init)) {
    this.relay = relay;
    this.token = token;
    this.fetchImpl = fetchImpl;
  }

  private req<T>(method: string, path: string, body?: unknown): Promise<T> {
    return call<T>(this.fetchImpl, this.relay, this.token, method, path, body);
  }

  notes(all = false): Promise<NoteView[]> {
    return this.req("GET", `/v1/notes${all ? "?all=true" : ""}`);
  }

  answer(key: string, answer: Answer): Promise<NoteView> {
    return this.req("POST", `/v1/notes/${encodeURIComponent(key)}/answer`, answer);
  }

  snooze(key: string, until: string): Promise<NoteView> {
    return this.req("POST", `/v1/notes/${encodeURIComponent(key)}/snooze`, { until });
  }

  done(key: string): Promise<NoteView> {
    return this.req("POST", `/v1/notes/${encodeURIComponent(key)}/done`);
  }

  reopen(key: string): Promise<NoteView> {
    return this.req("POST", `/v1/notes/${encodeURIComponent(key)}/reopen`);
  }

  close(key: string, reason: CloseReason): Promise<NoteView> {
    return this.req("POST", `/v1/notes/${encodeURIComponent(key)}/close`, { reason });
  }

  send(message: ChatMessage): Promise<{ seq: number; message: ChatMessage }> {
    return this.req("POST", "/v1/messages", message);
  }

  chats(): Promise<Chat[]> {
    return this.req("GET", "/v1/chats");
  }

  messages(chat: string, since = 0): Promise<StoredMessage[]> {
    return this.req("GET", `/v1/chats/${encodeURIComponent(chat)}/messages?since=${since}`);
  }

  sources(): Promise<Source[]> {
    return this.req("GET", "/v1/sources");
  }

  createSource(name: string, inbound_url?: string): Promise<CreatedSource> {
    return this.req("POST", "/v1/sources", inbound_url ? { name, inbound_url } : { name });
  }

  deleteSource(id: string): Promise<void> {
    return this.req("DELETE", `/v1/sources/${encodeURIComponent(id)}`);
  }

  devices(): Promise<Device[]> {
    return this.req("GET", "/v1/devices");
  }

  deleteDevice(id: string): Promise<void> {
    return this.req("DELETE", `/v1/devices/${encodeURIComponent(id)}`);
  }

  pairingCode(): Promise<PairingCode> {
    return this.req("POST", "/v1/pairing-codes");
  }

  setPush(tokens: PushTokens): Promise<void> {
    return this.req("PUT", "/v1/devices/me/push", tokens);
  }

  setLiveActivity(key: string, token: string): Promise<void> {
    return this.req("PUT", `/v1/devices/me/live-activities/${encodeURIComponent(key)}`, { token });
  }

  endLiveActivity(key: string): Promise<void> {
    return this.req("DELETE", `/v1/devices/me/live-activities/${encodeURIComponent(key)}`);
  }
}
