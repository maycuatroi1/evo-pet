export const colors = {
  paper: "#fffdf7",
  ink: "#1f2430",
  inkMuted: "#6b7280",
  line: "#e6e1d3",
  accent: "#4f7cff",
  urgent: "#e5484d",
  attention: "#f5a524",
  calm: "#30a46c",
  idle: "#9aa3b2",
  note: {
    decide: "#fff1b8",
    do: "#d9f0ff",
    fyi: "#ece7ff",
    step: "#dff5e3",
    visual: "#ffe3ec",
  },
} as const;

export const moods = ["idle", "attentive", "urgent", "happy", "sleepy", "offline"] as const;
export type Mood = (typeof moods)[number];

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const radius = { note: 10, button: 8, pill: 999 } as const;
export const fontSize = { caption: 11, body: 13, title: 15, heading: 18 } as const;
export const motion = { fastMs: 120, normalMs: 220, undoMs: 5000 } as const;
