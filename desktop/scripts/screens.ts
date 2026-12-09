import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright-core";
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

const TYPES: Record<string, string> = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".png": "image/png" };

function sheetPage(s: Scenario): string {
  const cells = (s.sheet ?? [])
    .map(
      (c) =>
        `<figure><div class="crop"><img src="/part/${c.file}"></div><figcaption>${c.label}</figcaption></figure>`,
    )
    .join("");
  return `<!doctype html><html><head><style>
body{margin:0;padding:24px;background:#eef1f5;font:13px system-ui,sans-serif;color:#2b2f36;display:flex;gap:8px}
figure{margin:0;text-align:center}.crop{width:120px;height:120px;overflow:hidden;position:relative}
.crop img{position:absolute;right:0;bottom:0;width:${DESK_WIDTH}px}</style></head><body>${cells}</body></html>`;
}

function visualPage(s: Scenario): string {
  const note = s.snapshot.notes.find((n: NoteView) => n.note.kind === "visual");
  const doc = note ? visualDocument(note.note) : "";
  return `<!doctype html><html><body style="margin:0;display:flex;flex-direction:column;height:100vh;background:#fffbf0">
<iframe src="/index.html?s=${encodeURIComponent(s.file)}" style="border:0;height:62px;flex:none"></iframe>
<iframe sandbox="allow-scripts" srcdoc="${doc.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}" style="border:0;flex:1;margin:14px"></iframe>
</body></html>`;
}

async function main() {
  if (!existsSync(join(dist, "index.html"))) throw new Error("build the desktop first: pnpm --filter @evo-pet/desktop build");
  const index = readFileSync(join(dist, "index.html"), "utf8");
  const byFile = new Map(scenarios().map((s) => [s.file, s]));
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const s = byFile.get(url.searchParams.get("s") ?? "");
    if (url.pathname.startsWith("/part/")) {
      res.setHeader("content-type", "image/png");
      return res.end(readFileSync(join(parts, url.pathname.slice(6).replace(/[^\w.-]/g, ""))));
    }
    if (url.pathname === "/sheet.html" && s) {
      res.setHeader("content-type", "text/html");
      return res.end(sheetPage(s));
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
  const parts = join(profile, "parts");
  mkdirSync(parts);
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ executablePath: chromiumPath(), args: ["--no-sandbox", "--disable-gpu"] });
  try {
    for (const s of byFile.values()) {
      if (only && !s.part && !s.sheet && !s.file.includes(only)) continue;
      const page = s.sheet ? "sheet.html" : s.label.startsWith("visualbar-") ? "visual.html" : "index.html";
      const url = `${origin}/${page}?s=${encodeURIComponent(s.file)}${s.hash ? `#${s.hash}` : ""}`;
      const context = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 2 });
      const tab = await context.newPage();
      await tab.goto(url, { waitUntil: "load" });
      await tab.waitForTimeout(s.budget ?? 1500);
      await tab.screenshot({ path: join(s.part ? parts : out, s.file) });
      await context.close();
      if (!s.part) console.log(`${s.file}: ${s.artboard}`);
    }
  } finally {
    await browser.close();
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

await main();
