import type { Source } from "./types.ts";

export const HUB_WEBHOOK_PATH = "/v1/hooks/evo-pet/webhook/";

export function isHubSource(source: Pick<Source, "inbound_url">): boolean {
  return (source.inbound_url ?? "").includes(HUB_WEBHOOK_PATH);
}

export function webhookUrl(relayUrl: string): string {
  return `${relayUrl.replace(/\/+$/, "")}/v1/notes`;
}

export function shellExports(relayUrl: string, token: string): string {
  return `export EVO_PET_URL=${relayUrl}\nexport EVO_PET_TOKEN=${token}`;
}

export function mcpConfig(relayUrl: string, token: string): string {
  return JSON.stringify({
    mcpServers: { "evo-pet": { command: "evo-pet", args: ["mcp"], env: { EVO_PET_URL: relayUrl, EVO_PET_TOKEN: token } } },
  });
}
