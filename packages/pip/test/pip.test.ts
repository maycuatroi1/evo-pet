import assert from "node:assert/strict";
import { test } from "node:test";
import { colors, palette } from "@evo-pet/tokens";
import {
  PIP_ASPECT,
  STATIC_SIZE_PX,
  buildScene,
  lampColor,
  lampColors,
  moodFor,
  moodSpecs,
  partIds,
  pipHeight,
  pipMoods,
  resolveTracks,
  type SceneNode,
} from "../src/index.ts";

function parts(nodes: SceneNode[]): string[] {
  return nodes.flatMap((n) => [...(n.part ? [n.part] : []), ...parts(n.children ?? [])]);
}

function find(nodes: SceneNode[], part: string): SceneNode | undefined {
  for (const n of nodes) {
    if (n.part === part) return n;
    const hit = find(n.children ?? [], part);
    if (hit) return hit;
  }
  return undefined;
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

test("lamp stays grey in quiet hours unless a note is urgent", () => {
  assert.equal(lampColor("quiet", [{ kind: "decide" }]), lampColors.idle);
  assert.equal(lampColor("quiet", [{ kind: "do", urgent: true }]), lampColors.urgent);
  assert.equal(lampColor("hasWork", [{ kind: "step" }]), palette.sending);
});

test("an explicit light overrides the lamp", () => {
  const glow = find(buildScene({ mood: "allClear", light: palette.quiet }), "glow");
  assert.equal(glow?.shapes?.[0]?.fill, palette.quiet);
  assert.equal(find(buildScene({ mood: "allClear" }), "glow")?.shapes?.[0]?.fill, lampColors.calm);
});

test("the pocket holds the top note in its kind's colour", () => {
  const holding = JSON.stringify(buildScene({ mood: "hasWork", notes: [{ kind: "do" }, { kind: "decide" }] }));
  assert.ok(holding.includes(colors.note.do));
  assert.ok(parts(buildScene({ mood: "hasWork" })).includes("note"));
  assert.ok(!parts(buildScene({ mood: "allClear" })).includes("note"));
});

test("Pip is the orange mochi with an ink outline", () => {
  const scene = JSON.stringify(buildScene({ mood: "allClear" }));
  assert.ok(scene.includes(palette.pip));
  assert.ok(scene.includes(palette.ink));
  assert.equal(pipHeight(160), 180);
  assert.equal(PIP_ASPECT, 180 / 160);
});

test("urgent shakes for about three seconds, then holds still", () => {
  const shake = moodSpecs.urgent.tracks.shake!;
  const total = shake.durationMs * shake.iterations;
  assert.ok(Number.isFinite(total) && total >= 2500 && total <= 3500, `${total}`);
});
