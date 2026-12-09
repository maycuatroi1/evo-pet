import assert from "node:assert/strict";
import { test } from "node:test";
import { LIVE_OPTIONS_SHOWN, activitiesToEnd, decisionsToStart, liveKind, liveOptions, surfaceSnapshot, widgetAnswer } from "../src/lib/surfaces.ts";
import type { NoteView } from "../src/lib/types.ts";

function view(key: string, over: Omit<Partial<NoteView>, "note"> & { note?: Partial<NoteView["note"]> } = {}): NoteView {
  const { note, ...rest } = over;
  return {
    note: { kind: "decide", key, title: `Note ${key}`, urgent: false, size: "medium", options: [{ id: "yes", label: "Yes" }], ...note },
    state: "open",
    seq: 1,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...rest,
  };
}

test("the widget and bubble count open and urgent notes and name the top one", () => {
  const ordered = [
    view("a", { note: { urgent: true } }),
    view("b", { state: "answered" }),
    view("c", { note: { kind: "do", options: undefined } }),
    view("d", { closed: { reason: "expired" } }),
  ];
  assert.deepEqual(surfaceSnapshot(ordered), { open: 2, urgent: 1, top: { key: "a", title: "Note a", kind: "decide", urgent: true } });
  assert.deepEqual(surfaceSnapshot([]), { open: 0, urgent: 0, top: null });
});

test("decide notes with options and step notes get a Live Activity, with at most three option buttons", () => {
  const options = Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, label: `Option ${i}` }));
  assert.equal(liveKind(view("a")), "decide");
  assert.equal(liveKind(view("b", { note: { kind: "step", options: undefined, steps: [] } })), "step");
  assert.equal(liveKind(view("c", { note: { kind: "fyi", options: undefined } })), null);
  assert.equal(liveOptions(view("d", { note: { options } })).length, LIVE_OPTIONS_SHOWN);
});

test("a decision starts once and its activity ends when it is answered anywhere", () => {
  const notes = { a: view("a"), b: view("b"), c: view("c", { state: "answered" }) };
  assert.deepEqual(
    decisionsToStart(notes, ["a"], new Set(["b"])).map((v) => v.note.key),
    [],
  );
  assert.deepEqual(decisionsToStart(notes, [], new Set()).map((v) => v.note.key), ["a", "b"]);
  const ended = { ...notes, a: view("a", { closed: { reason: "answered_elsewhere" } }), s: view("s", { note: { kind: "step", options: undefined } }) };
  assert.deepEqual(activitiesToEnd(ended, ["a", "b", "c", "s", "unknown"]), ["a", "c"]);
});

test("an answer tapped on the Lock Screen goes out as a protocol answer", () => {
  assert.deepEqual(widgetAnswer({ key: "k", option: "yes", answeredAt: "2026-12-01T00:00:00Z" }), {
    key: "k",
    option: "yes",
    answered_at: "2026-12-01T00:00:00Z",
  });
});
