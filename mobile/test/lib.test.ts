import assert from "node:assert/strict";
import { test } from "node:test";
import { RelayError, normalizeRelayUrl, wsUrl } from "../src/lib/api.ts";
import { mentionQuery, insertMention, parseMessage } from "../src/lib/chat.ts";
import { UNDO_MS, cardStatus, placement, stackOrder, type LocalState } from "../src/lib/lifecycle.ts";
import { flush, type OutboxItem } from "../src/lib/outbox.ts";
import { pairingUri, parsePairing } from "../src/lib/pairing.ts";
import { isQuiet, shouldAlert, defaultQuietHours } from "../src/lib/quiet.ts";
import { defaultSettings, emptyStore, reduce } from "../src/lib/store.ts";
import type { NoteView } from "../src/lib/types.ts";
import { VISUAL_CSP, allowNavigation, visualDocument } from "../src/lib/visual.ts";

function view(over: Omit<Partial<NoteView>, "note"> & { note?: Partial<NoteView["note"]> } = {}): NoteView {
  const { note, ...rest } = over;
  return {
    note: { kind: "decide", key: "k1", title: "Deploy?", urgent: false, size: "medium", options: [{ id: "now", label: "Now" }], reply: { url: "https://src.example.com/a" }, ...note },
    state: "open",
    seq: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...rest,
  };
}

const local: LocalState = { pending: {}, queued: {}, online: true };
const answer = { key: "k1", option: "now", answered_at: "2026-12-01T00:00:01Z" };

test("pairing QR round-trips and rejects other codes", () => {
  const uri = pairingUri({ relay: "https://pet.example.com", code: "ABCD2345" });
  assert.deepEqual(parsePairing(uri), { relay: "https://pet.example.com", code: "ABCD2345" });
  assert.deepEqual(parsePairing("evopet://pair?relay=pet.example.com/&code=abcd-2345"), { relay: "https://pet.example.com", code: "ABCD2345" });
  assert.equal(parsePairing("https://pet.example.com/pair?code=ABCD2345"), undefined);
  assert.equal(parsePairing("evopet://pair?relay=https://x.example.com&code=SHORT"), undefined);
  assert.equal(parsePairing("not a url"), undefined);
});

test("relay urls and websocket url", () => {
  assert.equal(normalizeRelayUrl(" pet.example.com/ "), "https://pet.example.com");
  assert.equal(wsUrl("https://pet.example.com", "evp_d_x", 7), "wss://pet.example.com/v1/ws?since=7&token=evp_d_x");
  assert.equal(new RelayError(503, "x", "x").retryable, true);
  assert.equal(new RelayError(409, "x", "x").retryable, false);
  assert.equal(new RelayError(0, "network", "x").retryable, true);
});

test("an answer waits 5 seconds for undo, then queues offline, then shows sent", () => {
  const now = 1_000_000;
  const pending = { k1: { answer, undoUntil: now + UNDO_MS } };
  const undo = cardStatus(view(), { ...local, pending }, now + 1000);
  assert.equal(undo.kind, "undo");
  assert.equal(undo.kind === "undo" && undo.remainingMs, UNDO_MS - 1000);
  assert.equal(cardStatus(view(), { pending: {}, queued: { k1: answer }, online: false }, now).kind, "queued");
  assert.equal(cardStatus(view(), { pending: {}, queued: { k1: answer }, online: true }, now).kind, "sending");
  assert.equal(cardStatus(view({ state: "answered", answer, reply_status: "pending" }), local, now).kind, "sending");
  assert.equal(cardStatus(view({ state: "answered", answer, reply_status: "sent" }), local, now).kind, "sent");
  assert.equal(cardStatus(view({ state: "answered", answer, reply_status: "failed" }), local, now).kind, "failed");
});

test("closed notes read answered elsewhere or closed by the hub", () => {
  assert.equal(cardStatus(view({ state: "closed", closed: { reason: "answered_elsewhere" } }), local, 0).kind, "answered_elsewhere");
  const closed = cardStatus(view({ state: "closed", closed: { reason: "expired" } }), local, 0);
  assert.deepEqual(closed, { kind: "closed_by_hub", reason: "expired", text: undefined });
});

test("placement follows state, snooze, on-screen kinds, mute and dismissal", () => {
  const opts = { onScreen: defaultSettings.onScreen, dismissed: new Set<string>(), mutedSources: new Set<string>(["s1"]) };
  const now = Date.parse("2026-12-01T12:00:00Z");
  assert.equal(placement(view(), opts, now), "stack");
  assert.equal(placement(view({ note: { kind: "fyi", options: undefined } }), opts, now), "tray");
  assert.equal(placement(view({ note: { kind: "fyi", urgent: true, options: undefined } }), opts, now), "stack");
  assert.equal(placement(view({ state: "snoozed", snoozed_until: "2026-12-01T13:00:00Z" }), opts, now), "snoozed");
  assert.equal(placement(view({ state: "snoozed", snoozed_until: "2026-12-01T11:00:00Z" }), opts, now), "stack");
  assert.equal(placement(view({ source: { id: "s1", name: "ci" } }), opts, now), "tray");
  assert.equal(placement(view({ state: "done" }), opts, now), "done");
  assert.equal(placement(view({ state: "closed" }), opts, now), "stack");
  assert.equal(placement(view({ state: "closed" }), { ...opts, dismissed: new Set(["k1"]) }, now), "done");
});

test("urgent notes lead the stack", () => {
  const a = view({ note: { key: "a", kind: "fyi", urgent: true, options: undefined } });
  const b = view({ note: { key: "b" } });
  assert.deepEqual([b, a].sort(stackOrder).map((v) => v.note.key), ["a", "b"]);
});

test("the outbox keeps order, stops at a network error and drops refusals", async () => {
  const calls: string[] = [];
  const items: OutboxItem[] = [
    { id: "1", type: "answer", key: "k1", answer },
    { id: "2", type: "done", key: "gone" },
    { id: "3", type: "done", key: "k2" },
    { id: "4", type: "done", key: "k3" },
  ];
  const client = {
    answer: async (key: string) => (calls.push(`answer ${key}`), view({ state: "answered", answer })),
    done: async (key: string) => {
      calls.push(`done ${key}`);
      if (key === "gone") throw new RelayError(409, "conflict", "note gone is closed");
      if (key === "k2") throw new RelayError(0, "network", "offline");
      return view({ state: "done" });
    },
    snooze: async () => view(),
    reopen: async () => view(),
    send: async () => ({ seq: 1, message: { id: "m", chat: "c", from: "owner" as const, text: "t", sent_at: "2026-12-01T00:00:00Z" } }),
  };
  const r = await flush(client, items);
  assert.deepEqual(calls, ["answer k1", "done gone", "done k2"]);
  assert.deepEqual(r.sent.map((i) => i.id), ["1"]);
  assert.deepEqual(r.dropped.map((d) => d.item.id), ["2"]);
  assert.deepEqual(r.remaining.map((i) => i.id), ["3", "4"]);
});

test("chat text gives mentions, links, files and choice buttons", () => {
  const parsed = parseMessage("Hi @me, see https://ex.com/report.pdf and [run](https://ex.com/runs/1)\n[[Ship it]] [[Wait]]", ["me"]);
  assert.deepEqual(parsed.choices, ["Ship it", "Wait"]);
  assert.deepEqual(
    parsed.segments.map((s) => s.type),
    ["text", "mention", "text", "file", "text", "link"],
  );
  assert.deepEqual(parsed.segments[1], { type: "mention", name: "me", me: true });
  assert.equal(parseMessage("mail a@b.com").segments.length, 1);
  assert.equal(mentionQuery("hello @ali", 10), "ali");
  assert.deepEqual(insertMention("hello @ali", 10, "alice"), { text: "hello @alice ", cursor: 13 });
});

test("quiet hours wrap midnight and let urgent through", () => {
  const q = { ...defaultQuietHours, enabled: true };
  assert.equal(isQuiet(q, new Date(2026, 11, 1, 23, 0)), true);
  assert.equal(isQuiet(q, new Date(2026, 11, 2, 6, 59)), true);
  assert.equal(isQuiet(q, new Date(2026, 11, 2, 7, 0)), false);
  assert.equal(shouldAlert(q, new Date(2026, 11, 1, 23, 0), true), true);
  assert.equal(shouldAlert(q, new Date(2026, 11, 1, 23, 0), false), false);
});

test("visuals get a no-network policy and svg bodies render as an image", () => {
  const html = visualDocument({ content: "<script>fetch('https://x.example.com')</script>" });
  assert.ok(html.indexOf(VISUAL_CSP) < html.indexOf("<script>fetch"));
  assert.match(VISUAL_CSP, /connect-src 'none'/);
  assert.match(VISUAL_CSP, /default-src 'none'/);
  const svg = visualDocument({ body: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' });
  assert.match(svg, /<img class="svg" alt="" src="data:image\/svg\+xml/);
  assert.doesNotMatch(svg, /<script>alert/);
  const live = visualDocument({ body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>', content: "<canvas></canvas>" });
  assert.match(live, /<canvas><\/canvas>/);
  assert.doesNotMatch(live, /<img class="svg"/);
  assert.equal(allowNavigation("about:blank"), true);
  assert.equal(allowNavigation("https://x.example.com"), false);
  assert.equal(allowNavigation("data:text/html,<script></script>"), false);
});

test("the store keeps the newest note and replaces a local message with the relay's copy", () => {
  let s = reduce(emptyStore, { type: "event", event: { type: "note", seq: 5, note: view({ seq: 5 }) } });
  s = reduce(s, { type: "notes", notes: [view({ seq: 3, state: "done" })] });
  assert.equal(s.notes.k1?.state, "open");
  assert.equal(s.seq, 5);
  const message = { id: "m1", chat: "c1", from: "owner" as const, text: "hi", sent_at: "2026-12-01T00:00:00Z" };
  s = reduce(s, { type: "enqueue", item: { id: "m1", type: "message", message }, message });
  s = reduce(s, { type: "event", event: { type: "message", seq: 6, source_id: "s1", message } });
  assert.equal(s.chats.c1?.messages.length, 1);
  assert.equal(s.chats.c1?.messages[0]?.seq, 6);
  s = reduce(s, { type: "flushed", sent: ["m1"], dropped: [], notes: [], at: 0 });
  assert.equal(s.outbox.length, 0);
});
