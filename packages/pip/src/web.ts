import { VIEW_BOX, partOrigin, type Shape } from "./parts.ts";
import type { LampNote } from "./lamp.ts";
import { buildScene, type SceneNode } from "./scene.ts";
import { moodSpecs, resolveTracks, type Keyframe, type PipMood, type Track } from "./spec.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const REDUCE_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export type PipWebOptions = {
  mood: PipMood;
  notes?: readonly LampNote[];
  size?: number;
  reduceMotion?: boolean;
};

export type PipWebHandle = {
  update(next: Partial<PipWebOptions>): void;
  destroy(): void;
};

export function keyframeTransform(k: Keyframe): string {
  return `translate(${k.x}px, ${k.y}px) rotate(${k.rotate}deg) scale(${k.scaleX}, ${k.scaleY})`;
}

function toWaapi(track: Track): { offset: number; transform: string; opacity: number }[] {
  return track.keyframes.map((k) => ({ offset: k.offset, transform: keyframeTransform(k), opacity: k.opacity }));
}

function shapeElement(shape: Shape): SVGElement {
  const el = document.createElementNS(SVG_NS, shape.kind);
  if (shape.kind === "path") el.setAttribute("d", shape.d);
  if (shape.kind === "ellipse") {
    el.setAttribute("cx", String(shape.cx));
    el.setAttribute("cy", String(shape.cy));
    el.setAttribute("rx", String(shape.rx));
    el.setAttribute("ry", String(shape.ry));
  }
  if (shape.kind === "circle") {
    el.setAttribute("cx", String(shape.cx));
    el.setAttribute("cy", String(shape.cy));
    el.setAttribute("r", String(shape.r));
  }
  if (shape.fill !== undefined) el.setAttribute("fill", shape.fill);
  if (shape.opacity !== undefined) el.setAttribute("opacity", String(shape.opacity));
  if (shape.kind === "path") {
    if (shape.stroke !== undefined) el.setAttribute("stroke", shape.stroke);
    if (shape.strokeWidth !== undefined) el.setAttribute("stroke-width", String(shape.strokeWidth));
    if (shape.stroke !== undefined) el.setAttribute("stroke-linecap", "round");
  }
  return el;
}

function nodeElement(node: SceneNode, tracks: ReturnType<typeof resolveTracks>, animations: Animation[]): SVGElement {
  const g = document.createElementNS(SVG_NS, "g");
  if (node.part) {
    g.dataset.part = node.part;
    const [ox, oy] = partOrigin[node.part];
    g.style.transformOrigin = `${ox}px ${oy}px`;
    g.style.transformBox = "view-box";
  }
  for (const shape of node.shapes ?? []) g.append(shapeElement(shape));
  for (const child of node.children ?? []) g.append(nodeElement(child, tracks, animations));
  const track = node.part ? tracks[node.part] : undefined;
  if (track) {
    animations.push(
      g.animate(toWaapi(track), {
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
  svg.setAttribute("viewBox", `0 0 ${VIEW_BOX} ${VIEW_BOX}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("overflow", "visible");
  container.append(svg);

  const render = () => {
    for (const a of animations) a.cancel();
    animations = [];
    svg.setAttribute("aria-label", `Pip: ${moodSpecs[options.mood].label}`);
    const size = options.size;
    if (size !== undefined) {
      svg.setAttribute("width", String(size));
      svg.setAttribute("height", String(size));
    }
    const tracks = resolveTracks(options.mood, { reduceMotion: (options.reduceMotion ?? systemReduce) || false, size });
    svg.replaceChildren(
      ...buildScene({ mood: options.mood, notes: options.notes }).map((n) => nodeElement(n, tracks, animations)),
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
