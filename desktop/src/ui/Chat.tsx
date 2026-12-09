import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api, errorText, onChat } from "../bridge.ts";
import { insertMention, mentionQuery, mentionsMe, parseMessage, splitQuestion, type Segment } from "../model/chat.ts";
import { ago } from "../model/time.ts";
import type { ChatMessage, ChatSummary, Snapshot, StoredMessage } from "../model/types.ts";
import { FileIcon } from "./icons.tsx";
import { useEvo, type Evo } from "./useEvo.ts";
import "./chat.css";

const MAX_MESSAGE_CHARS = 8000;
const AVATAR_COLORS = ["var(--note-step)", "var(--note-do)", "var(--note-decide)", "var(--note-fyi)"];

function Empty({ text }: { text: string }) {
  return <p className="empty">{text}</p>;
}

function at(name: string): string {
  return name.startsWith("@") ? name : `@${name}`;
}

function preview(m: ChatMessage, chat: ChatSummary): string {
  const text = parseMessage(m.text)
    .segments.map((s) => (s.type === "text" ? s.text : s.type === "mention" ? `@${s.name}` : s.type === "file" ? s.name : s.label))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  const question = splitQuestion(m.text);
  const line = question ? question.title : text;
  if (m.from === "owner") return `You: ${line}`;
  return m.name && at(m.name) !== at(chat.source.name) ? `${at(m.name)}: ${line}` : line;
}

function avatarColor(name: string): string {
  let h = 0;
  for (const c of name) h = (h * 33 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

function clock(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function sortChats(chats: readonly ChatSummary[]): ChatSummary[] {
  return [...chats].sort((a, b) => (b.last?.sent_at ?? "").localeCompare(a.last?.sent_at ?? ""));
}

export function waitingChats(chats: readonly ChatSummary[]): ChatSummary[] {
  return chats.filter((c) => c.last?.from === "source");
}

function SegmentView({ segment, evo }: { segment: Segment; evo: Evo }) {
  switch (segment.type) {
    case "text":
      return <>{segment.text}</>;
    case "mention":
      return <span className={segment.me ? "mention mention-me" : "mention"}>@{segment.name}</span>;
    case "link":
      return (
        <a
          href={segment.url}
          onClick={(e) => {
            e.preventDefault();
            evo.run(() => api.openUrl(segment.url));
          }}
        >
          {segment.label}
        </a>
      );
    case "file":
      return (
        <button type="button" className="chat-file" onClick={() => evo.run(() => api.openUrl(segment.url))} title={segment.url}>
          <FileIcon size={14} />
          <span>{segment.name}</span>
        </button>
      );
  }
}

function Segments({ segments, evo }: { segments: Segment[]; evo: Evo }) {
  return (
    <>
      {segments.map((s, i) => (
        <SegmentView key={i} segment={s} evo={evo} />
      ))}
    </>
  );
}

type MessageProps = { message: ChatMessage; me: readonly string[]; answered: boolean; evo: Evo; onChoose(label: string): void };

function Message({ message, me, answered, evo, onChoose }: MessageProps) {
  const question = useMemo(() => splitQuestion(message.text), [message.text]);
  const parsed = useMemo(() => parseMessage(question ? question.lead : message.text, me), [question, message.text, me]);
  const words = parsed.segments.filter((s) => s.type !== "file");
  const files = parsed.segments.filter((s) => s.type === "file");
  const hasWords = words.some((s) => s.type !== "text" || s.text.trim());
  if (message.from === "owner") {
    return (
      <li className="chat-msg chat-msg-mine">
        <p className="chat-bubble chat-bubble-mine">
          <Segments segments={parsed.segments} evo={evo} />
        </p>
      </li>
    );
  }
  const name = message.name ?? "agent";
  const mentioned = parsed.segments.some((s) => s.type === "mention" && s.me);
  return (
    <li className="chat-msg">
      <span className="chat-avatar" style={{ background: avatarColor(name) }} aria-hidden="true" />
      <div className="chat-msg-body">
        <div className="chat-msg-head">
          <b>{at(name)}</b> <time dateTime={message.sent_at}>{clock(message.sent_at)}</time>
        </div>
        {hasWords && (
          <p className={`chat-bubble${mentioned ? " chat-bubble-mentioned" : ""}`}>
            <Segments segments={words} evo={evo} />
          </p>
        )}
        {files.length > 0 && (
          <div className="chat-files">
            <Segments segments={files} evo={evo} />
          </div>
        )}
        {question && (
          <div className="chat-question">
            {question.title && <h3 className="chat-question-title">{question.title}</h3>}
            <div className="chat-question-choices" role="group" aria-label="Answers">
              {question.choices.map((label, i) => (
                <button key={label} type="button" className={i === 0 ? "chat-choice chat-choice-ink" : "chat-choice"} disabled={answered} onClick={() => onChoose(label)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

function memberNames(messages: readonly ChatMessage[], me: readonly string[]): string[] {
  const mine = new Set(me.map((n) => n.toLowerCase()));
  const names = new Set<string>();
  for (const m of messages) {
    if (m.from === "source" && m.name) names.add(m.name.replace(/\s+/g, "-").replace(/^@/, ""));
    for (const s of parseMessage(m.text).segments) if (s.type === "mention" && !mine.has(s.name.toLowerCase())) names.add(s.name);
  }
  return [...names];
}

function Thread({ chat, evo, myNames }: { chat: ChatSummary; evo: Evo; myNames: string[] }) {
  const [messages, setMessages] = useState<StoredMessage[]>();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState("");
  const [cursor, setCursor] = useState(0);
  const [sending, setSending] = useState(false);
  const [members, setMembers] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const lastId = chat.last?.id;

  useEffect(() => {
    let live = true;
    api.chatMessages(chat.id).then(
      (all) => {
        if (!live) return;
        setMessages(all);
        setError(undefined);
      },
      (e) => live && setError(errorText(e)),
    );
    return () => {
      live = false;
    };
  }, [chat.id, lastId]);

  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView({ block: "end" });
  }, [messages?.length]);

  const shown = useMemo(() => (messages ?? []).map((m) => m.message), [messages]);
  const lastOwner = shown.reduce((at, m, i) => (m.from === "owner" ? i : at), -1);
  const names = useMemo(() => memberNames(shown, myNames), [shown, myNames]);
  const query = mentionQuery(draft, cursor);
  const suggestions = query === undefined ? [] : names.filter((n) => n.toLowerCase().startsWith(query.toLowerCase())).slice(0, 5);

  const send = async (text: string) => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await api.sendMessage(chat.id, body);
      setMessages(await api.chatMessages(chat.id));
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setSending(false);
    }
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (await send(draft)) setDraft("");
  };

  const pick = (name: string) => {
    const next = insertMention(draft, cursor, name);
    setDraft(next.text);
    setCursor(next.cursor);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab" && suggestions[0]) {
      e.preventDefault();
      pick(suggestions[0]);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  };

  return (
    <section className="chat-thread" aria-label={chat.source.name}>
      <header className="chat-thread-head">
        <div className="chat-thread-heading">
          <h1 className="chat-thread-title">{chat.source.name}</h1>
          <p className="chat-thread-members">{["you", ...names.map(at)].join(", ")}</p>
        </div>
        <div className="chat-members">
          <button type="button" className="chat-members-button" aria-expanded={members} onClick={() => setMembers((m) => !m)}>
            Members
          </button>
          {members && (
            <ul className="chat-members-list" aria-label="Members">
              <li>you</li>
              {names.map((n) => (
                <li key={n}>
                  <span className="chat-avatar chat-avatar-small" style={{ background: avatarColor(n) }} aria-hidden="true" />
                  {at(n)}
                </li>
              ))}
            </ul>
          )}
        </div>
      </header>
      {!messages && !error && <div className="spinner spinner-center" role="status" aria-label="Loading" />}
      <ol className="chat-messages" ref={list} aria-live="polite">
        {shown.map((m, i) => (
          <Message key={m.id} message={m} me={myNames} answered={i < lastOwner} evo={evo} onChoose={(label) => void send(label)} />
        ))}
      </ol>
      {error && (
        <p className="field-error chat-error" role="alert">
          {error}
        </p>
      )}
      <form className="chat-composer" onSubmit={submit}>
        {suggestions.length > 0 && (
          <ul className="suggestions" role="listbox" aria-label="Mention">
            {suggestions.map((n) => (
              <li key={n}>
                <button type="button" role="option" aria-selected={false} className="suggestion" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(n)}>
                  @{n}
                </button>
              </li>
            ))}
          </ul>
        )}
        <textarea
          ref={input}
          rows={2}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder="Message"
          aria-label="Message"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setCursor(e.target.selectionStart);
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
          onKeyDown={onKey}
        />
        <button type="submit" className="chat-send" aria-label="Send" disabled={!draft.trim() || sending} aria-busy={sending}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>
    </section>
  );
}

type RowsProps = { evo: Evo; snapshot: Snapshot; selected?: string; showTime?: boolean; onOpen(id: string): void };

function ChatList({ evo, snapshot, selected, showTime, onOpen }: RowsProps) {
  const myNames = snapshot.settings.myNames;
  return (
    <ul className="chat-rows">
      {sortChats(snapshot.chats).map((c) => {
        const mentioned = c.last !== null && c.last.from === "source" && mentionsMe(c.last.text, myNames);
        return (
          <li key={c.id}>
            <button
              type="button"
              className={`chat-row row-chat${c.id === selected ? " chat-row-selected" : ""}`}
              aria-current={c.id === selected ? "true" : undefined}
              onClick={() => onOpen(c.id)}
            >
              <span className="chat-row-top">
                <span className="chat-row-title">{c.source.name}</span>
                {mentioned && (
                  <span className="chat-badge" aria-label="Mentions you">
                    @
                  </span>
                )}
                {showTime && c.last && (
                  <time className="chat-row-time" dateTime={c.last.sent_at}>
                    {ago(c.last.sent_at, evo.now)}
                  </time>
                )}
              </span>
              {c.last && <span className="chat-row-last">{preview(c.last, c)}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function ChatRows({ evo, snapshot, onOpen }: { evo: Evo; snapshot: Snapshot; onOpen(id: string): void }) {
  if (snapshot.chats.length === 0) return <Empty text="No chats" />;
  return (
    <div className="tray-chats">
      <ChatList evo={evo} snapshot={snapshot} showTime onOpen={onOpen} />
    </div>
  );
}

function chatFromHash(): string | undefined {
  const raw = window.location.hash.slice(1);
  if (!raw) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export function ChatWindow() {
  const evo = useEvo();
  const { snapshot } = evo;
  const [openId, setOpenId] = useState(chatFromHash);

  useEffect(() => {
    const unlisten = onChat(setOpenId);
    return () => void unlisten.then((f) => f());
  }, []);

  if (!snapshot) return <div className="chat-window" />;
  const chat = snapshot.chats.find((c) => c.id === openId) ?? sortChats(snapshot.chats)[0];
  return (
    <div className="chat-window">
      <nav className="chat-nav" aria-label="Chats">
        <h1 className="chat-nav-title">Chats</h1>
        {snapshot.chats.length === 0 ? <Empty text="No chats" /> : <ChatList evo={evo} snapshot={snapshot} selected={chat?.id} onOpen={setOpenId} />}
      </nav>
      {chat ? <Thread key={chat.id} chat={chat} evo={evo} myNames={snapshot.settings.myNames} /> : <Empty text="No chats yet" />}
      {evo.error && (
        <div className="toast toast-panel" role="alert">
          {evo.error}
        </div>
      )}
    </div>
  );
}
