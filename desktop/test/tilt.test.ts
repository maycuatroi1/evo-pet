import assert from "node:assert/strict";
import { test } from "node:test";
import { tilt } from "@evo-pet/tokens";
import { noteTilt } from "../src/model/tilt.ts";

test("a note tilts the same way every time, within the design's range", () => {
  const keys = Array.from({ length: 200 }, (_, i) => `note-${i}`);
  for (const key of keys) {
    const deg = noteTilt(key);
    assert.ok(Math.abs(deg) <= tilt.maxDeg, `${key} tilts ${deg}`);
    assert.equal(noteTilt(key), deg);
  }
  const seen = new Set(keys.map(noteTilt));
  assert.ok(seen.size >= 4);
  assert.ok(seen.has(tilt.maxDeg) && seen.has(-tilt.maxDeg));
});
