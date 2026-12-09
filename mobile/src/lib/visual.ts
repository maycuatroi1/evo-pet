import type { Note } from "@evo-pet/protocol";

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

const LOCKDOWN = [
  "RTCPeerConnection",
  "webkitRTCPeerConnection",
  "RTCDataChannel",
  "WebSocket",
  "EventSource",
  "XMLHttpRequest",
  "fetch",
  "ReactNativeWebView",
]
  .map((name) => `try{Object.defineProperty(window,${JSON.stringify(name)},{value:undefined,configurable:false,writable:false})}catch(e){}`)
  .join("");

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function isSvg(text: string): boolean {
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text);
}

export function visualDocument(note: Pick<Note, "body" | "content">, background = "#ffffff"): string {
  const head =
    `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${VISUAL_CSP}">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<script>${LOCKDOWN}</script>` +
    `<style>html,body{margin:0;background:${background}}img.svg{display:block;width:100%;height:100vh;object-fit:contain}</style>`;
  const live = note.content !== undefined && !isSvg(note.content) ? note.content : undefined;
  const svg = [note.body, note.content].find((t) => t !== undefined && isSvg(t));
  const inner = live ?? (svg !== undefined ? `<img class="svg" alt="" src="${svgDataUri(svg)}">` : (note.body ?? ""));
  return `<!doctype html><html><head>${head}</head><body>${inner}</body></html>`;
}

export function allowNavigation(url: string): boolean {
  return url === "about:blank" || url === "about:srcdoc";
}
