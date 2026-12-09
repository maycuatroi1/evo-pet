import type { ChatSummary, NoteView } from "./types.ts";

export type Segment =
  | { type: "text"; text: string }
  | { type: "mention"; name: string; me: boolean }
  | { type: "link"; url: string; label: string }
  | { type: "file"; url: string; name: string };

export type ParsedMessage = { segments: Segment[]; choices: string[] };

const FILE_EXT = /\.(pdf|png|jpe?g|gif|webp|svg|csv|tsv|json|ya?ml|txt|md|log|zip|gz|tar|docx?|xlsx?|pptx?|mp4|mov|mp3|wav)$/i;
const CHOICES_LINE = /^\s*(\[\[[^\]\n]{1,80}\]\]\s*)+$/;
const CHOICE = /\[\[([^\]\n]{1,80})\]\]/g;
const INLINE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|(^|[^\w@])@([A-Za-z0-9][\w.-]*[A-Za-z0-9]|[A-Za-z0-9])/g;

function fileName(url: string): string {
  try {
    const path = new URL(url).pathname;
    return decodeURIComponent(path.slice(path.lastIndexOf("/") + 1)) || url;
  } catch {
    return url;
  }
}

function isFile(url: string): boolean {
  try {
    return FILE_EXT.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function linkSegment(url: string, label?: string): Segment {
  if (isFile(url)) return { type: "file", url, name: label ?? fileName(url) };
  return { type: "link", url, label: label ?? url };
}

export function parseMessage(text: string, me: readonly string[] = []): ParsedMessage {
  const lines = text.split("\n");
  const choices: string[] = [];
  while (lines.length > 0 && CHOICES_LINE.test(lines[lines.length - 1]!)) {
    const line = lines.pop()!;
    choices.unshift(...[...line.matchAll(CHOICE)].map((m) => m[1]!.trim()));
  }
  const body = lines.join("\n").replace(/\s+$/, "");
  const mine = new Set(me.map((n) => n.toLowerCase()));
  const segments: Segment[] = [];
  let last = 0;
  const push = (t: string) => {
    if (!t) return;
    const prev = segments[segments.length - 1];
    if (prev?.type === "text") prev.text += t;
    else segments.push({ type: "text", text: t });
  };
  for (const m of body.matchAll(INLINE)) {
    const start = m.index;
    if (m[2]) {
      push(body.slice(last, start));
      segments.push(linkSegment(m[2], m[1]));
    } else if (m[3]) {
      push(body.slice(last, start));
      segments.push(linkSegment(m[3]));
    } else {
      push(body.slice(last, start) + (m[4] ?? ""));
      const name = m[5]!;
      segments.push({ type: "mention", name, me: mine.has(name.toLowerCase()) });
    }
    last = start + m[0].length;
  }
  push(body.slice(last));
  return { segments, choices };
}

export function mentionsMe(text: string, me: readonly string[]): boolean {
  return parseMessage(text, me).segments.some((s) => s.type === "mention" && s.me);
}

export function mentionQuery(draft: string, cursor: number): string | undefined {
  const m = /(^|\s)@([\w.-]*)$/.exec(draft.slice(0, cursor));
  return m ? m[2] : undefined;
}

export function insertMention(draft: string, cursor: number, name: string): { text: string; cursor: number } {
  const before = draft.slice(0, cursor).replace(/@[\w.-]*$/, `@${name} `);
  return { text: before + draft.slice(cursor), cursor: before.length };
}

export type Question = { lead: string; title: string; choices: string[] };

export function splitQuestion(text: string): Question | undefined {
  const lines = text.split("\n");
  const choices: string[] = [];
  while (lines.length > 0 && CHOICES_LINE.test(lines[lines.length - 1]!)) {
    choices.unshift(...[...lines.pop()!.matchAll(CHOICE)].map((m) => m[1]!.trim()));
  }
  if (choices.length === 0) return undefined;
  while (lines.length > 0 && !lines[lines.length - 1]!.trim()) lines.pop();
  const title = lines.pop()?.trim() ?? "";
  return { lead: lines.join("\n").trim(), title, choices };
}

export function chatFor(chats: readonly ChatSummary[], view: NoteView | undefined): string | undefined {
  const source = view?.source?.id;
  if (!source) return undefined;
  return chats
    .filter((c) => c.source.id === source)
    .sort((a, b) => (b.last?.sent_at ?? "").localeCompare(a.last?.sent_at ?? ""))[0]?.id;
}
