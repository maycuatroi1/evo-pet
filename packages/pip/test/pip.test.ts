import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STATIC_SIZE_PX,
  buildScene,
  lampColor,
  lampColors,
  moodFor,
  moodSpecs,
  partIds,
  pipMoods,
  resolveTracks,
  type SceneNode,
} from "../src/index.ts";

function parts(nodes: SceneNode[]): string[] {
  return nodes.flatMap((n) => [...(n.part ? [n.part] : []), ...parts(n.children ?? [])]);
}

test("six moods come from one spec", () => {
  assert.deepEqual(
    pipMoods.map((m) => moodSpecs[m].label),
    ["All clear", "Has work", "Urgent", "Sending", "Quiet hours", "Cheer"],
  );
});

test("every track targets a part the scene draws and has ordered keyframes", () => {
  for (const mood of pipMoods) {
    const drawn = new Set(parts(buildScene({ mood })));
    for (const [part, track] of Object.entries(moodSpecs[mood].tracks)) {
      assert.ok(partIds.includes(part as never), `${mood}: unknown part ${part}`);
      assert.ok(drawn.has(part as never), `${mood}: ${part} is not drawn`);
      const offsets = track.keyframes.map((k) => k.offset);
      assert.equal(offsets[0], 0);
      assert.equal(offsets.at(-1), 1);
      assert.deepEqual(offsets, [...offsets].sort((a, b) => a - b));
      const rest = track.keyframes.at(-1)!;
      if (rest.opacity === 0) continue;
      assert.deepEqual([rest.x, rest.y, rest.rotate, rest.scaleX, rest.scaleY], [0, 0, 0, 1, 1], `${mood}.${part} ends off rest`);
    }
  }
});

test("reduce motion and icon size stand still but keep face and lamp", () => {
  for (const mood of pipMoods) {
    assert.deepEqual(resolveTracks(mood, { reduceMotion: true }), {});
    assert.deepEqual(resolveTracks(mood, { size: STATIC_SIZE_PX }), {});
    assert.notDeepEqual(resolveTracks(mood, { size: STATIC_SIZE_PX + 1 }), {});
  }
  const still = JSON.stringify(buildScene({ mood: "urgent", notes: [{ kind: "do", urgent: true }] }));
  assert.ok(still.includes(lampColors.urgent));
  assert.notEqual(JSON.stringify(buildScene({ mood: "quiet" })), JSON.stringify(buildScene({ mood: "cheer" })));
});

test("lamp takes the color of the most urgent note", () => {
  assert.equal(lampColor("hasWork", [{ kind: "fyi" }, { kind: "decide" }]), lampColors.attention);
  assert.equal(lampColor("hasWork", [{ kind: "decide" }, { kind: "fyi", urgent: true }]), lampColors.urgent);
  assert.equal(lampColor("allClear", []), lampColors.calm);
  assert.equal(lampColor("sending", [{ kind: "fyi", urgent: true }]), lampColors.accent);
});

test("mood follows state in priority order", () => {
  assert.equal(moodFor({ notes: [] }), "allClear");
  assert.equal(moodFor({ notes: [{ kind: "do" }] }), "hasWork");
  assert.equal(moodFor({ notes: [{ kind: "do", urgent: true }] }), "urgent");
  assert.equal(moodFor({ notes: [{ kind: "do", urgent: true }], quietHours: true }), "quiet");
  assert.equal(moodFor({ notes: [], quietHours: true, sending: true }), "sending");
  assert.equal(moodFor({ notes: [], sending: true, cheering: true }), "cheer");
});
