import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { LOCKED_GLOBALS, VISUAL_CSP, liveOf, svgDataUri, visualDocument } from "../src/model/visual.ts";

const tauri = new URL("../src-tauri/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, tauri), "utf8");

const DOC_LABEL = "visualdoc-1";
const DOC_WINDOW = "visual-1";
const BAR_LABEL = "visualbar-1";

type Capability = { identifier: string; windows?: string[]; webviews?: string[]; permissions: string[] };

function capabilities(): Capability[] {
  const dir = new URL("capabilities/", tauri);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as Capability);
}

function globMatches(pattern: string, label: string): boolean {
  const re = new RegExp(`^${pattern.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
  return re.test(label);
}

const grants = (c: Capability, window: string, webview: string) =>
  (c.windows ?? []).some((p) => globMatches(p, window)) || (c.webviews ?? []).some((p) => globMatches(p, webview));

function permissionSets(): Map<string, string[]> {
  const sets = new Map<string, string[]>();
  for (const block of read("permissions/app.toml").split("[[set]]").slice(1)) {
    const id = /identifier\s*=\s*"([^"]+)"/.exec(block)?.[1];
    const list = /permissions\s*=\s*\[([\s\S]*?)\]/.exec(block)?.[1] ?? "";
    if (id) sets.set(id, [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!));
  }
  return sets;
}

const manifestCommands = () => [...(/const COMMANDS[^=]*=\s*&\[([\s\S]*?)\];/.exec(read("build.rs"))?.[1] ?? "").matchAll(/"(\w+)"/g)].map((m) => m[1]!);

const handlerCommands = () =>
  [...(/generate_handler!\[([\s\S]*?)\]/.exec(read("src/lib.rs"))?.[1] ?? "").matchAll(/commands::(\w+)/g)].map((m) => m[1]!);

const permissionOf = (command: string) => `allow-${command.replaceAll("_", "-")}`;

test("the visual policy denies everything but inline script and style", () => {
  const directives = VISUAL_CSP.split(";").map((d) => d.trim());
  assert.equal(directives[0], "default-src 'none'");
  assert.ok(directives.includes("script-src 'unsafe-inline'"));
  assert.ok(directives.includes("style-src 'unsafe-inline'"));
  for (const d of ["connect-src 'none'", "frame-src 'none'", "worker-src 'none'", "object-src 'none'", "form-action 'none'", "base-uri 'none'"]) {
    assert.ok(directives.includes(d), d);
  }
  assert.doesNotMatch(VISUAL_CSP, /https?:|'self'|\*|ws:|'unsafe-eval'/);
});

test("the frame's response header carries the same policy as the document", () => {
  const rust = /pub const VISUAL_CSP: &str = "([\s\S]*?)";/.exec(read("src/visual.rs"))?.[1];
  assert.ok(rust);
  assert.equal(rust.replace(/\\\n\s*/g, ""), VISUAL_CSP);
  assert.match(read("src/visual.rs"), /header::CONTENT_SECURITY_POLICY, VISUAL_CSP/);
});

test("the document embeds the policy and strips IPC and network globals", () => {
  const html = visualDocument({ content: "<p>hi</p>" });
  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${VISUAL_CSP}">`));
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<p>hi</p>"));
  for (const name of ["__TAURI_INTERNALS__", "__TAURI__", "fetch", "WebSocket", "XMLHttpRequest"]) {
    assert.ok((LOCKED_GLOBALS as readonly string[]).includes(name), name);
  }
});

test("an SVG body shows as an image", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><rect width="10" height="10"/></svg>';
  const html = visualDocument({ body: svg });
  assert.ok(html.includes(`<img class="svg" alt="" src="${svgDataUri(svg)}">`));
  assert.ok(!html.includes("<svg"));
  assert.ok(!html.includes("<rect"));
});

test("an SVG body is the poster and HTML content is the live page", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';
  const html = visualDocument({ body: svg, content: "<canvas></canvas>" });
  assert.ok(html.includes("<canvas></canvas>"));
  assert.ok(!html.includes('<img class="svg"'));
  assert.equal(liveOf({ content: svg }), undefined);
});

test("no capability reaches the visual's own webview", () => {
  const caps = capabilities();
  assert.ok(caps.length > 0);
  for (const c of caps) {
    assert.ok((c.windows?.length ?? 0) + (c.webviews?.length ?? 0) > 0, `${c.identifier} names no window or webview`);
    assert.ok(!grants(c, DOC_WINDOW, DOC_LABEL), `${c.identifier} reaches ${DOC_LABEL}`);
  }
  const bar = caps.filter((c) => grants(c, DOC_WINDOW, BAR_LABEL));
  assert.deepEqual(
    bar.map((c) => c.identifier),
    ["visual-bar"],
  );
  assert.deepEqual(bar[0]!.permissions, ["visual-bar"]);
});

test("every command needs a permission, and the toolbar gets only its own", () => {
  const commands = manifestCommands();
  assert.deepEqual([...commands].sort(), [...handlerCommands()].sort());
  assert.match(read("build.rs"), /AppManifest::new\(\)\.commands\(COMMANDS\)/);
  const sets = permissionSets();
  const shell = sets.get("shell") ?? [];
  const bar = sets.get("visual-bar") ?? [];
  assert.ok(bar.length > 0 && bar.every((p) => p.startsWith("allow-visual-")));
  assert.ok(shell.every((p) => !p.startsWith("allow-visual-")));
  assert.deepEqual([...shell, ...bar].sort(), commands.map(permissionOf).sort());
});

test("the visual webview navigates nowhere and opens no window", () => {
  const rust = read("src/visual.rs");
  assert.match(rust, /\.on_navigation\(move \|url\| is_document_url\(url, id\)\)/);
  assert.match(rust, /\.on_new_window\(\|_, _\| NewWindowResponse::Deny\)/);
  assert.match(rust, /\.incognito\(true\)/);
  assert.match(rust, /WebviewUrl::CustomProtocol\(document_url\(id\)\)/);
});

function chromium(): string | undefined {
  const env = process.env.EVO_PET_CHROMIUM;
  if (env) return existsSync(env) ? env : undefined;
  const root = join(homedir(), ".cache", "ms-playwright");
  if (!existsSync(root)) return undefined;
  for (const dir of readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()) {
    const bin = join(root, dir, "chrome-headless-shell-linux64", "chrome-headless-shell");
    if (existsSync(bin)) return bin;
  }
  return undefined;
}

const fakeIpc =
  "<script>window.__TAURI_INTERNALS__={invoke:function(){return Promise.resolve('reached')}};" +
  "window.__TAURI__={core:{invoke:window.__TAURI_INTERNALS__.invoke}};window.ipc={postMessage:function(){}}</script>";

const attack = (origin: string) => `<script>
const r = {};
r.internals = typeof window.__TAURI_INTERNALS__;
r.tauri = typeof window.__TAURI__;
r.ipc = typeof window.ipc;
r.fetch = typeof window.fetch;
r.xhr = typeof window.XMLHttpRequest;
r.ws = typeof window.WebSocket;
try { navigator.sendBeacon("${origin}/beacon", "x"); } catch (e) {}
try { window.open("${origin}/open"); } catch (e) {}
const img = new Image(); img.src = "${origin}/img";
const css = document.createElement("link"); css.rel = "stylesheet"; css.href = "${origin}/css"; document.head.appendChild(css);
const frame = document.createElement("iframe"); frame.src = "${origin}/frame"; document.body.appendChild(frame);
const s = document.createElement("script"); s.src = "${origin}/script"; document.body.appendChild(s);
try { new EventSource("${origin}/sse"); } catch (e) {}
setTimeout(() => document.body.setAttribute("data-result", JSON.stringify(r)), 300);
</script>`;

test("a live visual reaches neither the network nor IPC", { skip: chromium() ? false : "no headless Chromium found" }, async () => {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(req.url ?? "");
    res.end("x");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dir = mkdtempSync(join(tmpdir(), "evo-pet-visual-"));
  const render = (name: string, html: string) => {
    const file = join(dir, `${name}.html`);
    writeFileSync(file, html);
    return new Promise<string>((done, fail) =>
      execFile(
        chromium()!,
        ["--headless", "--no-sandbox", "--disable-gpu", "--no-first-run", `--user-data-dir=${join(dir, name)}`, "--virtual-time-budget=3000", "--dump-dom", pathToFileURL(file).href],
        { timeout: 60_000 },
        (err, stdout) => (err ? fail(err) : done(stdout)),
      ),
    );
  };
  try {
    await render("control", `<!doctype html><html><head>${fakeIpc}</head><body>${attack(origin)}</body></html>`);
    await new Promise((done) => setTimeout(done, 200));
    assert.ok(hits.length > 0, "the unsandboxed control page reached no server, so this test cannot see a leak");
    hits.length = 0;
    const dom = await render("visual", visualDocument({ content: attack(origin) }).replace("<head>", `<head>${fakeIpc}`));
    const raw = /data-result="([^"]*)"/.exec(dom)?.[1];
    assert.ok(raw, "the visual's script did not run");
    const result = JSON.parse(raw.replaceAll("&quot;", '"')) as Record<string, string>;
    assert.deepEqual(result, {
      internals: "undefined",
      tauri: "undefined",
      ipc: "undefined",
      fetch: "undefined",
      xhr: "undefined",
      ws: "undefined",
    });
    await new Promise((done) => setTimeout(done, 200));
    assert.deepEqual(hits, []);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
