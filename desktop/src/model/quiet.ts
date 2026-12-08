import type { QuietHours, Snapshot } from "./types.ts";

export type QuietGate = "all" | "urgent" | "none";

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export const defaultQuietHours: QuietHours = {
  enabled: false,
  start: "22:00",
  end: "07:00",
  days: [0, 1, 2, 3, 4, 5, 6],
  allowUrgent: true,
  followFocus: true,
};

export function parseClock(hhmm: string): number | undefined {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export function inSchedule(q: QuietHours, at: Date): boolean {
  if (!q.enabled) return false;
  const start = parseClock(q.start);
  const end = parseClock(q.end);
  if (start === undefined || end === undefined || start === end) return false;
  const minute = at.getHours() * 60 + at.getMinutes();
  const day = at.getDay();
  if (start < end) return q.days.includes(day) && minute >= start && minute < end;
  if (minute >= start) return q.days.includes(day);
  return minute < end && q.days.includes((day + 6) % 7);
}

export function quietGate(snapshot: Pick<Snapshot, "quiet" | "settings"> | undefined): QuietGate {
  if (!snapshot?.quiet.active) return "all";
  return snapshot.settings.quietHours.allowUrgent ? "urgent" : "none";
}

export function toggleDay(days: readonly number[], day: number): number[] {
  return days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
}
