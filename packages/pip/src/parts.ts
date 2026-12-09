import { palette } from "@evo-pet/tokens";

export const VIEW_WIDTH = 160;
export const VIEW_HEIGHT = 180;
export const PIP_ASPECT = VIEW_HEIGHT / VIEW_WIDTH;
export const SCENE_ORIGIN = [80, 166] as const;

export function pipHeight(width: number): number {
  return Math.round(width * PIP_ASPECT);
}

export const partIds = [
  "shadow",
  "root",
  "shake",
  "breathe",
  "antenna",
  "glow",
  "armL",
  "armR",
  "note",
  "eyes",
  "sweat",
  "zzz",
  "plane",
  "sparkles",
] as const;
export type PartId = (typeof partIds)[number];

export const partOrigin: Record<PartId, readonly [number, number]> = {
  shadow: [0, 5],
  root: [0, 0],
  shake: [0, -50],
  breathe: [0, 0],
  antenna: [0, -110],
  glow: [2, -147],
  armL: [-46, -66],
  armR: [46, -66],
  note: [0, -28],
  eyes: [0, -66],
  sweat: [48, -96],
  zzz: [50, -120],
  plane: [34, -54],
  sparkles: [0, -90],
};

type Paint = {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  transform?: string;
};

export type Shape =
  | ({ kind: "path"; d: string } & Paint)
  | ({ kind: "ellipse"; cx: number; cy: number; rx: number; ry: number } & Paint)
  | ({ kind: "circle"; cx: number; cy: number; r: number } & Paint)
  | ({ kind: "rect"; x: number; y: number; width: number; height: number; rx: number } & Paint)
  | ({ kind: "text"; x: number; y: number; text: string; fontSize: number } & Paint);

export const pipPalette = {
  ink: palette.ink,
  body: palette.pip,
  earInner: "#FFB49A",
  foot: "#F07A3C",
  shine: "#FFC9A6",
  belly: "#FFD8BC",
  pocket: "#FFEBDB",
  cheek: "#FF6F8B",
  leaf: palette.clear,
  sweat: palette.sending,
  sparkle: palette.decide,
  paper: palette.white,
  paperFold: "#E4E9F0",
  highlight: palette.white,
} as const;

const ink = pipPalette.ink;

export const shadowShape: Shape = { kind: "ellipse", cx: 0, cy: 5, rx: 46, ry: 7, fill: ink, opacity: 0.16 };

export const stemShapes: Shape[] = [
  { kind: "path", d: "M0 -110 C-3 -122 5 -130 2 -140", stroke: ink, strokeWidth: 3 },
  {
    kind: "path",
    d: "M2 -126 C12 -137 25 -133 22 -122 C14 -118 7 -120 2 -126 Z",
    fill: pipPalette.leaf,
    stroke: ink,
    strokeWidth: 2.5,
  },
];

export const LIGHT_CENTER = { cx: 2, cy: -147 } as const;
export const GLOW_RADIUS = 12;
export const LIGHT_RADIUS = 7.5;

export function lightShapes(color: string): Shape[] {
  return [
    { kind: "circle", ...LIGHT_CENTER, r: LIGHT_RADIUS, fill: color, stroke: ink, strokeWidth: 3 },
    { kind: "circle", cx: 0, cy: -149.5, r: 2, fill: pipPalette.highlight },
  ];
}

export function glowShape(color: string): Shape {
  return { kind: "circle", ...LIGHT_CENTER, r: GLOW_RADIUS, fill: color, opacity: 0.35 };
}

export const earShapes: Shape[] = [
  {
    kind: "path",
    d: "M-30 -96 C-46 -104 -50 -124 -36 -124 C-26 -122 -20 -112 -18 -102 Z",
    fill: pipPalette.body,
    stroke: ink,
    strokeWidth: 3.5,
  },
  { kind: "path", d: "M-31 -104 C-38 -110 -40 -118 -35 -118 C-30 -116 -27 -111 -26 -106 Z", fill: pipPalette.earInner },
  {
    kind: "path",
    d: "M30 -96 C46 -104 50 -124 36 -124 C26 -122 20 -112 18 -102 Z",
    fill: pipPalette.body,
    stroke: ink,
    strokeWidth: 3.5,
  },
  { kind: "path", d: "M31 -104 C38 -110 40 -118 35 -118 C30 -116 27 -111 26 -106 Z", fill: pipPalette.earInner },
];

const arm = (cx: number, cy: number, ry: number, angle: number): Shape => ({
  kind: "ellipse",
  cx,
  cy,
  rx: 7.5,
  ry,
  fill: pipPalette.body,
  stroke: ink,
  strokeWidth: 3,
  transform: `rotate(${angle} ${cx} ${cy})`,
});

export const armsRestShapes: Shape[] = [arm(-54, -38, 11.5, 28), arm(54, -38, 11.5, -28)];
export const armUpShapes = { armL: [arm(-58, -86, 12, -24)], armR: [arm(58, -86, 12, 24)] } as const;

export const bodyShapes: Shape[] = [
  {
    kind: "path",
    d: "M-54 -46 C-54 -94 -28 -114 0 -114 C28 -114 54 -94 54 -46 C54 -14 32 0 0 0 C-32 0 -54 -14 -54 -46 Z",
    fill: pipPalette.body,
    stroke: ink,
    strokeWidth: 3.5,
  },
  { kind: "ellipse", cx: -21, cy: -3, rx: 13, ry: 7.5, fill: pipPalette.foot, stroke: ink, strokeWidth: 3 },
  { kind: "ellipse", cx: 21, cy: -3, rx: 13, ry: 7.5, fill: pipPalette.foot, stroke: ink, strokeWidth: 3 },
  { kind: "path", d: "M-40 -82 C-34 -97 -20 -106 -7 -107", stroke: pipPalette.shine, strokeWidth: 5 },
  { kind: "ellipse", cx: 0, cy: -30, rx: 32, ry: 24, fill: pipPalette.belly },
];

export function pocketNoteShapes(color: string): Shape[] {
  const tilt = "rotate(-8 0 -28)";
  return [
    { kind: "rect", x: -11, y: -48, width: 22, height: 20, rx: 2.5, fill: color, stroke: ink, strokeWidth: 2.5, transform: tilt },
    { kind: "path", d: "M-6 -42h12M-6 -37h8", stroke: ink, strokeWidth: 2, transform: tilt },
  ];
}

export const pocketShapes: Shape[] = [
  {
    kind: "path",
    d: "M-22 -30 C-10 -24 10 -24 22 -30 L19 -12 C8 -6 -8 -6 -19 -12 Z",
    fill: pipPalette.pocket,
    stroke: ink,
    strokeWidth: 2.5,
  },
  { kind: "ellipse", cx: -34, cy: -51, rx: 8, ry: 5, fill: pipPalette.cheek, opacity: 0.55 },
  { kind: "ellipse", cx: 34, cy: -51, rx: 8, ry: 5, fill: pipPalette.cheek, opacity: 0.55 },
];

export type EyeLook = readonly [number, number];

function openEyes([dx, dy]: EyeLook): Shape[] {
  const at = (x: number, y: number) => ({ cx: x + dx, cy: y + dy });
  return [
    { kind: "ellipse", ...at(-19, -66), rx: 9, ry: 11.5, fill: ink },
    { kind: "ellipse", ...at(19, -66), rx: 9, ry: 11.5, fill: ink },
    { kind: "circle", ...at(-15.5, -70.5), r: 3.8, fill: pipPalette.highlight },
    { kind: "circle", ...at(-22, -61), r: 1.7, fill: pipPalette.highlight },
    { kind: "circle", ...at(22.5, -70.5), r: 3.8, fill: pipPalette.highlight },
    { kind: "circle", ...at(16, -61), r: 1.7, fill: pipPalette.highlight },
  ];
}

export const eyeVariants = {
  open: openEyes,
  wide: (): Shape[] => [
    { kind: "circle", cx: -19, cy: -67, r: 11, fill: pipPalette.highlight, stroke: ink, strokeWidth: 3 },
    { kind: "circle", cx: 19, cy: -67, r: 11, fill: pipPalette.highlight, stroke: ink, strokeWidth: 3 },
    { kind: "circle", cx: -20, cy: -66, r: 5, fill: ink },
    { kind: "circle", cx: 18, cy: -66, r: 5, fill: ink },
  ],
  happy: (): Shape[] => [
    { kind: "path", d: "M-28 -63 Q-19 -75 -10 -63M10 -63 Q19 -75 28 -63", stroke: ink, strokeWidth: 3.6 },
  ],
  closed: (): Shape[] => [
    { kind: "path", d: "M-28 -65 Q-19 -58 -10 -65M10 -65 Q19 -58 28 -65", stroke: ink, strokeWidth: 3.4 },
  ],
} satisfies Record<string, (look: EyeLook) => Shape[]>;
export type EyeVariant = keyof typeof eyeVariants;

const mouthLine = (d: string): Shape[] => [{ kind: "path", d, stroke: ink, strokeWidth: 2.8 }];
const mouthFilled = (d: string): Shape[] => [{ kind: "path", d, fill: ink, stroke: ink, strokeWidth: 2.8 }];

export const mouthVariants = {
  calm: mouthLine("M-8 -46 Q-4 -41 0 -46 Q4 -41 8 -46"),
  small: mouthLine("M-6 -46 Q0 -40 6 -46"),
  open: mouthFilled("M-4.5 -44 a4.5 5 0 1 0 9 0 a4.5 5 0 1 0 -9 0"),
  grin: mouthFilled("M-8 -47 Q0 -37 8 -47 Z"),
  sleepy: mouthLine("M-3 -45 Q0 -43 3 -45"),
  cheer: [...mouthFilled("M-10 -48 Q0 -33 10 -48 Z"), { kind: "path", d: "M-4.5 -41 Q0 -36.5 4.5 -41 Z", fill: pipPalette.cheek }],
} satisfies Record<string, Shape[]>;
export type MouthVariant = keyof typeof mouthVariants;

export const sweatShapes: Shape[] = [
  {
    kind: "path",
    d: "M46 -104 C50 -96 52 -92 48 -88 C44 -88 42 -92 46 -104 Z",
    fill: pipPalette.sweat,
    stroke: ink,
    strokeWidth: 2,
  },
];

export const zzzShapes: Shape[] = [
  { kind: "text", x: 38, y: -104, text: "z", fontSize: 16, fill: ink, opacity: 0.55 },
  { kind: "text", x: 50, y: -122, text: "z", fontSize: 20, fill: ink, opacity: 0.8 },
  { kind: "text", x: 63, y: -142, text: "Z", fontSize: 25, fill: ink },
];

export const planeShapes: Shape[] = [
  {
    kind: "path",
    d: "M0 0 L24 -10 L7 5 Z",
    fill: pipPalette.paper,
    stroke: ink,
    strokeWidth: 2.2,
    transform: "translate(34 -54)",
  },
  {
    kind: "path",
    d: "M7 5 L9 13 L13 2",
    fill: pipPalette.paperFold,
    stroke: ink,
    strokeWidth: 2.2,
    transform: "translate(34 -54)",
  },
];

export const sparkleShapes: Shape[] = [
  "M-64 -128 l2.5 -6 l2.5 6 l6 2.5 l-6 2.5 l-2.5 6 l-2.5 -6 l-6 -2.5 Z",
  "M60 -122 l2.5 -6 l2.5 6 l6 2.5 l-6 2.5 l-2.5 6 l-2.5 -6 l-6 -2.5 Z",
  "M-76 -66 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 Z",
  "M72 -60 l2 -5 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 Z",
].map((d) => ({ kind: "path", d, fill: pipPalette.sparkle, stroke: ink, strokeWidth: 1.6 }));
