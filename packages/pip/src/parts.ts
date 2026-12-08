export const VIEW_BOX = 120;

export const partIds = [
  "shadow",
  "root",
  "earL",
  "earR",
  "antenna",
  "glow",
  "body",
  "pocket",
  "eyes",
  "sparkles",
  "letter",
] as const;
export type PartId = (typeof partIds)[number];

export const partOrigin: Record<PartId, readonly [number, number]> = {
  shadow: [60, 110],
  root: [60, 106],
  earL: [40, 46],
  earR: [80, 46],
  antenna: [60, 36],
  glow: [64, 12],
  body: [60, 106],
  pocket: [60, 96],
  eyes: [60, 70],
  sparkles: [60, 60],
  letter: [60, 92],
};

export type Shape =
  | { kind: "path"; d: string; fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; fill?: string; opacity?: number }
  | { kind: "circle"; cx: number; cy: number; r: number; fill?: string; opacity?: number };

export const pipPalette = {
  body: "#fff4e0",
  bodyEdge: "#f0d9b0",
  pocket: "#ffe6bd",
  ear: "#ffe9c7",
  earInner: "#ffc9c9",
  cheek: "#ff9eb0",
  ink: "#1f2430",
  highlight: "#ffffff",
  stem: "#7bb26a",
  letter: "#ffffff",
  letterEdge: "#c9b98f",
  sparkle: "#ffd24a",
  shadow: "#1f2430",
} as const;

const RIGHT_EYE_DX = 28;

export const earShapes = {
  earL: [
    { kind: "path", d: "M34 48 C25 33 27 19 38 17 C47 21 49 34 47 45 Z", fill: pipPalette.ear, stroke: pipPalette.bodyEdge, strokeWidth: 1.5 },
    { kind: "path", d: "M36 40 C32 31 33 25 38 23 C42 26 43 33 42 39 Z", fill: pipPalette.earInner, opacity: 0.7 },
  ],
  earR: [
    { kind: "path", d: "M86 48 C95 33 93 19 82 17 C73 21 71 34 73 45 Z", fill: pipPalette.ear, stroke: pipPalette.bodyEdge, strokeWidth: 1.5 },
    { kind: "path", d: "M84 40 C88 31 87 25 82 23 C78 26 77 33 78 39 Z", fill: pipPalette.earInner, opacity: 0.7 },
  ],
} satisfies Record<"earL" | "earR", Shape[]>;

export const bodyShapes: Shape[] = [
  {
    kind: "path",
    d: "M60 34 C86 34 100 54 100 78 C100 98 82 106 60 106 C38 106 20 98 20 78 C20 54 34 34 60 34 Z",
    fill: pipPalette.body,
    stroke: pipPalette.bodyEdge,
    strokeWidth: 2,
  },
  { kind: "ellipse", cx: 36, cy: 82, rx: 6, ry: 3.5, fill: pipPalette.cheek, opacity: 0.65 },
  { kind: "ellipse", cx: 84, cy: 82, rx: 6, ry: 3.5, fill: pipPalette.cheek, opacity: 0.65 },
];

export const pocketShapes: Shape[] = [
  {
    kind: "path",
    d: "M46 90 Q60 100 74 90 L72 102 Q60 106 48 102 Z",
    fill: pipPalette.pocket,
    stroke: pipPalette.bodyEdge,
    strokeWidth: 1.5,
  },
];

export const stemShapes: Shape[] = [
  { kind: "path", d: "M60 36 C60 28 62 22 64 17", stroke: pipPalette.stem, strokeWidth: 3, fill: "none" },
  { kind: "path", d: "M64 17 C58 15 56 10 58 7 C63 7 66 11 64 17 Z", fill: pipPalette.stem },
];

export const bulbCenter = { cx: 64, cy: 12 } as const;
export const BULB_RADIUS = 5.5;
export const GLOW_RADIUS = 11;

export const eyeVariants = {
  open: eyePair((dx) => [
    { kind: "ellipse", cx: 46 + dx, cy: 70, rx: 5.5, ry: 7, fill: pipPalette.ink },
    { kind: "circle", cx: 44 + dx, cy: 67, r: 2.2, fill: pipPalette.highlight },
    { kind: "circle", cx: 48 + dx, cy: 73, r: 1.1, fill: pipPalette.highlight },
  ]),
  wide: eyePair((dx) => [
    { kind: "ellipse", cx: 46 + dx, cy: 70, rx: 6.5, ry: 8.5, fill: pipPalette.ink },
    { kind: "circle", cx: 43.8 + dx, cy: 66.5, r: 2.6, fill: pipPalette.highlight },
    { kind: "circle", cx: 48.4 + dx, cy: 73.5, r: 1.3, fill: pipPalette.highlight },
  ]),
  happy: eyePair((dx) => [
    { kind: "path", d: `M${40 + dx} 72 Q${46 + dx} 63 ${52 + dx} 72`, stroke: pipPalette.ink, strokeWidth: 3, fill: "none" },
  ]),
  closed: eyePair((dx) => [
    { kind: "path", d: `M${40 + dx} 70 Q${46 + dx} 75 ${52 + dx} 70`, stroke: pipPalette.ink, strokeWidth: 2.6, fill: "none" },
  ]),
} satisfies Record<string, Shape[]>;
export type EyeVariant = keyof typeof eyeVariants;

export const mouthVariants = {
  smile: [{ kind: "path", d: "M54 82 Q60 88 66 82", stroke: pipPalette.ink, strokeWidth: 2.2, fill: "none" }],
  small: [{ kind: "path", d: "M56 83 Q60 86 64 83", stroke: pipPalette.ink, strokeWidth: 2, fill: "none" }],
  flat: [{ kind: "path", d: "M55 84 L65 84", stroke: pipPalette.ink, strokeWidth: 2.2, fill: "none" }],
  open: [{ kind: "ellipse", cx: 60, cy: 85, rx: 3, ry: 3.5, fill: pipPalette.ink }],
  grin: [{ kind: "path", d: "M52 80 Q60 94 68 80 Z", fill: pipPalette.ink }],
} satisfies Record<string, Shape[]>;
export type MouthVariant = keyof typeof mouthVariants;

export const sparkleShapes: Shape[] = [
  { kind: "path", d: "M20 38 L22 44 L28 46 L22 48 L20 54 L18 48 L12 46 L18 44 Z", fill: pipPalette.sparkle },
  { kind: "path", d: "M102 30 L103.5 34.5 L108 36 L103.5 37.5 L102 42 L100.5 37.5 L96 36 L100.5 34.5 Z", fill: pipPalette.sparkle },
  { kind: "path", d: "M98 92 L99.5 96.5 L104 98 L99.5 99.5 L98 104 L96.5 99.5 L92 98 L96.5 96.5 Z", fill: pipPalette.sparkle },
];

export const letterShapes: Shape[] = [
  { kind: "path", d: "M51 86 H69 V98 H51 Z", fill: pipPalette.letter, stroke: pipPalette.letterEdge, strokeWidth: 1.2 },
  { kind: "path", d: "M51 86 L60 93 L69 86", stroke: pipPalette.letterEdge, strokeWidth: 1.2, fill: "none" },
];

export const shadowShape: Shape = {
  kind: "ellipse",
  cx: 60,
  cy: 111,
  rx: 30,
  ry: 4,
  fill: pipPalette.shadow,
  opacity: 0.12,
};

function eyePair(make: (dx: number) => Shape[]): Shape[] {
  return [...make(0), ...make(RIGHT_EYE_DX)];
}
