import assert from "node:assert/strict";
import { test } from "node:test";
import { insertMention, mentionQuery, mentionsMe, parseMessage, splitQuestion } from "../src/model/chat.ts";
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
