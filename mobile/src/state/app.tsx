import NetInfo from "@react-native-community/netinfo";
import type { Answer, ChatMessage } from "@evo-pet/protocol";
import { moodFor, type PipMood } from "@evo-pet/pip";
import * as Device from "expo-device";
import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { AppState as RNAppState, Platform } from "react-native";
import { liveActivities } from "../../modules/live-activity/index.ts";
import { overlay } from "../../modules/overlay/index.ts";
import { RelayClient, RelayError, pairDevice } from "../lib/api.ts";
import { UNDO_MS, cardStatus, liveState, placement, recentFirst, snoozeUntil, stackOrder, type CardStatus, type Placement } from "../lib/lifecycle.ts";
import { flush, newId, queuedAnswers, type OutboxItem } from "../lib/outbox.ts";
import type { PairingTarget } from "../lib/pairing.ts";
import { isQuiet, shouldAlert } from "../lib/quiet.ts";
import { defaultSettings, emptyStore, persisted, reduce, unread, type Settings, type Store } from "../lib/store.ts";
import { activitiesToEnd, decisionsToStart, liveKind, liveOptions, surfaceSnapshot, widgetAnswer } from "../lib/surfaces.ts";
import { Sync } from "../lib/sync.ts";
import type { NoteView } from "../lib/types.ts";
import { ACTION_DONE, ACTION_REPLY, payloadOf, registerPush, setupNotificationKinds } from "../native/push.ts";
import {
  loadCredentials,
  loadSettings,
  loadSnapshot,
  saveCredentials,
  saveSettings,
  saveSnapshot,
  type Credentials,
} from "../native/storage.ts";

const CHEER_MS = 1600;
const SNAPSHOT_DEBOUNCE_MS = 400;
const FLUSH_RETRY_MS = 15_000;
const LIVE_DECISION_FRESH_MS = 10 * 60_000;

type Ctx = {
  ready: boolean;
  credentials: Credentials | null;
  settings: Settings;
  store: Store;
  online: boolean;
  now: number;
  client: RelayClient | null;
  mood: PipMood;
  quiet: boolean;
  stack: NoteView[];
  tray: NoteView[];
  snoozed: NoteView[];
  done: NoteView[];
  unreadChats: number;
  statusOf: (view: NoteView) => CardStatus;
  pair: (target: PairingTarget, deviceName: string) => Promise<void>;
  unpair: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => void;
  answer: (key: string, answer: { option?: string; text?: string }) => void;
  undo: (key: string) => void;
  snooze: (key: string, minutes: number) => void;
  markDone: (key: string) => void;
  reopen: (key: string) => void;
  dismiss: (key: string) => void;
  send: (chat: string, text: string) => void;
  loadChat: (chat: string) => Promise<void>;
  markRead: (chat: string) => void;
  refresh: () => Promise<void>;
  startLiveActivity: (key: string) => Promise<void>;
};

const AppContext = createContext<Ctx | null>(null);

export function useApp(): Ctx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp outside AppProvider");
  return ctx;
}

function devicePlatform(): "ios" | "android" {
  return Platform.OS === "ios" ? "ios" : "android";
}

export function defaultDeviceName(): string {
  return Device.deviceName ?? Device.modelName ?? (Platform.OS === "ios" ? "iPhone" : "Android");
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [store, dispatch] = useReducer(reduce, emptyStore);
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const storeRef = useRef(store);
  storeRef.current = store;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const flushing = useRef(false);
  const [foreground, setForeground] = useState(RNAppState.currentState === "active");
  const liveSeen = useRef(new Set<string>());

  const client = useMemo(() => (credentials ? new RelayClient(credentials.relay, credentials.token) : null), [credentials]);

  useEffect(() => {
    void (async () => {
      const [c, s, snap] = await Promise.all([loadCredentials(), loadSettings(), loadSnapshot()]);
      setSettings(s);
      if (c) {
        setCredentials(c);
        if (snap) dispatch({ type: "hydrate", store: snap });
      }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    if (!ready || !credentials) return;
    const t = setTimeout(() => void saveSnapshot(persisted(store)), SNAPSHOT_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [ready, credentials, store]);

  useEffect(() => NetInfo.addEventListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false)), []);

  useEffect(() => {
    const sub = RNAppState.addEventListener("change", (s) => setForeground(s === "active"));
    return () => sub.remove();
  }, []);

  const pendingCount = Object.keys(store.pending).length;
  const ticking = pendingCount > 0 || store.cheerUntil > now;
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ticking ? 250 : 30_000);
    return () => clearInterval(t);
  }, [ticking]);

  useEffect(() => {
    for (const [key, p] of Object.entries(store.pending)) {
      if (p.undoUntil <= now) dispatch({ type: "commit", key, item: { id: newId(), type: "answer", key, answer: p.answer } });
    }
  }, [now, store.pending]);

  const runFlush = useCallback(async () => {
    if (!client || flushing.current) return;
    const items = storeRef.current.outbox;
    if (items.length === 0) return;
    flushing.current = true;
    try {
      const result = await flush(client, items);
      if (result.sent.length > 0 || result.dropped.length > 0) {
        dispatch({
          type: "flushed",
          sent: result.sent.map((i) => i.id),
          dropped: result.dropped.map(({ item, error }) => ({ id: item.id, key: "key" in item ? item.key : undefined, message: error.message })),
          notes: result.notes,
          at: Date.now(),
        });
      }
      if (result.sent.some((i) => i.type === "answer" || i.type === "done")) dispatch({ type: "cheer", until: Date.now() + CHEER_MS });
    } finally {
      flushing.current = false;
    }
  }, [client]);

  useEffect(() => {
    if (online && store.outbox.length > 0) void runFlush();
  }, [online, store.outbox.length, store.connected, runFlush]);

  useEffect(() => {
    if (store.outbox.length === 0) return;
    const t = setInterval(() => void runFlush(), FLUSH_RETRY_MS);
    return () => clearInterval(t);
  }, [store.outbox.length, runFlush]);

  const syncRef = useRef<Sync | null>(null);
  useEffect(() => {
    if (!credentials) return;
    const sync = new Sync(credentials.relay, credentials.token, storeRef.current.seq, {
      onEvent: (event) => dispatch({ type: "event", event }),
      onConnected: (connected) => dispatch({ type: "connected", connected }),
    });
    syncRef.current = sync;
    sync.start();
    const sub = RNAppState.addEventListener("change", (s) => {
      if (s === "active") sync.reconnectNow();
    });
    return () => {
      sub.remove();
      sync.stop();
      syncRef.current = null;
    };
  }, [credentials]);

  useEffect(() => {
    if (online) syncRef.current?.reconnectNow();
  }, [online]);

  const enqueue = useCallback((item: OutboxItem, optimistic?: NoteView, message?: ChatMessage) => {
    dispatch({ type: "enqueue", item, optimistic, message });
  }, []);

  const refresh = useCallback(async () => {
    if (!client) return;
    const [notes, chats] = await Promise.all([client.notes(true), client.chats()]);
    dispatch({ type: "notes", notes });
    dispatch({ type: "chats", chats });
    await Promise.all(
      chats.map(async (c) => {
        const since = storeRef.current.chats[c.id]?.messages.filter((m) => m.seq !== Number.MAX_SAFE_INTEGER).at(-1)?.seq ?? 0;
        dispatch({ type: "messages", chat: c.id, messages: await client.messages(c.id, since) });
      }),
    );
  }, [client]);

  useEffect(() => {
    if (client) refresh().catch(() => undefined);
  }, [client, refresh]);

  useEffect(() => {
    if (!client) return;
    let cancelled = false;
    void (async () => {
      await setupNotificationKinds();
      const tokens = await registerPush().catch(() => undefined);
      if (tokens && !cancelled) await client.setPush(tokens).catch(() => undefined);
    })();
    const tokenSub = Notifications.addPushTokenListener((t) => {
      if (typeof t.data !== "string") return;
      void client.setPush(t.type === "ios" ? { apns: t.data } : { fcm: t.data }).catch(() => undefined);
    });
    const subs = [
      liveActivities.addListener("onPushToStartToken", ({ token }) => void client.setPush({ live_activity_start: token }).catch(() => undefined)),
      liveActivities.addListener("onActivityToken", ({ key, token }) => void client.setLiveActivity(key, token).catch(() => undefined)),
      liveActivities.addListener("onActivityEnd", ({ key }) => void client.endLiveActivity(key).catch(() => undefined)),
    ];
    return () => {
      cancelled = true;
      tokenSub.remove();
      subs.forEach((s) => s?.remove());
    };
  }, [client]);

  useEffect(() => {
    Notifications.setNotificationHandler({
      handleNotification: async (n) => {
        const payload = payloadOf(n.request);
        const urgent = payload?.type === "note" && payload.urgent;
        const show = shouldAlert(settingsRef.current.quietHours, new Date(), urgent);
        return { shouldShowBanner: show, shouldShowList: true, shouldPlaySound: show && urgent, shouldSetBadge: true };
      },
    });
    return () => Notifications.setNotificationHandler(null);
  }, []);

  const answer = useCallback(
    (key: string, a: { option?: string; text?: string }) => {
      const full: Answer = { key, ...a, answered_at: new Date().toISOString() };
      dispatch({ type: "answer", key, pending: { answer: full, undoUntil: Date.now() + UNDO_MS } });
      if (settingsRef.current.haptics) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    },
    [],
  );

  const optimistic = useCallback((key: string, change: (v: NoteView) => NoteView): NoteView | undefined => {
    const view = storeRef.current.notes[key];
    return view ? change(view) : undefined;
  }, []);

  const snooze = useCallback(
    (key: string, minutes: number) => {
      const until = snoozeUntil(Date.now(), minutes);
      enqueue({ id: newId(), type: "snooze", key, until }, optimistic(key, (v) => ({ ...v, state: "snoozed", snoozed_until: until })));
    },
    [enqueue, optimistic],
  );

  const markDone = useCallback(
    (key: string) => {
      enqueue({ id: newId(), type: "done", key }, optimistic(key, (v) => ({ ...v, state: "done" })));
      void liveActivities.end(key);
    },
    [enqueue, optimistic],
  );

  const reopen = useCallback(
    (key: string) => enqueue({ id: newId(), type: "reopen", key }, optimistic(key, (v) => ({ ...v, state: v.answer ? "answered" : "open", snoozed_until: undefined }))),
    [enqueue, optimistic],
  );

  const send = useCallback(
    (chat: string, text: string) => {
      const message: ChatMessage = { id: newId(), chat, from: "owner", text, sent_at: new Date().toISOString() };
      enqueue({ id: message.id, type: "message", message }, undefined, message);
    },
    [enqueue],
  );

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const payload = payloadOf(r.notification.request);
      if (!payload) return;
      if (payload.type === "note" && r.actionIdentifier === ACTION_DONE) markDone(payload.key);
      if (payload.type === "note" && r.actionIdentifier === ACTION_REPLY && r.userText) {
        enqueue({ id: newId(), type: "answer", key: payload.key, answer: { key: payload.key, text: r.userText, answered_at: new Date().toISOString() } });
      }
      if (payload.type === "message" && r.actionIdentifier === ACTION_REPLY && r.userText) send(payload.chat, r.userText);
    });
    return () => sub.remove();
  }, [enqueue, markDone, send]);

  const pair = useCallback(async (target: PairingTarget, deviceName: string) => {
    const paired = await pairDevice((i, init) => fetch(i, init), target.relay, target.code, deviceName, devicePlatform());
    const c: Credentials = { relay: target.relay, token: paired.token, deviceId: paired.device.id, deviceName: paired.device.name };
    dispatch({ type: "reset" });
    await saveSnapshot(null);
    await saveCredentials(c);
    setCredentials(c);
  }, []);

  const unpair = useCallback(async () => {
    if (client && credentials) {
      await client.deleteDevice(credentials.deviceId).catch((e: unknown) => {
        if (!(e instanceof RelayError) || e.retryable) throw e;
      });
    }
    await saveCredentials(null);
    await saveSnapshot(null);
    dispatch({ type: "reset" });
    setCredentials(null);
  }, [client, credentials]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveSettings(next);
      return next;
    });
  }, []);

  const startLiveActivity = useCallback(async (key: string) => {
    const view = storeRef.current.notes[key];
    if (!view || !liveKind(view)) return;
    liveSeen.current.add(key);
    await liveActivities.start(key, view.note.source ?? view.source?.name, liveState(view), liveOptions(view));
  }, []);

  useEffect(() => {
    if (Platform.OS === "ios") liveActivities.setRelay(credentials?.relay ?? null, credentials?.token ?? null);
  }, [credentials]);

  useEffect(() => {
    if (Platform.OS !== "ios" || !ready || !foreground) return;
    const active = liveActivities.activeKeys();
    for (const key of activitiesToEnd(store.notes, active)) void liveActivities.end(key);
    if (!settings.liveDecisions || !liveActivities.isSupported()) return;
    const fresh = Date.now() - LIVE_DECISION_FRESH_MS;
    for (const view of decisionsToStart(store.notes, active, liveSeen.current)) {
      liveSeen.current.add(view.note.key);
      if (Date.parse(view.created_at) >= fresh) void startLiveActivity(view.note.key).catch(() => undefined);
    }
  }, [ready, foreground, store.notes, settings.liveDecisions, startLiveActivity]);

  useEffect(() => {
    if (Platform.OS !== "ios" || !foreground || !credentials) return;
    for (const a of liveActivities.takeWidgetAnswers()) {
      enqueue(
        { id: newId(), type: "answer", key: a.key, answer: widgetAnswer(a) },
        optimistic(a.key, (v) => ({ ...v, state: "answered", answer: widgetAnswer(a) })),
      );
    }
  }, [foreground, credentials, enqueue, optimistic]);

  useEffect(() => {
    if (Platform.OS === "android" && foreground) overlay.setBubbleEnabled(settings.bubble && overlay.canDrawOverlays());
  }, [foreground, settings.bubble]);

  const loadChat = useCallback(
    async (chat: string) => {
      if (!client) return;
      dispatch({ type: "messages", chat, messages: await client.messages(chat, 0) });
    },
    [client],
  );

  const markRead = useCallback((chat: string) => dispatch({ type: "read", chat }), []);
  const undo = useCallback((key: string) => dispatch({ type: "undo", key }), []);
  const dismiss = useCallback((key: string) => dispatch({ type: "dismiss", key }), []);

  const derived = useMemo(() => {
    const opts = { onScreen: settings.onScreen, dismissed: new Set(store.dismissed), mutedSources: new Set(settings.mutedSources) };
    const groups: Record<Placement, NoteView[]> = { stack: [], tray: [], snoozed: [], done: [], hidden: [] };
    for (const view of Object.values(store.notes)) groups[placement(view, opts, now)].push(view);
    groups.stack.sort(stackOrder);
    groups.tray.sort(stackOrder);
    groups.snoozed.sort(recentFirst);
    groups.done.sort(recentFirst);
    const quiet = isQuiet(settings.quietHours, new Date(now));
    const waiting = [...groups.stack, ...groups.tray].filter((v) => v.state === "open" && !v.closed);
    const surface = surfaceSnapshot([...groups.stack, ...groups.tray]);
    const sending = Object.keys(store.pending).length > 0 || store.outbox.some((i) => i.type === "answer");
    const mood = moodFor({ notes: waiting.map((v) => v.note), quietHours: quiet, sending, cheering: store.cheerUntil > now });
    const unreadChats = Object.values(store.chats).reduce((n, log) => n + unread(log), 0);
    return { ...groups, quiet, mood, unreadChats, surface };
  }, [settings, store, now]);

  const surfaceJson = JSON.stringify(derived.surface);
  useEffect(() => {
    if (!ready) return;
    const snapshot = JSON.parse(surfaceJson) as typeof derived.surface;
    if (Platform.OS === "ios") liveActivities.setWidgetSnapshot(snapshot);
    if (Platform.OS === "android") overlay.setSnapshot(snapshot);
  }, [ready, surfaceJson]);

  const statusOf = useCallback(
    (view: NoteView) => cardStatus(view, { pending: store.pending, queued: queuedAnswers(store.outbox), online: online && store.connected }, now),
    [store.pending, store.outbox, store.connected, online, now],
  );

  const value: Ctx = {
    ready,
    credentials,
    settings,
    store,
    online,
    now,
    client,
    mood: derived.mood,
    quiet: derived.quiet,
    stack: derived.stack,
    tray: derived.tray,
    snoozed: derived.snoozed,
    done: derived.done,
    unreadChats: derived.unreadChats,
    statusOf,
    pair,
    unpair,
    updateSettings,
    answer,
    undo,
    snooze,
    markDone,
    reopen,
    dismiss,
    send,
    loadChat,
    markRead,
    refresh,
    startLiveActivity,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
