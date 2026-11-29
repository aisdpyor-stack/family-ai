"use client";
import { useEffect, useState } from "react";
import type { Turn } from "./archive";
import { Login, Text } from "./ui";
import styles from "./family.module.scss";
import UsagePanel from "./usage-panel";
import { Attachments } from "./attachments";
type Entry = { key: string; updatedAt: string; turns: number };
export default function Admin() {
  const [auth, setAuth] = useState<boolean | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [turnCursor, setTurnCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [usage, setUsage] = useState(false);
  async function request(url: string) {
    const res = await fetch(url, { cache: "no-store" });
    const data = await res.json();
    if (res.status === 401) setAuth(false);
    if (!res.ok) throw new Error(data.error);
    return data;
  }
  async function load(next?: string) {
    setBusy(true);
    setError("");
    try {
      const data = await request(
        "/api/family/archive" +
          (next ? "?cursor=" + encodeURIComponent(next) : ""),
      );
      setEntries((old) => {
        const merged = new Map((next ? old : []).map((e) => [e.key, e]));
        for (const e of data.conversations) {
          const previous = merged.get(e.key);
          merged.set(
            e.key,
            previous
              ? {
                  ...e,
                  turns: previous.turns + e.turns,
                  updatedAt:
                    previous.updatedAt > e.updatedAt
                      ? previous.updatedAt
                      : e.updatedAt,
                }
              : e,
          );
        }
        return [...merged.values()].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        );
      });
      setCursor(data.cursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败");
    } finally {
      setBusy(false);
    }
  }
  async function open(key: string, next?: string) {
    setBusy(true);
    setError("");
    if (!next) {
      setSelected(key);
      setTurns([]);
    }
    try {
      const data = await request(
        "/api/family/archive?conversation=" +
          encodeURIComponent(key) +
          (next ? "&cursor=" + encodeURIComponent(next) : ""),
      );
      setTurns((old) => (next ? [...old, ...data.turns] : data.turns));
      setTurnCursor(data.cursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    fetch("/api/family/session")
      .then((r) => r.json())
      .then((d) => setAuth(!!d.admin))
      .catch(() => setAuth(false));
  }, []);
  useEffect(() => {
    if (auth) void load();
  }, [auth]); // eslint-disable-line react-hooks/exhaustive-deps
  if (auth === null)
    return (
      <main className={styles.app}>
        <div className={styles.loading}>正在连接后台…</div>
      </main>
    );
  if (!auth) return <Login admin onLogin={() => setAuth(true)} />;
  return (
    <main className={styles.app}>
      <header className={styles.header}>
        <div>
          <strong>聊天记录后台</strong>
          <small>仅记录补丁启用后发送的消息。</small>
        </div>
        <nav>
          <button onClick={() => setUsage((v) => !v)}>
            {usage ? "聊天记录" : "Token 用量"}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              void load();
              if (selected) void open(selected);
            }}
          >
            刷新
          </button>
          <button
            onClick={async () => {
              await fetch("/api/family/session?mode=admin", {
                method: "DELETE",
              });
              setAuth(false);
              setEntries([]);
              setTurns([]);
            }}
          >
            退出
          </button>
        </nav>
      </header>
      {usage ? (
        <UsagePanel />
      ) : (
        <div className={styles.adminBody}>
          <aside className={styles.archiveList}>
            <h2>对话</h2>
            {!entries.length && !busy && <p>暂无记录。</p>}
            {entries.map((e) => (
              <button
                key={e.key}
                disabled={busy}
                aria-pressed={selected === e.key}
                onClick={() => void open(e.key)}
              >
                <strong>访客 {e.key.split("/")[0].slice(0, 6)}</strong>
                <span>{new Date(e.updatedAt).toLocaleString()}</span>
                <small>
                  {e.turns} 轮 · {e.key.split("/")[1].slice(0, 8)}
                </small>
              </button>
            ))}
            {cursor && (
              <button disabled={busy} onClick={() => void load(cursor)}>
                加载更多对话
              </button>
            )}
          </aside>
          <section className={styles.archiveDetail} aria-label="保存的聊天记录">
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            {busy && <p role="status">正在读取…</p>}
            {!selected && (
              <p>
                选择一段对话查看问题与回答。访客编号只区分浏览器，不代表真实身份。
              </p>
            )}
            {turns.map((t) => (
              <div key={t.id} className={styles.savedTurn}>
                <p className={styles.muted}>
                  {new Date(t.createdAt).toLocaleString()} · {t.model} ·{" "}
                  {t.status === "complete"
                    ? "已完成"
                    : t.status === "pending"
                    ? "等待回答 / 连接中断"
                    : "未完成"}
                </p>
                <article className={styles.user}>
                  <span className={styles.speaker}>提问</span>
                  <Text text={t.question} />
                  {t.attachments?.length ? (
                    <Attachments
                      items={t.attachments}
                      sources={Object.fromEntries(
                        t.attachments.map((a) => [
                          a.id,
                          `/api/family/attachment?path=${encodeURIComponent(
                            t.archivePath || "",
                          )}&id=${encodeURIComponent(a.id)}`,
                        ]),
                      )}
                    />
                  ) : null}
                </article>
                <article className={styles.assistant}>
                  <span className={styles.speaker}>AI 回答</span>
                  {t.tokens && (
                    <p className={styles.muted}>
                      Token：{t.tokens.total.toLocaleString()} · 输入{" "}
                      {t.tokens.input.toLocaleString()} · 输出{" "}
                      {t.tokens.output.toLocaleString()} · 推理{" "}
                      {t.tokens.thinking.toLocaleString()}
                      {t.tokens.estimated ? "（保守预估）" : ""}
                    </p>
                  )}
                  {t.answer ? <Text text={t.answer} /> : <p>暂无回答。</p>}
                  {t.error && <p>{t.error}</p>}
                </article>
              </div>
            ))}
            {turnCursor && (
              <button
                disabled={busy}
                onClick={() => void open(selected, turnCursor)}
              >
                加载后续记录
              </button>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
