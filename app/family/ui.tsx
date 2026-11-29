"use client";
import { FormEvent, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./family.module.scss";
export function Text({ text }: { text: string }) {
  return (
    <div className={styles.markdown}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
export function Login({
  admin = false,
  onLogin,
}: {
  admin?: boolean;
  onLogin: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/family/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, mode: admin ? "admin" : "chat" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setPassword("");
      onLogin();
    } catch (e) {
      setError(e instanceof Error ? e.message : "暂时无法连接，请重试");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={styles.app}>
      <div className={styles.gate}>
        <div className={styles.logo} aria-hidden="true">
          ✳
        </div>
        <p className={styles.eyebrow}>
          {admin ? "PRIVATE ARCHIVE" : "A LITTLE HELP, EVERY DAY"}
        </p>
        <h1>{admin ? "聊天记录后台" : "欢迎回家"}</h1>
        <p className={styles.subtitle}>
          {admin ? "请输入独立的管理员密码。" : "输入密码，开始和 AI 聊天。"}
        </p>
        <form onSubmit={submit}>
          <label htmlFor="family-password">
            {admin ? "管理员密码" : "访问密码"}
          </label>
          <input
            id="family-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={admin ? "current-password" : "off"}
            inputMode={admin ? "text" : "numeric"}
            autoFocus
            aria-describedby="password-help"
            required
          />
          <p id="password-help" className={styles.hint}>
            {admin ? (
              "普通聊天密码不能用于查看后台。"
            ) : (
              <>
                密码是 <strong>88888888</strong>（八个 8）
              </>
            )}
          </p>
          <button className={styles.primary} disabled={busy || !password}>
            {busy ? "正在进入…" : admin ? "登录后台" : "下一步 →"}
          </button>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
        </form>
        {!admin && (
          <p className={styles.notice}>
            发送的问题和 AI 回答会保存，供站长在后台查看。
            <br />
            继续进入即表示你知悉这一点。
          </p>
        )}
      </div>
    </main>
  );
}
