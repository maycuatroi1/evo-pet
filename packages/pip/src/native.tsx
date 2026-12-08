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
import Svg, { Circle, Ellipse, G, Path } from "react-native-svg";
import { VIEW_BOX, partOrigin, type PartId, type Shape } from "./parts.ts";
import type { LampNote } from "./lamp.ts";
import { buildScene, type SceneNode } from "./scene.ts";
import { moodSpecs, resolveTracks, type PipMood, type Track, type TrackEasing } from "./spec.ts";

export type PipProps = {
  mood: PipMood;
  notes?: readonly LampNote[];
  size?: number;
  reduceMotion?: boolean;
};

const AnimatedG = Animated.createAnimatedComponent(G);

const EASINGS: Record<TrackEasing, (t: number) => number> = {
  linear: Easing.linear,
  "ease-in-out": Easing.inOut(Easing.ease),
  "ease-out": Easing.out(Easing.ease),
};

function ShapeView({ shape }: { shape: Shape }) {
  if (shape.kind === "path") {
    return (
      <Path
        d={shape.d}
        fill={shape.fill}
        opacity={shape.opacity}
        stroke={shape.stroke}
        strokeWidth={shape.strokeWidth}
        strokeLinecap={shape.stroke === undefined ? undefined : "round"}
      />
    );
  }
  if (shape.kind === "ellipse") {
    return <Ellipse cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} fill={shape.fill} opacity={shape.opacity} />;
  }
  return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} fill={shape.fill} opacity={shape.opacity} />;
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

export function Pip({ mood, notes, size = 96, reduceMotion }: PipProps) {
  const systemReduce = useReducedMotion();
  const tracks = resolveTracks(mood, { reduceMotion: reduceMotion ?? systemReduce, size });
  const scene = buildScene({ mood, notes });
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${VIEW_BOX} ${VIEW_BOX}`}
      accessibilityRole="image"
      accessibilityLabel={`Pip: ${moodSpecs[mood].label}`}
      style={{ overflow: "visible" }}
    >
      {scene.map((node, i) => (
        <NodeView key={`${mood}-${i}`} node={node} tracks={tracks} />
      ))}
    </Svg>
  );
}
