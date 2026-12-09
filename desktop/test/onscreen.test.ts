import assert from "node:assert/strict";
import { test } from "node:test";
import { layout } from "../src/model/onscreen.ts";
import { note, settings } from "./fixtures.ts";

const keys = (notes: { note: { key: string } }[]) => notes.map((n) => n.note.key);

test("decide, do and step pin while fyi and visual stay in the tray", () => {
  const notes = [note("a", "fyi"), note("b", "decide"), note("c", "visual"), note("d", "step"), note("e", "do")];
  const plan = layout(notes, settings);
  assert.deepEqual(keys(plan.pinned), ["b", "e", "d"]);
  assert.deepEqual(plan.overflow, []);
  assert.equal(plan.tray.length, 5);
});

test("an urgent note pins whatever its kind and comes first", () => {
  const plan = layout([note("a", "decide"), note("b", "fyi", { urgent: true })], settings);
  assert.deepEqual(keys(plan.pinned), ["b", "a"]);
});

test("pins beyond the limit go to the overflow", () => {
  const notes = ["a", "b", "c", "d", "e"].map((k, i) => note(k, "do", { updated: `2026-12-01T10:0${i}:00Z` }));
  const plan = layout(notes, { ...settings, maxPinned: 2 });
  assert.deepEqual(keys(plan.pinned), ["e", "d"]);
  assert.deepEqual(keys(plan.overflow), ["c", "b", "a"]);
});

test("a due date orders notes of the same kind before recency", () => {
  const plan = layout(
    [
      note("late", "do", { due: "2026-12-02T10:00:00Z" }),
      note("soon", "do", { due: "2026-12-01T12:00:00Z" }),
      note("none", "do", { updated: "2026-12-01T11:00:00Z" }),
    ],
    settings,
  );
  assert.deepEqual(keys(plan.pinned), ["soon", "late", "none"]);
});

test("finished notes are neither pinned nor in the tray", () => {
  const plan = layout([note("a", "decide", { state: "answered" }), note("b", "do", { state: "snoozed" })], settings);
  assert.deepEqual(plan, { pinned: [], overflow: [], tray: [] });
});

test("a muted source stays in the tray even when urgent", () => {
  const plan = layout(
    [note("a", "decide", { source: "ci" }), note("b", "do", { source: "ci", urgent: true }), note("c", "do")],
    { ...settings, mutedSources: ["ci"] },
  );
  assert.deepEqual(keys(plan.pinned), ["c"]);
  assert.equal(plan.tray.length, 3);
});

test("presenting pins only urgent notes", () => {
  const plan = layout([note("a", "decide"), note("b", "do", { urgent: true })], { ...settings, presenting: true });
  assert.deepEqual(keys(plan.pinned), ["b"]);
});

test("on screen rules follow the settings", () => {
  const plan = layout([note("a", "fyi"), note("b", "decide")], {
    ...settings,
    onScreen: { ...settings.onScreen, fyi: true, decide: false },
  });
  assert.deepEqual(keys(plan.pinned), ["a"]);
});

test("quiet hours pin only urgent notes, or none when urgent notes are held too", () => {
  const notes = [note("a", "decide"), note("b", "do", { urgent: true }), note("c", "step")];
  assert.deepEqual(keys(layout(notes, settings, "urgent").pinned), ["b"]);
  assert.deepEqual(keys(layout(notes, settings, "none").pinned), []);
  assert.equal(layout(notes, settings, "none").tray.length, 3);
});

test("a note pinned by hand goes on screen ahead of the others, after urgent ones", () => {
  const notes = [note("a", "decide"), note("b", "decide"), note("v", "visual"), note("u", "do", { urgent: true })];
  const plan = layout(notes, { ...settings, maxPinned: 2, pinned: ["v"] });
  assert.deepEqual(keys(plan.pinned), ["u", "v"]);
  assert.deepEqual(keys(plan.overflow), ["a", "b"]);
});

test("quiet hours keep a hand-pinned note off screen", () => {
  const plan = layout([note("v", "visual")], { ...settings, pinned: ["v"] }, "urgent");
  assert.deepEqual(plan.pinned, []);
});
