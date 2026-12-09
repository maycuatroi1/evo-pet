import {
  armUpShapes,
  armsRestShapes,
  bodyShapes,
  earShapes,
  eyeVariants,
  glowShape,
  lightShapes,
  mouthVariants,
  planeShapes,
  pocketNoteShapes,
  pocketShapes,
  shadowShape,
  sparkleShapes,
  stemShapes,
  sweatShapes,
  zzzShapes,
  type PartId,
  type Shape,
} from "./parts.ts";
import { lampColor, pocketColor, type LampNote } from "./lamp.ts";
import { moodSpecs, type PipMood } from "./spec.ts";

export type SceneNode = { part?: PartId; shapes?: Shape[]; children?: SceneNode[] };

export type SceneInput = { mood: PipMood; notes?: readonly LampNote[]; light?: string };

const when = (on: boolean, node: SceneNode): SceneNode[] => (on ? [node] : []);

export function buildScene({ mood, notes = [], light }: SceneInput): SceneNode[] {
  const spec = moodSpecs[mood];
  const color = light ?? lampColor(mood, notes);

  const figure: SceneNode[] = [
    {
      part: "antenna",
      children: [{ shapes: stemShapes }, { part: "glow", shapes: [glowShape(color)] }, { shapes: lightShapes(color) }],
    },
    { shapes: earShapes },
    ...(spec.arms === "rest"
      ? [{ shapes: armsRestShapes }]
      : [
          { part: "armL" as const, shapes: [...armUpShapes.armL] },
          { part: "armR" as const, shapes: [...armUpShapes.armR] },
        ]),
    { shapes: bodyShapes },
    ...when(spec.note, { part: "note", shapes: pocketNoteShapes(pocketColor(notes)) }),
    { shapes: pocketShapes },
    { part: "eyes", shapes: eyeVariants[spec.eyes](spec.look) },
    { shapes: mouthVariants[spec.mouth] },
  ];

  return [
    { part: "shadow", shapes: [shadowShape] },
    {
      part: "root",
      children: [{ part: "shake", children: [{ part: "breathe", children: figure }] }],
    },
    ...when(spec.sweat, { part: "sweat", shapes: sweatShapes }),
    ...when(spec.zzz, { part: "zzz", shapes: zzzShapes }),
    ...when(spec.plane, { part: "plane", shapes: planeShapes }),
    ...when(spec.sparkles, { part: "sparkles", shapes: sparkleShapes }),
  ];
}
