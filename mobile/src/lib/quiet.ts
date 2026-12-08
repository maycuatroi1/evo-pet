export type QuietHours = { enabled: boolean; start: string; end: string; days: readonly number[]; allowUrgent: boolean };

export const defaultQuietHours: QuietHours = {
  enabled: false,
  start: "22:00",
  end: "07:00",
  days: [0, 1, 2, 3, 4, 5, 6],
  allowUrgent: true,
};

export function parseClock(hhmm: string): number | undefined {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export function isQuiet(q: QuietHours, at: Date): boolean {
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

export function shouldAlert(q: QuietHours, at: Date, urgent: boolean): boolean {
  return !isQuiet(q, at) || (urgent && q.allowUrgent);
}
