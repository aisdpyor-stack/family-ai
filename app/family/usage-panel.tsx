"use client";
import { useCallback, useEffect, useState } from "react";
import type { usageReport } from "./usage-policy";
import styles from "./family.module.scss";
type Report = ReturnType<typeof usageReport>;
export default function UsagePanel() {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/family/usage", { cache: "no-store" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error);
      setData(d);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "读取失败");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <section className={styles.usage}>
      <h2>Token 用量与限额</h2>
      <button onClick={() => void load()}>刷新用量</button>
      <p>
        浏览器：每小时 100,000 / 每天 200,000；同 IP：每小时 180,000 / 每天
        400,000；全站：每小时 300,000 / 每天 600,000。
      </p>
      <p>
        按 UTC
        整点、零点重置。发送前预占输入与最大输出额度，完成后按模型报告结算，含推理
        Token；中断或缺少报告时按预占量计入。连续 3 天达到日额度的 70% 会标记。
      </p>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {data && (
        <>
          <p>
            待结算请求：{data.pending} · 最近更新：
            {data.updatedAt
              ? new Date(data.updatedAt).toLocaleString()
              : "暂无"}
          </p>
          <div className={styles.usageTable}>
            <table>
              <thead>
                <tr>
                  <th>使用者 / 网络</th>
                  <th>本小时</th>
                  <th>今天</th>
                  <th>预占</th>
                  <th>今日请求</th>
                  <th>高用量</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.scope}>
                    <td>
                      {r.scope === "global"
                        ? "全站"
                        : r.scope.startsWith("browser:")
                        ? "浏览器 " + r.scope.slice(8, 14)
                        : "网络 " + r.scope.slice(3, 9)}
                    </td>
                    <td>{r.hour.toLocaleString()}</td>
                    <td>{r.day.toLocaleString()}</td>
                    <td>{r.reserved.toLocaleString()}</td>
                    <td>{r.requests}</td>
                    <td>{r.high ? `⚠ 连续 ${r.streak} 天` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            网络编号是 IP 的加密标识；同一网络的家人共用 IP
            额度。无痕窗口可以换浏览器编号，但不会绕过同 IP 和全站额度。
          </p>
        </>
      )}
    </section>
  );
}
