"use client";
import { useEffect, useRef, useState, FormEvent } from "react";
import { get, set } from "idb-keyval";
import { Login, Text } from "./ui";
import styles from "./family.module.scss";
import type { Attachment } from "./media";
import { mediaBytes, MAX_MEDIA_BYTES } from "./media";
import { Attachments, MediaControls } from "./attachments";
import {
  AUDIO_PROMPT,
  IMAGE_PROMPT,
  visibleMessageText,
  attachmentTitle,
} from "./message-display";
type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: boolean;
  attachments?: Attachment[];
  autoPrompt?: boolean;
};
type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: number;
};
const KEY = "family-simple-chat-v1";
function fresh(): Conversation {
  return {
    id: crypto.randomUUID(),
    title: "新的聊天",
    messages: [],
    updatedAt: Date.now(),
  };
}
export default function FamilyChat() {
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const current = conversations.find((c) => c.id === selected);
  useEffect(() => {
    let active = true;
    Promise.all([
      fetch("/api/family/session").then((r) => r.json()),
      get(KEY).catch(() => null),
    ])
      .then(async ([auth, stored]) => {
        let items: Conversation[] = Array.isArray(stored) ? stored : [];
        if (!stored) {
          const legacy = await get("chat-next-web-store").catch(() => null);
          try {
            const state =
              typeof legacy === "string" ? JSON.parse(legacy) : legacy;
            items = (state?.state?.sessions || []).map((s: any) => ({
              id: crypto.randomUUID(),
              title: s.topic || "以前的聊天",
              updatedAt: s.lastUpdate || Date.now(),
              messages: (s.messages || [])
                .filter(
                  (m: any) =>
                    ["user", "assistant"].includes(m.role) &&
                    typeof m.content === "string" &&
                    m.content,
                )
                .map((m: any) => ({
                  id: m.id || crypto.randomUUID(),
                  role: m.role,
                  text: m.content,
                })),
            }));
          } catch {
            /* Old records remain untouched. */
          }
        }
        if (!active) return;
        if (!items.length) items = [fresh()];
        setConversations(items);
        setSelected(items[0].id);
        setUnlocked(!!auth.chat);
        setReady(true);
      })
      .catch(() => {
        if (active) {
          const c = fresh();
          setConversations([c]);
          setSelected(c.id);
          setReady(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (ready)
      set(KEY, conversations).catch(() =>
        setError("浏览器暂时无法保存本机历史，请勿关闭页面。"),
      );
  }, [conversations, ready]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [current?.messages]);
  function updateMessages(
    id: string,
    update: (messages: Message[]) => Message[],
  ) {
    setConversations((all) =>
      all.map((c) =>
        c.id === id
          ? { ...c, messages: update(c.messages), updatedAt: Date.now() }
          : c,
      ),
    );
  }
  async function send(event: FormEvent) {
    event.preventDefault();
    if (
      (!draft.trim() && !attachments.length) ||
      sending.current ||
      mediaBusy ||
      !current
    )
      return;
    const contextAttachments = [
      ...current.messages
        .filter((m) => !m.error)
        .slice(-38)
        .flatMap((m) => m.attachments || []),
      ...attachments,
    ];
    if (mediaBytes(contextAttachments) > MAX_MEDIA_BYTES) {
      setError("当前对话附件较多，请开启新对话后再发送。");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    const originalDraft = draft;
    const selectedAttachments = attachments;
    const question =
      draft.trim() ||
      (attachments.some((a) => a.mimeType.startsWith("audio/"))
        ? AUDIO_PROMPT
        : IMAGE_PROMPT);
    const conversation = current.id;
    const user: Message = {
      id: crypto.randomUUID(),
      role: "user",
      text: question,
      attachments: selectedAttachments,
      autoPrompt: !originalDraft.trim(),
    };
    const assistant: Message = {
      id: crypto.randomUUID(),
      role: "assistant",
      text: "",
    };
    const messages = [
      ...current.messages.filter((m) => !m.error && m.text),
      user,
    ].slice(-39);
    while (messages[0]?.role === "assistant") messages.shift();
    setDraft("");
    setAttachments([]);
    setConversations((all) =>
      all.map((c) =>
        c.id === conversation
          ? {
              ...c,
              title: c.messages.length
                ? c.title
                : originalDraft.trim()
                ? question.slice(0, 24)
                : attachmentTitle(selectedAttachments),
              messages: [...c.messages, user, assistant],
              updatedAt: Date.now(),
            }
          : c,
      ),
    );
    let answer = "";
    let finished = false;
    let responseError = "";
    try {
      const res = await fetch("/api/family/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversation,
          messages: messages.map(({ role, text, attachments }) => ({
            role,
            text,
            attachments,
          })),
        }),
      });
      if (!res.ok) {
        if (res.status === 401) setUnlocked(false);
        throw new Error((await res.json()).error || "暂时无法发送，请重试");
      }
      if (!res.body) throw new Error("连接已断开，请重新发送");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let pending = "";
      function consume(line: string) {
        if (!line.trim()) return;
        const event = JSON.parse(line);
        if (event.type === "delta") {
          answer += event.text;
          updateMessages(conversation, (all) =>
            all.map((m) =>
              m.id === assistant.id ? { ...m, text: answer } : m,
            ),
          );
        }
        if (event.type === "error") {
          responseError = event.error;
          setError(event.error);
          updateMessages(conversation, (all) =>
            all.map((m) => (m.id === assistant.id ? { ...m, error: true } : m)),
          );
        }
        if (event.type === "done") {
          finished = true;
          if (!event.archived)
            setError("回答已收到，但后台记录未能完整保存，请联系站长。");
        }
      }
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const lines = pending.split("\n");
        pending = lines.pop() || "";
        lines.forEach(consume);
      }
      pending += decoder.decode();
      if (pending) consume(pending);
      if (!finished) throw new Error("连接中断，回答可能不完整，请重试");
      if (responseError && !answer) throw new Error(responseError);
    } catch (e) {
      setError(e instanceof Error ? e.message : "连接失败，请重试");
      updateMessages(conversation, (all) =>
        all.map((m) =>
          m.id === assistant.id ? { ...m, text: answer, error: true } : m,
        ),
      );
      if (!answer) {
        setDraft(originalDraft);
        setAttachments(selectedAttachments);
        updateMessages(conversation, (all) =>
          all.filter((m) => m.id !== user.id && m.id !== assistant.id),
        );
      }
    } finally {
      sending.current = false;
      setBusy(false);
      input.current?.focus();
    }
  }
  if (!ready)
    return (
      <main className={styles.app}>
        <div className={styles.loading}>正在准备…</div>
      </main>
    );
  if (!unlocked) return <Login onLogin={() => setUnlocked(true)} />;
  return (
    <main className={styles.app}>
      <header className={styles.header}>
        <div>
          <strong>
            Family AI <span aria-hidden="true">✳</span>
          </strong>
          <small>随时问，慢慢聊。</small>
        </div>
        <nav aria-label="聊天操作">
          <button
            disabled={busy || mediaBusy}
            onClick={() => setHistory((h) => !h)}
          >
            历史聊天
          </button>
          <button
            disabled={busy || mediaBusy}
            onClick={() => {
              const c = fresh();
              setConversations((all) => [c, ...all]);
              setSelected(c.id);
              setDraft("");
              setAttachments([]);
              setError("");
              setHistory(false);
              input.current?.focus();
            }}
          >
            ＋ 新对话
          </button>
        </nav>
      </header>
      {history && (
        <section className={styles.history} aria-label="本机历史聊天">
          {conversations.map((c) => (
            <button
              key={c.id}
              disabled={busy || mediaBusy}
              aria-pressed={selected === c.id}
              onClick={() => {
                setSelected(c.id);
                setDraft("");
                setAttachments([]);
                setError("");
                setHistory(false);
              }}
            >
              {c.messages[0]?.attachments?.length &&
              !visibleMessageText(c.messages[0])
                ? attachmentTitle(c.messages[0].attachments)
                : c.title}
              <small>{new Date(c.updatedAt).toLocaleDateString()}</small>
            </button>
          ))}
        </section>
      )}
      <section
        className={styles.messages}
        aria-label="对话记录"
        aria-busy={busy}
      >
        <div className={styles.thread}>
          {!current?.messages.length && (
            <div className={styles.welcome}>
              <span aria-hidden="true">✳</span>
              <h1>今天想聊点什么？</h1>
              <p>生活里的小问题，或一个突然冒出的想法。</p>
            </div>
          )}
          {current?.messages.map((m) => (
            <article
              key={m.id}
              className={m.role === "user" ? styles.user : styles.assistant}
              aria-label={m.role === "user" ? "你的消息" : "AI 回答"}
            >
              <span className={styles.speaker}>
                {m.role === "user" ? "你" : "Family AI"}
              </span>
              {m.attachments?.length ? (
                <Attachments items={m.attachments} />
              ) : null}
              {visibleMessageText(m) ? (
                <Text text={visibleMessageText(m)} />
              ) : m.role === "user" && m.attachments?.length ? null : busy &&
                !m.error ? (
                <p className={styles.thinking} role="status">
                  正在想一想<span>…</span>
                </p>
              ) : (
                <p className={styles.muted}>这次没有完成回答。</p>
              )}
            </article>
          ))}
          <div ref={bottom} />
        </div>
      </section>
      <footer className={styles.composer}>
        {attachments.length ? (
          <Attachments
            items={attachments}
            remove={
              busy || mediaBusy
                ? undefined
                : (id) =>
                    setAttachments((all) => all.filter((a) => a.id !== id))
            }
          />
        ) : null}
        <MediaControls
          items={attachments}
          onChange={setAttachments}
          disabled={busy}
          onProcessing={setMediaBusy}
          onError={setError}
        />
        <form onSubmit={send}>
          <label className={styles.srOnly} htmlFor="message">
            输入消息
          </label>
          <textarea
            ref={input}
            id="message"
            value={draft}
            maxLength={20000}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="在这里输入你的问题…"
            rows={2}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault();
                void send(e);
              }
            }}
          />
          <button
            className={styles.primary}
            disabled={
              busy || mediaBusy || (!draft.trim() && !attachments.length)
            }
            type="submit"
          >
            {busy ? "回答中…" : "发送 ↑"}
          </button>
        </form>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <p className={styles.footnote}>Enter 发送 · Shift + Enter 换行</p>
      </footer>
    </main>
  );
}
