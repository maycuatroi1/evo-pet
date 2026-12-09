import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { buildScene, moodSpecs, pipHeight, SCENE_ORIGIN, VIEW_HEIGHT, VIEW_WIDTH, type LampNote, type PipMood, type SceneNode, type Shape } from "@evo-pet/pip";
import { visualDocument } from "../src/model/visual.ts";
import type { NoteView } from "../src/model/types.ts";
import { scenarios, type Scenario } from "./scenarios.ts";

const desktop = resolve(import.meta.dirname, "..");
const dist = join(desktop, "dist");
const out = resolve(process.argv[2] ?? join(desktop, "..", "docs", "screens"));
const only = process.argv[3];
const DESK_WIDTH = 1440;

function chromiumPath(): string {
  const env = process.env.EVO_PET_CHROMIUM;
  if (env && existsSync(env)) return env;
  const root = join(homedir(), ".cache", "ms-playwright");
  if (existsSync(root)) {
    for (const dir of readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
      const bin = join(root, dir, "chrome-headless-shell-linux64", "chrome-headless-shell");
      if (existsSync(bin)) return bin;
    }
  }
  throw new Error("no headless Chromium: set EVO_PET_CHROMIUM");
}

const mock = (s: Scenario) => `<script>
(() => {
  const scenario = ${JSON.stringify(s).replaceAll("<", "\\u003c")};
  const callbacks = new Map();
  const listeners = {};
  let next = 1;
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  let snapshot = scenario.snapshot;
  const responses = Object.assign({ snapshot: () => snapshot, visual_frame: { key: "v", title: "", link: null, pinned: false } }, scenario.responses);
  const emit = (event, payload) => {
    if (event === "evo://snapshot") snapshot = payload;
    for (const id of listeners[event] || []) callbacks.get(id)?.({ event, id: 0, payload });
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: scenario.label }, currentWebview: { label: scenario.label, windowLabel: scenario.label } },
    transformCallback(cb) { const id = next++; callbacks.set(id, cb); return id; },
    unregisterCallback(id) { callbacks.delete(id); },
    convertFileSrc: (p) => p,
    invoke(cmd, args) {
      if (cmd === "plugin:event|listen") {
        (listeners[args.event] ||= []).push(args.handler);
        return Promise.resolve(next++);
      }
      const r = responses[cmd];
      if (r && r.__by) return Promise.resolve(clone(r.values[args[r.__by]] || []));
      return Promise.resolve(clone(typeof r === "function" ? r(args) : r));
    },
  };
  const at = (ms, f) => setTimeout(f, ms);
  for (const a of scenario.actions || []) {
    at(a.at, () => {
      if (a.click) {
        const el = [...document.querySelectorAll(a.click)].find((e) => !a.text || e.textContent.includes(a.text));
        el?.click();
      }
      if (a.key) window.dispatchEvent(new KeyboardEvent("keydown", { key: a.key, bubbles: true }));
      if (a.emit) emit(a.emit[0], a.emit[1]);
      if (a.type) {
        const el = document.querySelector(a.type[0]);
        if (el) {
          Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, a.type[1]);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }
    });
  }
})();
</script>${s.css ? `<style>${s.css}</style>` : ""}`;

const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff" };

const GEOMETRY: Record<Shape["kind"], readonly string[]> = {
  path: ["d"],
  ellipse: ["cx", "cy", "rx", "ry"],
  circle: ["cx", "cy", "r"],
  rect: ["x", "y", "width", "height", "rx"],
  text: ["x", "y"],
};

const esc = (t: string) => t.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

function shapeSvg(shape: Shape): string {
  const fields = shape as unknown as Record<string, string | number | undefined>;
  const attrs = GEOMETRY[shape.kind].map((n) => `${n}="${esc(String(fields[n]))}"`);
  attrs.push(`fill="${esc(shape.fill ?? "none")}"`);
  if (shape.opacity !== undefined) attrs.push(`opacity="${shape.opacity}"`);
  if (shape.transform !== undefined) attrs.push(`transform="${esc(shape.transform)}"`);
  if (shape.stroke !== undefined)
    attrs.push(`stroke="${esc(shape.stroke)}" stroke-width="${shape.strokeWidth ?? 1}" stroke-linecap="round" stroke-linejoin="round"`);
  if (shape.kind === "text")
    return `<text ${attrs.join(" ")} font-size="${shape.fontSize}" font-weight="700" font-family="'Baloo 2', sans-serif">${esc(shape.text)}</text>`;
  return `<${shape.kind} ${attrs.join(" ")}/>`;
}

const nodeSvg = (n: SceneNode): string => `<g>${(n.shapes ?? []).map(shapeSvg).join("")}${(n.children ?? []).map(nodeSvg).join("")}</g>`;

function pipSvg(mood: PipMood, notes: readonly LampNote[], width: number): string {
  const scene = buildScene({ mood, notes }).map(nodeSvg).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}" width="${width}" height="${pipHeight(width)}" overflow="visible" role="img" aria-label="Pip: ${moodSpecs[mood].label}"><g transform="translate(${SCENE_ORIGIN[0]} ${SCENE_ORIGIN[1]})">${scene}</g></svg>`;
}

function fontFaces(): string {
  const files = readdirSync(join(dist, "assets"));
  return [
    ["Baloo 2", 600],
    ["Baloo 2", 700],
    ["Nunito", 600],
    ["Nunito", 700],
    ["Nunito", 800],
  ]
    .map(([family, weight]) => {
      const slug = String(family).toLowerCase().replace(" ", "-");
      const file = files.find((f) => f.startsWith(`${slug}-latin-${weight}-normal-`) && f.endsWith(".woff2"));
      return file ? `@font-face{font-family:"${family}";font-weight:${weight};src:url(/assets/${file}) format("woff2")}` : "";
    })
    .join("");
}

function sheetPage(s: Scenario): string {
  const tiles = (s.sheet ?? [])
    .map(
      (t) =>
        `<figure class="${t.mood === "urgent" ? "hot" : ""}">${pipSvg(t.mood, t.notes ?? [], 120)}<figcaption><b>${esc(moodSpecs[t.mood].label)}</b><span>${esc(t.when)}</span></figcaption></figure>`,
    )
    .join("");
  const facts = (s.bullets ?? []).map((b) => `<li>${esc(b)}</li>`).join("");
  return `<!doctype html><html><head><style>${fontFaces()}
body{margin:0;width:1440px;height:900px;box-sizing:border-box;padding:36px 44px;background:#fffbf0;font-family:Nunito,system-ui,sans-serif;color:#1f2430;display:flex;gap:28px}
.left{width:620px;flex:none;display:flex;flex-direction:column;gap:16px}
h1{margin:0;font-family:"Baloo 2",sans-serif;font-size:44px;line-height:1}
.stage{flex:1;position:relative;background:#fff3c4;border:2px solid #1f2430;border-radius:22px;box-shadow:6px 6px 0 #1f2430;display:flex;align-items:flex-end;justify-content:center;padding-bottom:46px;overflow:hidden}
.floor{position:absolute;left:0;right:0;bottom:0;height:64px;background:#f4e3a6;border-top:2px solid #1f2430}
.stage svg{position:relative}
.right{flex:1;min-width:0;display:flex;flex-direction:column;gap:18px;padding-top:60px}
.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
figure{margin:0;background:#fff;border:2px solid #1f2430;border-radius:16px;box-shadow:4px 4px 0 #1f2430;padding:12px 12px 14px;display:flex;flex-direction:column;align-items:center;gap:4px}
figure.hot{box-shadow:4px 4px 0 #f2701f}
figcaption{text-align:center;display:flex;flex-direction:column}
figcaption b{font-weight:800;font-size:16px}figcaption span{font-size:13px;font-weight:600;color:#4a4f5c}
ul{margin:0;padding:16px 20px 16px 36px;background:#fff;border:2px solid #1f2430;border-radius:16px;display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:600;line-height:1.45}
</style></head><body><div class="left"><h1>Pip</h1><div class="stage"><div class="floor"></div>${pipSvg("hasWork", [{ kind: "decide" }], 300)}</div></div>
<div class="right"><div class="tiles">${tiles}</div><ul>${facts}</ul></div></body></html>`;
}

function visualPage(s: Scenario): string {
  const note = s.snapshot.notes.find((n: NoteView) => n.note.kind === "visual");
  const doc = note ? visualDocument(note.note) : "";
  return `<!doctype html><html><body style="margin:0;display:flex;flex-direction:column;height:100vh;background:#fffbf0">
<iframe src="/index.html?s=${encodeURIComponent(s.file)}" style="border:0;height:62px;flex:none"></iframe>
<iframe sandbox="allow-scripts" srcdoc="${doc.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}" style="border:0;flex:1;margin:14px"></iframe>
</body></html>`;
}

function expandedPage(s: Scenario): string {
  const q = (file: string) => encodeURIComponent(file);
  return `<!doctype html><html><body style="margin:0;position:relative;width:100vw;height:100vh;overflow:hidden">
<iframe src="/index.html?s=${q(s.file)}" style="border:0;width:100%;height:100%"></iframe>
<div style="position:absolute;left:72px;top:96px;width:600px;height:640px;border:2px solid #1f2430;border-radius:18px;box-shadow:8px 8px 0 #1f2430;overflow:hidden;background:#fffbf0">
<iframe src="/visual.html?s=${q(s.expanded ?? "")}" style="border:0;width:100%;height:100%"></iframe></div>
</body></html>`;
}

async function main() {
  if (!existsSync(join(dist, "index.html"))) throw new Error("build the desktop first: pnpm --filter @evo-pet/desktop build");
  const index = readFileSync(join(dist, "index.html"), "utf8");
  const byFile = new Map(scenarios().map((s) => [s.file, s]));
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const s = byFile.get(url.searchParams.get("s") ?? "");
    if (url.pathname === "/sheet.html" && s) {
      res.setHeader("content-type", "text/html");
      return res.end(sheetPage(s));
    }
    if (url.pathname === "/expanded.html" && s) {
      res.setHeader("content-type", "text/html");
      return res.end(expandedPage(s));
    }
    if (url.pathname === "/visual.html" && s) {
      res.setHeader("content-type", "text/html");
      return res.end(visualPage(s));
    }
    if (url.pathname === "/index.html" && s) {
      res.setHeader("content-type", "text/html");
      return res.end(index.replace("<head>", `<head>${mock(s)}`));
    }
    const file = join(dist, url.pathname);
    if (!file.startsWith(dist) || !existsSync(file)) {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
    res.end(readFileSync(file));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  if (only === "--serve") {
    console.log(`${origin}/index.html?s=<file>`);
    return;
  }
  const profile = mkdtempSync(join(tmpdir(), "evo-pet-screens-"));
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--no-sandbox", "--disable-gpu"] });
  try {
    for (const s of byFile.values()) {
      if (only && !s.file.includes(only)) continue;
      const page = s.sheet ? "sheet.html" : s.expanded ? "expanded.html" : s.label.startsWith("visualbar-") ? "visual.html" : "index.html";
      const url = `${origin}/${page}?s=${encodeURIComponent(s.file)}${s.hash ? `#${s.hash}` : ""}`;
      const context = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 2 });
      const tab = await context.newPage();
      await tab.goto(url, { waitUntil: "load" });
      await tab.waitForTimeout(s.budget ?? 1500);
      await tab.screenshot({ path: join(out, s.file) });
      await context.close();
      console.log(`${s.file}: ${s.artboard}`);
    }
  } finally {
    await browser.close();
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

await main();
