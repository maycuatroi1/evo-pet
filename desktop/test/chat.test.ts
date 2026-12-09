import assert from "node:assert/strict";
import { test } from "node:test";
import { chatFor, insertMention, mentionQuery, mentionsMe, parseMessage, splitQuestion } from "../src/model/chat.ts";
import type { ChatSummary } from "../src/model/types.ts";
import { note } from "./fixtures.ts";
import { pairingUri } from "../src/model/pairing.ts";

test("trailing [[label]] tokens become choice buttons", () => {
  const parsed = parseMessage("Ship it?\n[[Yes]] [[Not yet]]");
  assert.deepEqual(parsed.choices, ["Yes", "Not yet"]);
  assert.deepEqual(parsed.segments, [{ type: "text", text: "Ship it?" }]);
});

test("mentions, links and files are segments", () => {
  const parsed = parseMessage("@an see https://example.com/r/report.pdf and [run](https://example.com/run/1)", ["an"]);
  assert.deepEqual(
    parsed.segments.map((s) => s.type),
    ["mention", "text", "file", "text", "link"],
  );
  assert.equal(mentionsMe("hi @AN", ["an"]), true);
  assert.equal(mentionsMe("mail an@example.com", ["an"]), false);
});

test("the composer completes a mention at the cursor", () => {
  assert.equal(mentionQuery("hi @a", 5), "a");
  assert.deepEqual(insertMention("hi @a", 5, "anna"), { text: "hi @anna ", cursor: 9 });
});

test("the Devices QR carries the same URI as the phone expects", () => {
  assert.equal(
    pairingUri({ relay: "https://relay.example.com/pet", code: "AB12CD34" }),
    "evopet://pair?relay=https%3A%2F%2Frelay.example.com%2Fpet&code=AB12CD34",
  );
});

test("a question card takes the last line above the choices as its title", () => {
  assert.deepEqual(splitQuestion("Lucide is in.\nOpen a PR on acme-app?\n[[Open PR]] [[Not yet]]"), {
    lead: "Lucide is in.",
    title: "Open a PR on acme-app?",
    choices: ["Open PR", "Not yet"],
  });
  assert.deepEqual(splitQuestion("Ship it?\n\n[[Yes]]"), { lead: "", title: "Ship it?", choices: ["Yes"] });
  assert.equal(splitQuestion("No choices here"), undefined);
});

test("C opens the newest chat of the note's source, or the chat window", () => {
  const chat = (id: string, source: string, at: string): ChatSummary => ({
    id,
    source: { id: source, name: source },
    last: { id: `m-${id}`, chat: id, from: "source", text: "hi", sent_at: at },
  });
  const chats = [chat("old", "ci", "2026-12-01T09:00:00Z"), chat("new", "ci", "2026-12-01T10:00:00Z"), chat("other", "hub", "2026-12-01T11:00:00Z")];
  assert.equal(chatFor(chats, note("a", "do", { source: "ci" })), "new");
  assert.equal(chatFor(chats, note("b", "do", { source: "grafana" })), undefined);
  assert.equal(chatFor(chats, note("c", "do")), undefined);
  assert.equal(chatFor(chats, undefined), undefined);
});
