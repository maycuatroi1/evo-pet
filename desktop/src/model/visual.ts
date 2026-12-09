import type { NoteBody } from "./types.ts";

export const VISUAL_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

export const LOCKED_GLOBALS = [
  "RTCPeerConnection",
  "webkitRTCPeerConnection",
  "RTCDataChannel",
  "WebSocket",
  "EventSource",
  "XMLHttpRequest",
  "fetch",
  "Worker",
  "SharedWorker",
  "__TAURI__",
  "__TAURI_INTERNALS__",
  "__TAURI_IPC__",
  "ipc",
] as const;

const LOCKDOWN =
  LOCKED_GLOBALS.map(
    (name) =>
      `try{delete window[${JSON.stringify(name)}]}catch(e){}` +
      `try{Object.defineProperty(window,${JSON.stringify(name)},{value:undefined,configurable:false,writable:false})}catch(e){}`,
  ).join("") +
  "try{navigator.sendBeacon=function(){return false}}catch(e){}" +
  "try{window.open=function(){return null}}catch(e){}";

export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function isSvg(text: string): boolean {
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text);
}

export function svgOf(note: Pick<NoteBody, "body" | "content">): string | undefined {
  if (note.body !== undefined && isSvg(note.body)) return note.body;
  if (note.content !== undefined && isSvg(note.content)) return note.content;
  return undefined;
}

export function liveOf(note: Pick<NoteBody, "content">): string | undefined {
  return note.content !== undefined && !isSvg(note.content) ? note.content : undefined;
}

export function visualDocument(note: Pick<NoteBody, "body" | "content">, background = "#ffffff"): string {
  const head =
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${VISUAL_CSP}">` +
    `<meta name="referrer" content="no-referrer">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<script>${LOCKDOWN}</script>` +
    `<style>html,body{margin:0;background:${background}}img.svg{display:block;width:100%;height:100vh;object-fit:contain}</style>`;
  const svg = svgOf(note);
  const live = liveOf(note);
  const inner = live ?? (svg !== undefined ? `<img class="svg" alt="" src="${svgDataUri(svg)}">` : (note.body ?? ""));
  return `<!doctype html><html><head>${head}</head><body>${inner}</body></html>`;
}
