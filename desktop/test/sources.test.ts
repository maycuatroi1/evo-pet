import assert from "node:assert/strict";
import { test } from "node:test";
import { isHubSource, mcpConfig, shellExports, webhookUrl } from "../src/model/sources.ts";

test("a hub source is told apart by its webhook", () => {
  assert.ok(isHubSource({ inbound_url: "https://hub.example.com/v1/hooks/evo-pet/webhook/s1" }));
  assert.ok(!isHubSource({ inbound_url: "https://ci.example.com/hook" }));
  assert.ok(!isHubSource({ inbound_url: null }));
});

test("snippets point a CLI and an MCP client at the relay", () => {
  assert.equal(webhookUrl("https://relay.example.com/"), "https://relay.example.com/v1/notes");
  assert.equal(shellExports("https://relay.example.com", "evp_c_x"), "export EVO_PET_URL=https://relay.example.com\nexport EVO_PET_TOKEN=evp_c_x");
  assert.deepEqual(JSON.parse(mcpConfig("https://relay.example.com", "evp_c_x")), {
    mcpServers: { "evo-pet": { command: "evo-pet", args: ["mcp"], env: { EVO_PET_URL: "https://relay.example.com", EVO_PET_TOKEN: "evp_c_x" } } },
  });
});
