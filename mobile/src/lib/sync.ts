import { wsUrl } from "./api.ts";
import type { WsEvent } from "./types.ts";

export type SyncHandlers = {
  onEvent: (event: WsEvent) => void;
  onConnected: (connected: boolean) => void;
};

type Socket = Pick<WebSocket, "close"> & {
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
};

export type SocketFactory = (url: string) => Socket;

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;

export function backoffMs(attempt: number): number {
  return Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** Math.max(0, attempt));
}

export class Sync {
  private socket?: Socket;
  private timer?: ReturnType<typeof setTimeout>;
  private attempt = 0;
  private stopped = true;
  private seq: number;

  constructor(
    private readonly relay: string,
    private readonly token: string,
    seq: number,
    private readonly handlers: SyncHandlers,
    private readonly factory: SocketFactory = (url) => new WebSocket(url) as unknown as Socket,
  ) {
    this.seq = seq;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    const socket = this.socket;
    this.socket = undefined;
    socket?.close();
    this.handlers.onConnected(false);
  }

  reconnectNow(): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.socket) this.open();
  }

  private open(): void {
    const socket = this.factory(wsUrl(this.relay, this.token, this.seq));
    this.socket = socket;
    socket.onmessage = ({ data }) => {
      if (typeof data !== "string") return;
      let event: WsEvent;
      try {
        event = JSON.parse(data) as WsEvent;
      } catch {
        return;
      }
      this.seq = Math.max(this.seq, event.seq);
      if (event.type === "ready") {
        this.attempt = 0;
        this.handlers.onConnected(true);
      }
      this.handlers.onEvent(event);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = undefined;
      this.handlers.onConnected(false);
      if (this.stopped) return;
      this.timer = setTimeout(() => {
        this.timer = undefined;
        if (!this.stopped) this.open();
      }, backoffMs(this.attempt++));
    };
    socket.onerror = () => socket.close();
  }
}
