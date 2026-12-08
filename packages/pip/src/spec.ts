import type { PartId, EyeVariant, MouthVariant } from "./parts.ts";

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
  mouth: MouthVariant;
  lampTone: LampTone;
  lampOpacity: number;
  sparkles: boolean;
  letter: boolean;
  tracks: Partial<Record<PartId, Track>>;
};

export const STATIC_SIZE_PX = 32;

function kf(offset: number, pose: Partial<Omit<Keyframe, "offset">> = {}): Keyframe {
  return { offset, x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1, ...pose };
}

function loop(durationMs: number, keyframes: Keyframe[], easing: TrackEasing = "ease-in-out"): Track {
  return { durationMs, delayMs: 0, iterations: Infinity, easing, keyframes };
}

function swing(durationMs: number, degrees: number): Track {
  return loop(durationMs, [kf(0), kf(0.25, { rotate: degrees }), kf(0.5), kf(0.75, { rotate: -degrees }), kf(1)]);
}

function pulse(durationMs: number, lo: number, hi: number, scale: number): Track {
  return loop(durationMs, [
    kf(0, { opacity: lo }),
    kf(0.5, { opacity: hi, scaleX: scale, scaleY: scale }),
    kf(1, { opacity: lo }),
  ]);
}

export const moodSpecs: Record<PipMood, MoodSpec> = {
  allClear: {
    label: "All clear",
    eyes: "open",
    mouth: "smile",
    lampTone: "calm",
    lampOpacity: 0.85,
    sparkles: false,
    letter: false,
    tracks: {
      root: loop(4200, [kf(0), kf(0.5, { scaleX: 0.985, scaleY: 1.03 }), kf(1)]),
      antenna: swing(5200, 3),
      glow: pulse(3200, 0.35, 0.8, 1.1),
    },
  },
  hasWork: {
    label: "Has work",
    eyes: "open",
    mouth: "small",
    lampTone: "attention",
    lampOpacity: 1,
    sparkles: false,
    letter: false,
    tracks: {
      root: loop(1600, [kf(0), kf(0.5, { y: -3 }), kf(1)]),
      earL: loop(2400, [kf(0), kf(0.2, { rotate: -9 }), kf(0.4), kf(1)]),
      earR: loop(2400, [kf(0), kf(0.2, { rotate: 9 }), kf(0.4), kf(1)]),
      antenna: swing(1400, 6),
      eyes: loop(3000, [kf(0), kf(0.3, { x: -2 }), kf(0.6, { x: 2 }), kf(1)]),
      glow: pulse(1400, 0.45, 1, 1.25),
    },
  },
  urgent: {
    label: "Urgent",
    eyes: "wide",
    mouth: "open",
    lampTone: "urgent",
    lampOpacity: 1,
    sparkles: false,
    letter: false,
    tracks: {
      root: loop(
        700,
        [kf(0), kf(0.35, { y: -8, scaleX: 0.97, scaleY: 1.04 }), kf(0.6, { rotate: -2 }), kf(0.8, { rotate: 2 }), kf(1)],
        "ease-out",
      ),
      shadow: loop(700, [kf(0), kf(0.35, { scaleX: 0.8, scaleY: 0.8, opacity: 0.6 }), kf(1)], "ease-out"),
      earL: swing(360, 10),
      earR: swing(360, -10),
      antenna: swing(360, 10),
      glow: pulse(700, 0.9, 0.3, 1.5),
    },
  },
  sending: {
    label: "Sending",
    eyes: "open",
    mouth: "small",
    lampTone: "accent",
    lampOpacity: 1,
    sparkles: false,
    letter: true,
    tracks: {
      root: loop(1200, [kf(0), kf(0.2, { scaleX: 1.03, scaleY: 0.94 }), kf(0.45, { scaleX: 0.98, scaleY: 1.06 }), kf(1)]),
      pocket: loop(1200, [kf(0), kf(0.2, { scaleX: 1.08, scaleY: 1.08 }), kf(0.6), kf(1)]),
      letter: loop(
        1200,
        [kf(0, { opacity: 0 }), kf(0.2, { opacity: 1 }), kf(0.8, { y: -30, opacity: 0.9 }), kf(1, { y: -36, opacity: 0 })],
        "ease-out",
      ),
      earL: loop(1200, [kf(0), kf(0.4, { rotate: -12 }), kf(0.7, { rotate: 3 }), kf(1)]),
      earR: loop(1200, [kf(0), kf(0.4, { rotate: 12 }), kf(0.7, { rotate: -3 }), kf(1)]),
      glow: loop(600, [kf(0, { opacity: 1 }), kf(0.5, { opacity: 0.3 }), kf(1, { opacity: 1 })], "linear"),
    },
  },
  quiet: {
    label: "Quiet hours",
    eyes: "closed",
    mouth: "flat",
    lampTone: "idle",
    lampOpacity: 0.45,
    sparkles: false,
    letter: false,
    tracks: {
      root: loop(6000, [kf(0), kf(0.5, { scaleX: 0.99, scaleY: 1.02 }), kf(1)]),
      glow: pulse(6000, 0.15, 0.35, 1.05),
    },
  },
  cheer: {
    label: "Cheer",
    eyes: "happy",
    mouth: "grin",
    lampTone: "calm",
    lampOpacity: 1,
    sparkles: true,
    letter: false,
    tracks: {
      root: { ...loop(700, [kf(0), kf(0.2, { scaleX: 1.05, scaleY: 0.92 }), kf(0.55, { y: -14, scaleX: 0.96, scaleY: 1.06 }), kf(1)], "ease-out"), iterations: 3 },
      shadow: { ...loop(700, [kf(0), kf(0.55, { scaleX: 0.7, scaleY: 0.7, opacity: 0.5 }), kf(1)], "ease-out"), iterations: 3 },
      earL: { ...swing(700, -12), iterations: 3 },
      earR: { ...swing(700, 12), iterations: 3 },
      antenna: { ...swing(700, 12), iterations: 3 },
      sparkles: {
        ...loop(700, [kf(0, { opacity: 0, scaleX: 0.4, scaleY: 0.4 }), kf(0.5, { opacity: 1, scaleX: 1.2, scaleY: 1.2 }), kf(1, { opacity: 0, scaleX: 0.4, scaleY: 0.4 })]),
        iterations: 3,
      },
      glow: { ...pulse(700, 0.6, 1, 1.4), iterations: 3 },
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
