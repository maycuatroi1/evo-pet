const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function ago(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = Math.max(0, now - t);
  if (d < MINUTE) return "now";
  if (d < HOUR) return `${Math.floor(d / MINUTE)}m`;
  if (d < DAY) return `${Math.floor(d / HOUR)}h`;
  return `${Math.floor(d / DAY)}d`;
}

export function dueIn(iso: string, now: number): { text: string; late: boolean } | undefined {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return undefined;
  const d = t - now;
  const span = Math.abs(d);
  const text =
    span < HOUR ? `${Math.max(1, Math.round(span / MINUTE))}m` : span < DAY ? `${Math.round(span / HOUR)}h` : `${Math.round(span / DAY)}d`;
  return d < 0 ? { text: `${text} late`, late: true } : { text: `in ${text}`, late: false };
}

export function minutesUntilTomorrow(now: Date, hour = 9): number {
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(hour, 0, 0, 0);
  return Math.max(1, Math.round((next.getTime() - now.getTime()) / MINUTE));
}

export const SNOOZES: { label: string; minutes: (now: Date) => number }[] = [
  { label: "15 min", minutes: () => 15 },
  { label: "1 hour", minutes: () => 60 },
  { label: "Tomorrow", minutes: (now) => minutesUntilTomorrow(now) },
];

export const KEY_SNOOZE_MINUTES = 30;
