import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultQuietHours, inSchedule, quietGate, toggleDay } from "../src/model/quiet.ts";
import { settings, snapshot } from "./fixtures.ts";

const at = (day: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(2026, 11, 6 + day, h, m);
};

test("an overnight window belongs to the day it starts", () => {
  const q = { ...defaultQuietHours, enabled: true, days: [5] };
  assert.equal(inSchedule(q, at(5, "23:00")), true);
  assert.equal(inSchedule(q, at(6, "06:00")), true);
  assert.equal(inSchedule(q, at(6, "23:00")), false);
  assert.equal(inSchedule(q, at(5, "12:00")), false);
});

test("the gate follows the relay's quiet state and the urgent rule", () => {
  assert.equal(quietGate(snapshot([])), "all");
  const quiet = { active: true, schedule: true, focus: null };
  assert.equal(quietGate(snapshot([], { quiet })), "urgent");
  const strict = { ...settings, quietHours: { ...settings.quietHours, allowUrgent: false } };
  assert.equal(quietGate(snapshot([], { quiet, settings: strict })), "none");
});

test("days toggle in order", () => {
  assert.deepEqual(toggleDay([1, 5], 3), [1, 3, 5]);
  assert.deepEqual(toggleDay([1, 3, 5], 3), [1, 5]);
});
