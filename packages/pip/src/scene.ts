import {
  BULB_RADIUS,
  GLOW_RADIUS,
  bodyShapes,
  bulbCenter,
  earShapes,
  eyeVariants,
  letterShapes,
  mouthVariants,
  pocketShapes,
  shadowShape,
  sparkleShapes,
  stemShapes,
  type PartId,
  type Shape,
} from "./parts.ts";
import { lampColor, type LampNote } from "./lamp.ts";
import { moodSpecs, type PipMood } from "./spec.ts";

export type SceneNode = { part?: PartId; shapes?: Shape[]; children?: SceneNode[] };

export type SceneInput = { mood: PipMood; notes?: readonly LampNote[] };

export function buildScene({ mood, notes = [] }: SceneInput): SceneNode[] {
  const spec = moodSpecs[mood];
  const color = lampColor(mood, notes);
  const bulb: Shape = { kind: "circle", ...bulbCenter, r: BULB_RADIUS, fill: color, opacity: spec.lampOpacity };
  const glow: Shape = { kind: "circle", ...bulbCenter, r: GLOW_RADIUS, fill: color, opacity: 0.5 * spec.lampOpacity };

  const front: SceneNode[] = [
    { shapes: bodyShapes },
    { part: "pocket", shapes: pocketShapes },
    ...(spec.letter ? [{ part: "letter" as const, shapes: letterShapes }] : []),
    { part: "eyes", shapes: eyeVariants[spec.eyes] },
    { shapes: mouthVariants[spec.mouth] },
  ];

  return [
    { part: "shadow", shapes: [shadowShape] },
    {
      part: "root",
      children: [
        { part: "earL", shapes: earShapes.earL },
        { part: "earR", shapes: earShapes.earR },
        {
          part: "antenna",
          children: [{ shapes: stemShapes }, { part: "glow", shapes: [glow] }, { shapes: [bulb] }],
        },
        { part: "body", children: front },
        ...(spec.sparkles ? [{ part: "sparkles" as const, shapes: sparkleShapes }] : []),
      ],
    },
  ];
}
