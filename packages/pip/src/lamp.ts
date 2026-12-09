import { colors, palette } from "@evo-pet/tokens";
import type { NoteKind } from "@evo-pet/protocol";
import type { LampTone, PipMood } from "./spec.ts";
import { moodSpecs } from "./spec.ts";

export type LampNote = { kind: NoteKind; urgent?: boolean };

export const lampColors: Record<LampTone, string> = {
  calm: palette.clear,
  attention: palette.decide,
  urgent: palette.urgent,
  accent: palette.sending,
  idle: palette.quiet,
};

const KIND_TONE: Record<NoteKind, { rank: number; tone: LampTone }> = {
  decide: { rank: 4, tone: "attention" },
  do: { rank: 3, tone: "attention" },
  step: { rank: 2, tone: "accent" },
  visual: { rank: 1, tone: "accent" },
  fyi: { rank: 0, tone: "attention" },
};
const URGENT_RANK = 10;

const rankOf = (note: LampNote) => (note.urgent ? URGENT_RANK : KIND_TONE[note.kind].rank);

export function mostUrgentNote<N extends LampNote>(notes: readonly N[]): N | undefined {
  let best: N | undefined;
  for (const note of notes) if (!best || rankOf(note) > rankOf(best)) best = note;
  return best;
}

export function mostUrgentTone(notes: readonly LampNote[]): LampTone | undefined {
  const note = mostUrgentNote(notes);
  if (!note) return undefined;
  return note.urgent ? "urgent" : KIND_TONE[note.kind].tone;
}

export function pocketColor(notes: readonly LampNote[]): string {
  const note = notes[0];
  return note ? colors.note[note.kind] : colors.note.decide;
}

export function lampTone(mood: PipMood, notes: readonly LampNote[] = []): LampTone {
  if (mood === "sending") return moodSpecs.sending.lampTone;
  if (mood === "quiet") return notes.some((n) => n.urgent) ? "urgent" : moodSpecs.quiet.lampTone;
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
