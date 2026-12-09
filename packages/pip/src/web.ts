import { SCENE_ORIGIN, VIEW_HEIGHT, VIEW_WIDTH, partOrigin, pipHeight, type Shape } from "./parts.ts";
import type { LampNote } from "./lamp.ts";
import { buildScene, type SceneNode } from "./scene.ts";
import { moodSpecs, resolveTracks, type Keyframe, type PipMood, type Track } from "./spec.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const REDUCE_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const TITLE_FONT = "'Baloo 2', Nunito, system-ui, sans-serif";

export type PipWebOptions = {
  mood: PipMood;
  notes?: readonly LampNote[];
  size?: number;
  light?: string;
  reduceMotion?: boolean;
};

export type PipWebHandle = {
  update(next: Partial<PipWebOptions>): void;
  destroy(): void;
};

export function keyframeTransform(k: Keyframe, [ox, oy]: readonly [number, number] = [0, 0]): string {
  return (
    `translate(${ox + k.x}px, ${oy + k.y}px) rotate(${k.rotate}deg) ` +
    `scale(${k.scaleX}, ${k.scaleY}) translate(${-ox}px, ${-oy}px)`
  );
}

function toWaapi(track: Track, origin: readonly [number, number]): { offset: number; transform: string; opacity: number }[] {
  return track.keyframes.map((k) => ({ offset: k.offset, transform: keyframeTransform(k, origin), opacity: k.opacity }));
}

const GEOMETRY: { [K in Shape["kind"]]: readonly string[] } = {
  path: ["d"],
  ellipse: ["cx", "cy", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  rect: ["x", "y", "width", "height", "rx"],
  text: ["x", "y"],
};

function shapeElement(shape: Shape): SVGElement {
  const el = document.createElementNS(SVG_NS, shape.kind);
  const fields = shape as unknown as Record<string, string | number>;
  for (const name of GEOMETRY[shape.kind]) el.setAttribute(name, String(fields[name]));
  if (shape.kind === "text") {
    el.textContent = shape.text;
    el.setAttribute("font-size", String(shape.fontSize));
    el.setAttribute("font-weight", "700");
    el.setAttribute("font-family", TITLE_FONT);
  }
  el.setAttribute("fill", shape.fill ?? "none");
  if (shape.opacity !== undefined) el.setAttribute("opacity", String(shape.opacity));
  if (shape.transform !== undefined) el.setAttribute("transform", shape.transform);
  if (shape.stroke !== undefined) {
    el.setAttribute("stroke", shape.stroke);
    el.setAttribute("stroke-width", String(shape.strokeWidth ?? 1));
    el.setAttribute("stroke-linecap", "round");
    el.setAttribute("stroke-linejoin", "round");
  }
  return el;
}

function nodeElement(node: SceneNode, tracks: ReturnType<typeof resolveTracks>, animations: Animation[]): SVGElement {
  const g = document.createElementNS(SVG_NS, "g");
  if (node.part) g.dataset.part = node.part;
  for (const shape of node.shapes ?? []) g.append(shapeElement(shape));
  for (const child of node.children ?? []) g.append(nodeElement(child, tracks, animations));
  const track = node.part ? tracks[node.part] : undefined;
  if (node.part && track) {
    g.style.transformBox = "view-box";
    g.style.transformOrigin = "0 0";
    animations.push(
      g.animate(toWaapi(track, partOrigin[node.part]), {
        duration: track.durationMs,
        delay: track.delayMs,
        iterations: track.iterations,
        easing: track.easing,
        fill: "forwards",
      }),
    );
  }
  return g;
}

export function mountPip(container: Element, initial: PipWebOptions): PipWebHandle {
  let options = initial;
  let systemReduce = false;
  let animations: Animation[] = [];
  const media = typeof matchMedia === "function" ? matchMedia(REDUCE_MOTION_QUERY) : undefined;
  if (media) systemReduce = media.matches;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("overflow", "visible");
  const stage = document.createElementNS(SVG_NS, "g");
  stage.setAttribute("transform", `translate(${SCENE_ORIGIN[0]} ${SCENE_ORIGIN[1]})`);
  svg.append(stage);
  container.append(svg);

  const render = () => {
    for (const a of animations) a.cancel();
    animations = [];
    svg.setAttribute("aria-label", `Pip: ${moodSpecs[options.mood].label}`);
    const size = options.size;
    if (size !== undefined) {
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(pipHeight(size)));
    }
    const tracks = resolveTracks(options.mood, { reduceMotion: (options.reduceMotion ?? systemReduce) || false, size });
    stage.replaceChildren(
      ...buildScene({ mood: options.mood, notes: options.notes, light: options.light }).map((n) =>
        nodeElement(n, tracks, animations),
      ),
    );
  };

  const onMediaChange = (event: MediaQueryListEvent) => {
    systemReduce = event.matches;
    if (options.reduceMotion === undefined) render();
  };
  media?.addEventListener("change", onMediaChange);
  render();

  return {
    update(next) {
      options = { ...options, ...next };
      render();
    },
    destroy() {
      for (const a of animations) a.cancel();
      media?.removeEventListener("change", onMediaChange);
      svg.remove();
    },
  };
}
