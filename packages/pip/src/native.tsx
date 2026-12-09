import { useEffect } from "react";
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle, Ellipse, G, Path, Rect, Text } from "react-native-svg";
import { SCENE_ORIGIN, VIEW_HEIGHT, VIEW_WIDTH, partOrigin, pipHeight, type PartId, type Shape } from "./parts.ts";
import type { LampNote } from "./lamp.ts";
import { buildScene, type SceneNode } from "./scene.ts";
import { moodSpecs, resolveTracks, type PipMood, type Track, type TrackEasing } from "./spec.ts";

export type PipProps = {
  mood: PipMood;
  notes?: readonly LampNote[];
  size?: number;
  light?: string;
  reduceMotion?: boolean;
};

const AnimatedG = Animated.createAnimatedComponent(G);

const EASINGS: Record<TrackEasing, (t: number) => number> = {
  linear: Easing.linear,
  "ease-in-out": Easing.inOut(Easing.ease),
  "ease-out": Easing.out(Easing.ease),
};

function ShapeView({ shape }: { shape: Shape }) {
  const paint = {
    fill: shape.fill ?? "none",
    opacity: shape.opacity,
    transform: shape.transform,
    ...(shape.stroke === undefined
      ? {}
      : { stroke: shape.stroke, strokeWidth: shape.strokeWidth ?? 1, strokeLinecap: "round" as const, strokeLinejoin: "round" as const }),
  };
  switch (shape.kind) {
    case "path":
      return <Path d={shape.d} {...paint} />;
    case "ellipse":
      return <Ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} {...paint} />;
    case "circle":
      return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} {...paint} />;
    case "rect":
      return <Rect x={shape.x} y={shape.y} width={shape.width} height={shape.height} rx={shape.rx} {...paint} />;
    case "text":
      return (
        <Text x={shape.x} y={shape.y} fontSize={shape.fontSize} fontWeight="700" {...paint}>
          {shape.text}
        </Text>
      );
  }
}

function NodeBody({ node, tracks }: { node: SceneNode; tracks: Partial<Record<PartId, Track>> }) {
  return (
    <>
      {(node.shapes ?? []).map((shape, i) => (
        <ShapeView key={i} shape={shape} />
      ))}
      {(node.children ?? []).map((child, i) => (
        <NodeView key={i} node={child} tracks={tracks} />
      ))}
    </>
  );
}

function AnimatedNode({ node, part, track, tracks }: { node: SceneNode; part: PartId; track: Track; tracks: Partial<Record<PartId, Track>> }) {
  const progress = useSharedValue(0);
  const [ox, oy] = partOrigin[part];
  const offsets = track.keyframes.map((k) => k.offset);

  useEffect(() => {
    progress.value = 0;
    progress.value = withDelay(
      track.delayMs,
      withRepeat(withTiming(1, { duration: track.durationMs, easing: EASINGS[track.easing] }), Number.isFinite(track.iterations) ? track.iterations : -1, false),
    );
    return () => cancelAnimation(progress);
  }, [progress, track]);

  const animatedProps = useAnimatedProps(() => {
    const at = (pick: (k: Track["keyframes"][number]) => number) =>
      interpolate(progress.value, offsets, track.keyframes.map(pick));
    return {
      opacity: at((k) => k.opacity),
      transform: [
        { translateX: ox + at((k) => k.x) },
        { translateY: oy + at((k) => k.y) },
        { rotate: `${at((k) => k.rotate)}deg` },
        { scaleX: at((k) => k.scaleX) },
        { scaleY: at((k) => k.scaleY) },
        { translateX: -ox },
        { translateY: -oy },
      ],
    };
  });

  return (
    <AnimatedG animatedProps={animatedProps}>
      <NodeBody node={node} tracks={tracks} />
    </AnimatedG>
  );
}

function NodeView({ node, tracks }: { node: SceneNode; tracks: Partial<Record<PartId, Track>> }) {
  const track = node.part ? tracks[node.part] : undefined;
  if (node.part && track) return <AnimatedNode node={node} part={node.part} track={track} tracks={tracks} />;
  return (
    <G>
      <NodeBody node={node} tracks={tracks} />
    </G>
  );
}

export function Pip({ mood, notes, size = 96, light, reduceMotion }: PipProps) {
  const systemReduce = useReducedMotion();
  const tracks = resolveTracks(mood, { reduceMotion: reduceMotion ?? systemReduce, size });
  const scene = buildScene({ mood, notes, light });
  return (
    <Svg
      width={size}
      height={pipHeight(size)}
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      accessibilityRole="image"
      accessibilityLabel={`Pip: ${moodSpecs[mood].label}`}
      style={{ overflow: "visible" }}
    >
      <G transform={`translate(${SCENE_ORIGIN[0]} ${SCENE_ORIGIN[1]})`}>
        {scene.map((node, i) => (
          <NodeView key={`${mood}-${i}`} node={node} tracks={tracks} />
        ))}
      </G>
    </Svg>
  );
}
