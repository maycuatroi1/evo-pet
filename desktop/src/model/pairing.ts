export const PAIRING_SCHEME = "evopet";

export type PairingTarget = { relay: string; code: string };

export function pairingUri({ relay, code }: PairingTarget): string {
  return `${PAIRING_SCHEME}://pair?relay=${encodeURIComponent(relay)}&code=${encodeURIComponent(code)}`;
}

export function isCliToken(value: string): boolean {
  return value.trim().startsWith("evp_c_");
}
