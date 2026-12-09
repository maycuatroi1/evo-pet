import { normalizeRelayUrl } from "./api.ts";

export const PAIRING_SCHEME = "evopet";
const CODE = /^[A-Z0-9]{8}$/;

export type PairingTarget = { relay: string; code: string };

export function pairingUri({ relay, code }: PairingTarget): string {
  return `${PAIRING_SCHEME}://pair?relay=${encodeURIComponent(relay)}&code=${encodeURIComponent(code)}`;
}

export function normalizeCode(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

export function parsePairing(raw: string): PairingTarget | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== `${PAIRING_SCHEME}:`) return undefined;
  if (url.hostname !== "pair" && url.pathname.replace(/^\/+/, "") !== "pair") return undefined;
  const relay = url.searchParams.get("relay");
  const code = normalizeCode(url.searchParams.get("code") ?? "");
  if (!relay || !CODE.test(code)) return undefined;
  try {
    return { relay: normalizeRelayUrl(relay), code };
  } catch {
    return undefined;
  }
}

export function isPairingCode(raw: string): boolean {
  return CODE.test(normalizeCode(raw));
}
