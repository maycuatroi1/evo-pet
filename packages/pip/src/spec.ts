import type { EyeLook, EyeVariant, MouthVariant, PartId } from "./parts.ts";

export const pipMoods = ["allClear", "hasWork", "urgent", "sending", "quiet", "cheer"] as const;
export type PipMood = (typeof pipMoods)[number];

export type LampTone = "calm" | "attention" | "urgent" | "accent" | "idle";

export type Keyframe = {
  offset: number;
  x: number;
  y: number;
  rotate: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
};

export type TrackEasing = "linear" | "ease-in-out" | "ease-out";

export type Track = {
  durationMs: number;
  delayMs: number;
  iterations: number;
  easing: TrackEasing;
  keyframes: Keyframe[];
};

export type MoodSpec = {
  label: string;
  eyes: EyeVariant;
  look: EyeLook;
  mouth: MouthVariant;
  lampTone: LampTone;
  arms: "rest" | "up";
  note: boolean;
  sweat: boolean;
  zzz: boolean;
  plane: boolean;
  sparkles: boolean;
  tracks: Partial<Record<PartId, Track>>;
};

export const STATIC_SIZE_PX = 32;
const URGENT_SHAKE_MS = 3000;

function kf(offset: number, pose: Partial<Omit<Keyframe, "offset">> = {}): Keyframe {
  return { offset, x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1, ...pose };
}

function loop(durationMs: number, keyframes: Keyframe[], easing: TrackEasing = "ease-in-out"): Track {
  return { durationMs, delayMs: 0, iterations: Infinity, easing, keyframes };
}

function swing(durationMs: number, degrees: number): Track {
  return loop(durationMs, [kf(0), kf(0.25, { rotate: degrees }), kf(0.5), kf(0.75, { rotate: -degrees }), kf(1)]);
}

function hop(durationMs: number, height: number): Track {
  return loop(durationMs, [kf(0), kf(0.5, { y: -height }), kf(1)]);
}

function breathe(durationMs: number, amount: number): Track {
  return loop(durationMs, [kf(0), kf(0.5, { scaleX: 1 + amount, scaleY: 1 - amount }), kf(1)]);
}

function glow(durationMs: number): Track {
  return loop(durationMs, [kf(0), kf(0.5, { scaleX: 1.25, scaleY: 1.25 }), kf(1)]);
}

const blink = loop(4200, [kf(0), kf(0.92), kf(0.96, { scaleY: 0.09 }), kf(1)], "linear");
const sway = swing(3200, 7);

const calm = {
  eyes: "open",
  look: [0, 0],
  arms: "rest",
  note: false,
  sweat: false,
  zzz: false,
  plane: false,
  sparkles: false,
} as const satisfies Partial<MoodSpec>;

export const moodSpecs: Record<PipMood, MoodSpec> = {
  allClear: {
    ...calm,
    label: "All clear",
    mouth: "calm",
    lampTone: "calm",
    tracks: { breathe: breathe(3200, 0.025), antenna: sway, glow: glow(2400), eyes: blink },
  },
  hasWork: {
    ...calm,
    label: "Has work",
    look: [2, -2],
    mouth: "small",
    lampTone: "attention",
    note: true,
    tracks: {
      root: hop(1600, 4),
      breathe: breathe(3200, 0.025),
      antenna: sway,
      glow: glow(2400),
      eyes: blink,
      note: loop(1400, [kf(0), kf(0.5, { rotate: 7 }), kf(1)]),
    },
  },
  urgent: {
    ...calm,
    label: "Urgent",
    eyes: "wide",
    mouth: "open",
    lampTone: "urgent",
    sweat: true,
    note: true,
    tracks: {
      shake: { ...swing(320, 3), iterations: Math.round(URGENT_SHAKE_MS / 320) },
      breathe: breathe(1000, 0.03),
      antenna: sway,
      glow: glow(600),
      eyes: loop(500, [kf(0), kf(0.5, { x: 3 }), kf(1)]),
      sweat: loop(1100, [kf(0), kf(0.6, { y: 9.6 }), kf(1, { y: 16, opacity: 0 })], "linear"),
    },
  },
  sending: {
    ...calm,
    label: "Sending",
    eyes: "happy",
    mouth: "grin",
    lampTone: "accent",
    plane: true,
    tracks: {
      root: hop(900, 10),
      breathe: breathe(3200, 0.025),
      antenna: sway,
      glow: glow(2400),
      plane: loop(1400, [kf(0), kf(0.7, { x: 43.4, y: -67.2 }), kf(1, { x: 62, y: -96, opacity: 0 })], "linear"),
    },
  },
  quiet: {
    ...calm,
    label: "Quiet hours",
    eyes: "closed",
    mouth: "sleepy",
    lampTone: "idle",
    zzz: true,
    tracks: {
      breathe: breathe(4600, 0.045),
      antenna: sway,
      glow: glow(4600),
      zzz: loop(2400, [kf(0, { opacity: 0 }), kf(0.3, { y: -3 }), kf(1, { y: -12, opacity: 0 })]),
    },
  },
  cheer: {
    ...calm,
    label: "Cheer",
    eyes: "happy",
    mouth: "cheer",
    lampTone: "calm",
    arms: "up",
    sparkles: true,
    tracks: {
      root: hop(800, 16),
      breathe: breathe(3200, 0.025),
      antenna: sway,
      glow: glow(2400),
      armL: loop(600, [kf(0), kf(0.25, { rotate: 13 }), kf(0.75, { rotate: -13 }), kf(1)]),
      armR: loop(600, [kf(0), kf(0.25, { rotate: -13 }), kf(0.75, { rotate: 13 }), kf(1)]),
      sparkles: loop(900, [kf(0, { opacity: 0 }), kf(0.5), kf(1, { opacity: 0 })]),
    },
  },
};

export type MotionOptions = { reduceMotion?: boolean; size?: number };

export function isStill({ reduceMotion = false, size }: MotionOptions): boolean {
  return reduceMotion || (size !== undefined && size <= STATIC_SIZE_PX);
}

export function resolveTracks(mood: PipMood, options: MotionOptions = {}): Partial<Record<PartId, Track>> {
  return isStill(options) ? {} : moodSpecs[mood].tracks;
}
