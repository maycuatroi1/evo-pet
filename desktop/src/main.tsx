import { getCurrentWindow } from "@tauri-apps/api/window";
import { colors, fontSize, motion, radius, space } from "@evo-pet/tokens";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Overlay } from "./ui/Overlay.tsx";
import { Panel } from "./ui/Panel.tsx";
import "./styles.css";

function applyTokens(root: HTMLElement) {
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  set("--paper", colors.paper);
  set("--ink", colors.ink);
  set("--ink-muted", colors.inkMuted);
  set("--line", colors.line);
  set("--accent", colors.accent);
  set("--urgent", colors.urgent);
  set("--attention", colors.attention);
  set("--calm", colors.calm);
  set("--idle", colors.idle);
  for (const [kind, color] of Object.entries(colors.note)) set(`--note-${kind}`, color);
  for (const [name, px] of Object.entries(space)) set(`--space-${name}`, `${px}px`);
  for (const [name, px] of Object.entries(radius)) set(`--radius-${name}`, `${px}px`);
  for (const [name, px] of Object.entries(fontSize)) set(`--font-${name}`, `${px}px`);
  set("--motion-fast", `${motion.fastMs}ms`);
  set("--motion-normal", `${motion.normalMs}ms`);
}

const label = getCurrentWindow().label;
const root = document.getElementById("root");
if (root) {
  applyTokens(document.documentElement);
  document.documentElement.dataset.window = label;
  createRoot(root).render(<StrictMode>{label === "overlay" ? <Overlay /> : <Panel />}</StrictMode>);
}
