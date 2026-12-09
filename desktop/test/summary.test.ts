import assert from "node:assert/strict";
import { test } from "node:test";
import { bubbleText, headline, nextClock, quietUntilActive, stepAt } from "../src/model/summary.ts";
import { note } from "./fixtures.ts";

test("decide, do and urgent notes need you; fyi, step and visual do not", () => {
  const open = [note("a", "decide"), note("b", "do"), note("c", "fyi", { urgent: true }), note("d", "step"), note("e", "visual"), note("f", "fyi")];
  assert.deepEqual(headline(open), { needed: 3, urgent: 1, text: "3 need you", detail: "1 urgent" });
  assert.equal(bubbleText(open), "3 need you, 1 urgent");
  assert.equal(bubbleText([note("a", "do")]), "1 needs you");
});

test("with nothing to answer, the bubble follows a running step", () => {
  const run = note("run", "step");
  run.note.title = "Deploy hub without downtime";
  run.note.steps = [
    { id: "1", label: "a", status: "done" },
    { id: "2", label: "b", status: "done" },
    { id: "3", label: "c", status: "running" },
    { id: "4", label: "d" },
  ];
  assert.deepEqual(stepAt(run), { index: 3, total: 4 });
  assert.equal(bubbleText([run, note("f", "fyi")]), "Deploy at step 3 of 4");
  assert.equal(bubbleText([note("f", "fyi")]), undefined);
});

test("quiet until the next 7:00, today or tomorrow", () => {
  const evening = new Date(2026, 11, 9, 21, 30);
  assert.equal(nextClock("07:00", evening)?.getTime(), new Date(2026, 11, 10, 7, 0).getTime());
  const dawn = new Date(2026, 11, 9, 5, 0);
  assert.equal(nextClock("07:00", dawn)?.getTime(), new Date(2026, 11, 9, 7, 0).getTime());
  assert.equal(nextClock("7am", dawn), undefined);
  assert.equal(quietUntilActive(new Date(dawn.getTime() + 60_000).toISOString(), dawn.getTime()), true);
  assert.equal(quietUntilActive(null, dawn.getTime()), false);
});
