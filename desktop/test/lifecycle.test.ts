import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NOTICE_MS,
  SENT_MS,
  UNDO_MS,
  dueCommits,
  initialLife,
  isCheering,
  phaseOf,
  reduceLife,
  settlingNotes,
  type Intent,
  type Life,
} from "../src/model/lifecycle.ts";
import type { NoteView, Snapshot } from "../src/model/types.ts";
import { note, snapshot } from "./fixtures.ts";

const yes: Intent = { kind: "answer", option: "yes", label: "Yes" };

function primed(notes: NoteView[]): Life {
  return reduceLife(initialLife, { type: "snapshot", prev: [], next: snapshot(notes), now: 0 });
}

function step(life: Life, prev: NoteView[], next: Snapshot, now: number): Life {
  return reduceLife(life, { type: "snapshot", prev, next, now });
}

test("a choice waits five seconds for undo before it commits", () => {
  const open = [note("k", "decide")];
  let life = reduceLife(primed(open), { type: "choose", key: "k", intent: yes, now: 1000 });
  assert.equal(UNDO_MS, 5000);
  assert.equal(phaseOf("k", life, snapshot(open)).kind, "undo");
  assert.deepEqual(dueCommits(life, 1000 + UNDO_MS - 1), []);
  assert.equal(dueCommits(life, 1000 + UNDO_MS)[0]?.key, "k");
  life = reduceLife(life, { type: "commit", key: "k" });
  assert.equal(phaseOf("k", life, snapshot(open)).kind, "sending");
});

test("undo drops the choice", () => {
  const open = [note("k", "decide")];
  let life = reduceLife(primed(open), { type: "choose", key: "k", intent: yes, now: 0 });
  life = reduceLife(life, { type: "undo", key: "k" });
  assert.equal(phaseOf("k", life, snapshot(open)).kind, "open");
  assert.deepEqual(dueCommits(life, UNDO_MS * 2), []);
});

test("an action waits in the queue while offline", () => {
  const open = [note("k", "do")];
  const offline = snapshot(open, {
    connection: "offline",
    outbox: [{ id: 1, key: "k", queuedAt: "2026-12-01T10:00:00Z", action: "done" }],
  });
  const phase = phaseOf("k", primed(open), offline);
  assert.equal(phase.kind, "queued");
});

test("my answer settles as sent, flies to Pip and cheers", () => {
  const before = [note("k", "decide")];
  let life = reduceLife(primed(before), { type: "choose", key: "k", intent: yes, now: 0 });
  life = reduceLife(life, { type: "commit", key: "k" });
  const after = [note("k", "decide", { state: "answered" })];
  life = step(life, before, snapshot(after, { answeredHere: ["k"] }), 6000);
  const phase = phaseOf("k", life, snapshot(after));
  assert.equal(phase.kind === "transient" && phase.transient.kind, "sent");
  assert.ok(isCheering(life, 6100));
  assert.deepEqual(settlingNotes(life, []).map((n) => n.note.key), ["k"]);
  life = reduceLife(life, { type: "tick", now: 6000 + SENT_MS });
  assert.equal(phaseOf("k", life, snapshot(after)).kind, "open");
});

test("an answer from another device shows as answered elsewhere", () => {
  const before = [note("k", "decide")];
  const life = step(primed(before), before, snapshot([note("k", "decide", { state: "answered" })]), 10);
  const t = life.transients.k;
  assert.equal(t?.kind, "elsewhere");
  assert.equal(t?.until, 10 + NOTICE_MS);
});

test("an answer elsewhere cancels a pending choice", () => {
  const before = [note("k", "decide")];
  let life = reduceLife(primed(before), { type: "choose", key: "k", intent: yes, now: 0 });
  life = step(life, before, snapshot([note("k", "decide", { state: "answered" })]), 100);
  assert.equal(life.transients.k?.kind, "elsewhere");
  assert.deepEqual(dueCommits(life, UNDO_MS * 2), []);
});

test("a note closed by the hub says so", () => {
  const before = [note("k", "do")];
  const closed = { ...note("k", "do", { state: "closed" }), closed: { reason: "hub", text: "Run cancelled" } };
  const life = step(primed(before), before, snapshot([closed]), 0);
  assert.equal(life.transients.k?.kind, "closed");
  assert.equal(life.transients.k?.text, "Run cancelled");
});

test("a conflict on send reads as answered elsewhere and other rejections as not sent", () => {
  const open = [note("a", "decide"), note("b", "do")];
  const life = step(
    primed(open),
    open,
    snapshot(open, {
      rejections: [
        { id: 1, key: "a", action: "answer", status: 409 },
        { id: 2, key: "b", action: "done", status: 422 },
      ],
    }),
    0,
  );
  assert.equal(life.transients.a?.kind, "elsewhere");
  assert.equal(life.transients.b?.kind, "failed");
  const again = step(life, open, snapshot(open, { rejections: [{ id: 1, key: "a", action: "answer", status: 409 }] }), 1);
  assert.equal(again.transients, life.transients);
});

test("the first snapshot raises no notices", () => {
  const life = reduceLife(initialLife, {
    type: "snapshot",
    prev: [note("k", "do")],
    next: snapshot([note("k", "do", { state: "done" })], { rejections: [{ id: 3, key: "k", action: "done", status: 500 }] }),
    now: 0,
  });
  assert.deepEqual(life.transients, {});
  assert.deepEqual(life.seenRejections, [3]);
});

test("a sent notice keeps the label of the choice", () => {
  const before = [note("k", "decide")];
  let life = reduceLife(primed(before), { type: "choose", key: "k", intent: yes, now: 0 });
  life = reduceLife(life, { type: "commit", key: "k" });
  const after = [note("k", "decide", { state: "answered" })];
  life = step(life, before, snapshot(after, { answeredHere: ["k"] }), 6000);
  assert.equal(life.transients.k?.label, "Yes");
});

test("dismiss clears a settled notice before it times out", () => {
  const before = [note("k", "decide")];
  let life = step(primed(before), before, snapshot([note("k", "decide", { state: "answered" })]), 10);
  assert.equal(life.transients.k?.kind, "elsewhere");
  life = reduceLife(life, { type: "dismiss", key: "k" });
  assert.equal(life.transients.k, undefined);
});
