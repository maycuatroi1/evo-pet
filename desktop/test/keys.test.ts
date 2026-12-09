import assert from "node:assert/strict";
import { test } from "node:test";
import { keyCommand, moveSelection } from "../src/model/keys.ts";
import { minutesUntilTomorrow } from "../src/model/time.ts";

test("1 to 3 pick an option and higher digits do nothing", () => {
  assert.deepEqual(keyCommand({ key: "1" }), { type: "option", index: 0 });
  assert.deepEqual(keyCommand({ key: "3" }), { type: "option", index: 2 });
  assert.equal(keyCommand({ key: "4" }), undefined);
});

test("R replies, C opens the chat, Z snoozes and Escape releases", () => {
  assert.deepEqual(keyCommand({ key: "r" }), { type: "reply" });
  assert.deepEqual(keyCommand({ key: "C" }), { type: "chat" });
  assert.deepEqual(keyCommand({ key: "z" }), { type: "snooze" });
  assert.deepEqual(keyCommand({ key: "Escape" }), { type: "release" });
});

test("Ctrl or Cmd with Z undoes", () => {
  assert.deepEqual(keyCommand({ key: "z", ctrlKey: true }), { type: "undo" });
  assert.deepEqual(keyCommand({ key: "z", metaKey: true }), { type: "undo" });
  assert.equal(keyCommand({ key: "1", altKey: true }), undefined);
});

test("typing in a field is left alone except Escape", () => {
  assert.equal(keyCommand({ key: "r", inField: true }), undefined);
  assert.equal(keyCommand({ key: "1", inField: true }), undefined);
  assert.deepEqual(keyCommand({ key: "Escape", inField: true }), { type: "release" });
});

test("arrows move the selection and wrap", () => {
  assert.deepEqual(keyCommand({ key: "ArrowDown" }), { type: "move", by: 1 });
  assert.equal(moveSelection(2, 1, 3), 0);
  assert.equal(moveSelection(0, -1, 3), 2);
  assert.equal(moveSelection(0, 1, 0), 0);
});

test("tomorrow means nine in the morning next day", () => {
  const now = new Date(2026, 11, 1, 21, 0, 0);
  assert.equal(minutesUntilTomorrow(now), 12 * 60);
});
