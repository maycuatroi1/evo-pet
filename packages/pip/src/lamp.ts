import { colors } from "@evo-pet/tokens";
import type { NoteKind } from "@evo-pet/protocol";
import type { LampTone, PipMood } from "./spec.ts";
import { moodSpecs } from "./spec.ts";

export type LampNote = { kind: NoteKind; urgent?: boolean };

export const lampColors: Record<LampTone, string> = {
  calm: colors.calm,
  attention: colors.attention,
  urgent: colors.urgent,
  accent: colors.accent,
  idle: colors.idle,
};

const KIND_TONE: Record<NoteKind, { rank: number; tone: LampTone }> = {
  decide: { rank: 4, tone: "attention" },
  do: { rank: 3, tone: "accent" },
  step: { rank: 2, tone: "accent" },
  visual: { rank: 1, tone: "idle" },
  fyi: { rank: 0, tone: "calm" },
};
const URGENT_RANK = 10;

export function mostUrgentTone(notes: readonly LampNote[]): LampTone | undefined {
  let best: { rank: number; tone: LampTone } | undefined;
  for (const note of notes) {
    const candidate = note.urgent ? { rank: URGENT_RANK, tone: "urgent" as const } : KIND_TONE[note.kind];
    if (!best || candidate.rank > best.rank) best = candidate;
  }
  return best?.tone;
}

export function lampTone(mood: PipMood, notes: readonly LampNote[] = []): LampTone {
  if (mood === "sending") return moodSpecs.sending.lampTone;
  return mostUrgentTone(notes) ?? moodSpecs[mood].lampTone;
}

export function lampColor(mood: PipMood, notes: readonly LampNote[] = []): string {
  return lampColors[lampTone(mood, notes)];
}

export type MoodContext = {
  notes: readonly LampNote[];
  quietHours?: boolean;
  sending?: boolean;
  cheering?: boolean;
};

export function moodFor({ notes, quietHours, sending, cheering }: MoodContext): PipMood {
  if (cheering) return "cheer";
  if (sending) return "sending";
  if (quietHours) return "quiet";
  if (notes.some((n) => n.urgent)) return "urgent";
  return notes.length > 0 ? "hasWork" : "allClear";
}
