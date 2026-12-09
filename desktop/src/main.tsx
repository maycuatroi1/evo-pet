import { getCurrentWebview } from "@tauri-apps/api/webview";
import { border, colors, fontSize, fonts, motion, radius, shadow, space } from "@evo-pet/tokens";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ChatWindow } from "./ui/Chat.tsx";
import { Overlay } from "./ui/Overlay.tsx";
import { Panel } from "./ui/Panel.tsx";
import { Settings } from "./ui/Settings.tsx";
import { VisualBar } from "./ui/VisualBar.tsx";
import "@fontsource/baloo-2/600.css";
import "@fontsource/baloo-2/700.css";
import "@fontsource/nunito/400.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "@fontsource/jetbrains-mono/400.css";
import "./styles.css";

function applyTokens(root: HTMLElement) {
  const set = (name: string, value: string) => root.style.setProperty(name, value);
  set("--paper", colors.paper);
  set("--ink", colors.ink);
  set("--ink-soft", colors.inkSoft);
  set("--ink-muted", colors.inkMuted);
  set("--ink-faint", colors.inkFaint);
  set("--settled", colors.settled);
  set("--decide-soft", colors.decideSoft);
  set("--desk", colors.desk);
  set("--line", colors.line);
  set("--accent", colors.accent);
  set("--urgent", colors.urgent);
  set("--attention", colors.attention);
  set("--calm", colors.calm);
  set("--idle", colors.idle);
  for (const [kind, color] of Object.entries(colors.note)) set(`--note-${kind}`, color);
  for (const [kind, color] of Object.entries(colors.noteInk)) set(`--note-ink-${kind}`, color);
  for (const [kind, color] of Object.entries(colors.noteMeta)) set(`--note-meta-${kind}`, color);
  for (const [name, family] of Object.entries(fonts)) set(`--font-family-${name}`, family);
  for (const [name, px] of Object.entries(shadow)) set(`--shadow-${name}-offset`, `${px}px`);
  set("--border-width", `${border.width}px`);
  for (const [name, px] of Object.entries(space)) set(`--space-${name}`, `${px}px`);
  for (const [name, px] of Object.entries(radius)) set(`--radius-${name}`, `${px}px`);
  for (const [name, px] of Object.entries(fontSize)) set(`--font-${name}`, `${px}px`);
  set("--motion-fast", `${motion.fastMs}ms`);
  set("--motion-normal", `${motion.normalMs}ms`);
}

function viewFor(label: string): { name: string; view: ReactNode } {
  if (label === "overlay") return { name: "overlay", view: <Overlay /> };
  if (label === "settings") return { name: "settings", view: <Settings /> };
  if (label === "chat") return { name: "chat", view: <ChatWindow /> };
  if (label.startsWith("visualbar-")) return { name: "visualbar", view: <VisualBar /> };
  return { name: "panel", view: <Panel /> };
}

const { name, view } = viewFor(getCurrentWebview().label);
const root = document.getElementById("root");
if (root) {
  applyTokens(document.documentElement);
  document.documentElement.dataset.window = name;
  createRoot(root).render(<StrictMode>{view}</StrictMode>);
}
