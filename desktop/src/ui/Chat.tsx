import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api, errorText } from "../bridge.ts";
import { insertMention, mentionQuery, mentionsMe, parseMessage, type Segment } from "../model/chat.ts";
import { ago } from "../model/time.ts";
import type { ChatMessage, ChatSummary, Snapshot, StoredMessage } from "../model/types.ts";
import { BackIcon, FileIcon } from "./icons.tsx";
import type { Evo } from "./useEvo.ts";

const MAX_MESSAGE_CHARS = 8000;

function Empty({ text }: { text: string }) {
  return <p className="empty">{text}</p>;
}

function preview(m: ChatMessage): string {
  return parseMessage(m.text)
    .segments.map((s) => (s.type === "text" ? s.text : s.type === "mention" ? `@${s.name}` : s.type === "file" ? s.name : s.label))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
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
        <button type="button" className="file-chip" onClick={() => evo.run(() => api.openUrl(segment.url))} title={segment.url}>
          <FileIcon size={14} />
          <span>{segment.name}</span>
        </button>
      );
  }
}

type BubbleProps = {
  message: ChatMessage;
  me: readonly string[];
  answered: boolean;
  evo: Evo;
  onChoose(label: string): void;
};

function Bubble({ message, me, answered, evo, onChoose }: BubbleProps) {
  const parsed = useMemo(() => parseMessage(message.text, me), [message.text, me]);
  const mine = message.from === "owner";
  const mentioned = !mine && parsed.segments.some((s) => s.type === "mention" && s.me);
  return (
    <li className={`bubble-row ${mine ? "bubble-row-mine" : ""}`}>
      <div className={`bubble ${mine ? "bubble-mine" : ""} ${mentioned ? "bubble-mentioned" : ""}`}>
        {!mine && message.name && <span className="bubble-name">{message.name}</span>}
        <p className="bubble-text">
          {parsed.segments.map((s, i) => (
            <SegmentView key={i} segment={s} evo={evo} />
          ))}
        </p>
        {parsed.choices.length > 0 && (
          <div className="choices" role="group" aria-label="Answers">
            {parsed.choices.map((label) => (
              <button key={label} type="button" className="button button-quiet button-small" disabled={answered} onClick={() => onChoose(label)}>
                {label}
              </button>
            ))}
          </div>
        )}
        <time className="bubble-time" dateTime={message.sent_at}>
          {ago(message.sent_at, evo.now)}
        </time>
      </div>
    </li>
  );
}

function mentionNames(messages: readonly ChatMessage[], chat: ChatSummary): string[] {
  const names = new Set<string>([chat.source.name.replace(/\s+/g, "-")]);
  for (const m of messages) if (m.from === "source" && m.name) names.add(m.name.replace(/\s+/g, "-"));
  return [...names];
}

function Thread({ chat, evo, myNames, onBack }: { chat: ChatSummary; evo: Evo; myNames: string[]; onBack(): void }) {
  const [messages, setMessages] = useState<StoredMessage[]>();
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState("");
  const [cursor, setCursor] = useState(0);
  const [sending, setSending] = useState(false);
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
  const names = useMemo(() => mentionNames(shown, chat), [shown, chat]);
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
    <section className="thread" aria-label={chat.source.name}>
      <header className="thread-head">
        <button type="button" className="icon-button" aria-label="Back to chats" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="avatar" aria-hidden="true">
          {chat.source.name.slice(0, 1).toUpperCase()}
        </span>
        <span className="row-title">{chat.source.name}</span>
      </header>
      {!messages && !error && <div className="spinner spinner-center" role="status" aria-label="Loading" />}
      <ol className="bubbles" ref={list} aria-live="polite">
        {shown.map((m, i) => (
          <Bubble key={m.id} message={m} me={myNames} answered={i < lastOwner} evo={evo} onChoose={(label) => void send(label)} />
        ))}
      </ol>
      {error && (
        <p className="field-error thread-error" role="alert">
          {error}
        </p>
      )}
      <form className="composer" onSubmit={submit}>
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
          placeholder={`Message ${chat.source.name}`}
          aria-label="Message"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setCursor(e.target.selectionStart);
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
          onKeyDown={onKey}
        />
        <button type="submit" className="button button-primary" disabled={!draft.trim() || sending} aria-busy={sending}>
          Send
        </button>
      </form>
    </section>
  );
}

export function Chats({ evo, snapshot }: { evo: Evo; snapshot: Snapshot }) {
  const [openId, setOpenId] = useState<string>();
  const myNames = snapshot.settings.myNames;
  const chat = snapshot.chats.find((c) => c.id === openId);
  if (chat) return <Thread chat={chat} evo={evo} myNames={myNames} onBack={() => setOpenId(undefined)} />;
  if (snapshot.chats.length === 0) return <Empty text="No chats" />;
  const sorted = [...snapshot.chats].sort((a, b) => (b.last?.sent_at ?? "").localeCompare(a.last?.sent_at ?? ""));
  return (
    <ul className="rows">
      {sorted.map((c) => {
        const mentioned = c.last !== null && c.last.from === "source" && mentionsMe(c.last.text, myNames);
        return (
          <li key={c.id}>
            <button type="button" className="row row-chat row-button" onClick={() => setOpenId(c.id)}>
              <span className="avatar" aria-hidden="true">
                {c.source.name.slice(0, 1).toUpperCase()}
              </span>
              <span className="row-main">
                <span className="row-title">{c.source.name}</span>
                {c.last && (
                  <span className="row-sub">
                    {c.last.from === "owner" ? "You: " : ""}
                    {preview(c.last)}
                  </span>
                )}
              </span>
              {mentioned && <span className="chip chip-accent">@you</span>}
              {c.last && (
                <time className="row-time" dateTime={c.last.sent_at}>
                  {ago(c.last.sent_at, evo.now)}
                </time>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
