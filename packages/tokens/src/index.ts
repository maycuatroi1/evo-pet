export const palette = {
  ink: "#1F2430",
  paper: "#FFFBF0",
  pip: "#FF9B5E",
  decide: "#FFE27A",
  do: "#BDEBD0",
  fyi: "#E3DEFF",
  step: "#CFE3FF",
  urgent: "#F2701F",
  sending: "#8DB7FF",
  quiet: "#B9C4D2",
  clear: "#7BD88F",
  white: "#FFFFFF",
} as const;

export const colors = {
  paper: palette.paper,
  ink: palette.ink,
  inkSoft: "#3A3F4B",
  inkMuted: "#4A4F5C",
  inkFaint: "#5A5F6B",
  line: "#D3DAE3",
  surface: palette.white,
  settled: "#F4F1E6",
  decideSoft: "#FFF6CC",
  desk: "#EEF1F5",
  accent: palette.sending,
  urgent: palette.urgent,
  attention: palette.decide,
  calm: palette.clear,
  idle: palette.quiet,
  pip: palette.pip,
  note: {
    decide: palette.decide,
    do: palette.do,
    fyi: palette.fyi,
    step: palette.step,
    visual: palette.white,
  },
  noteInk: {
    decide: "#3A3F4B",
    do: "#2F4237",
    fyi: "#3A3F4B",
    step: "#3A4A66",
    visual: "#3A3F4B",
  },
  noteMeta: {
    decide: "#4A4F5C",
    do: "#3E5246",
    fyi: "#4A4F5C",
    step: "#3A4A66",
    visual: "#4A4F5C",
  },
} as const;

export const moods = ["idle", "attentive", "urgent", "happy", "sleepy", "offline"] as const;
export type Mood = (typeof moods)[number];

export const fonts = {
  title: "'Baloo 2', Nunito, system-ui, sans-serif",
  body: "Nunito, system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, monospace",
} as const;

export const border = { width: 2 } as const;
export const shadow = { note: 5, card: 4, small: 3 } as const;
export const tilt = { maxDeg: 1.5 } as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const radius = { note: 14, button: 10, swatch: 10, pill: 999 } as const;
export const fontSize = { caption: 12, body: 14, title: 18, heading: 21, display: 24 } as const;
export const motion = { fastMs: 120, normalMs: 220, undoMs: 5000 } as const;
