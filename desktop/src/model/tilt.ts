import { tilt } from "@evo-pet/tokens";

const STEPS = 6;

export function noteTilt(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  const step = (hash >>> 0) % STEPS;
  return Number((((step / (STEPS - 1)) * 2 - 1) * tilt.maxDeg).toFixed(2));
}
