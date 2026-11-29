export type Bucket = { used: number; reserved: number; requests: number };
export type UsageState = {
  buckets: Record<string, Bucket>;
  reservations: Record<
    string,
    { scopes: string[]; hour: string; day: string; amount: number }
  >;
  updatedAt: string;
};
export const limits = {
  browserHour: 100000,
  browserDay: 200000,
  ipHour: 180000,
  ipDay: 400000,
  globalHour: 300000,
  globalDay: 600000,
};
export function emptyUsage(): UsageState {
  return { buckets: {}, reservations: {}, updatedAt: "" };
}
export function used(bucket?: Bucket) {
  return bucket ? bucket.used + bucket.reserved : 0;
}
export function reserve(
  state: UsageState,
  id: string,
  visitor: string,
  ip: string,
  amount: number,
  now = new Date(),
) {
  const hour = now.toISOString().slice(0, 13),
    day = now.toISOString().slice(0, 10);
  const scopes = ["browser:" + visitor, "ip:" + ip, "global"];
  const caps = [
    [limits.browserHour, limits.browserDay],
    [limits.ipHour, limits.ipDay],
    [limits.globalHour, limits.globalDay],
  ];
  scopes.forEach((scope, i) => {
    if (used(state.buckets[`${scope}/h/${hour}`]) + amount > caps[i][0])
      throw new Error(
        i === 2
          ? "全站本小时额度已用完，请稍后再试"
          : "当前使用者或网络本小时额度已用完，请稍后再试",
      );
    if (used(state.buckets[`${scope}/d/${day}`]) + amount > caps[i][1])
      throw new Error(
        i === 2
          ? "全站今天的额度已用完，请明天再试"
          : "当前使用者或网络今天的额度已用完，请明天再试",
      );
  });
  for (const scope of scopes)
    for (const [period, key] of [
      ["h", hour],
      ["d", day],
    ]) {
      const b = (state.buckets[`${scope}/${period}/${key}`] ||= {
        used: 0,
        reserved: 0,
        requests: 0,
      });
      b.reserved += amount;
      b.requests++;
    }
  state.reservations[id] = { scopes, hour, day, amount };
  const cutoff = new Date(now.getTime() - 8 * 86400000)
    .toISOString()
    .slice(0, 10);
  for (const key of Object.keys(state.buckets))
    if (key.split("/")[2].slice(0, 10) < cutoff) delete state.buckets[key];
  for (const [key, reservation] of Object.entries(state.reservations))
    if (reservation.day < cutoff) delete state.reservations[key];
  state.updatedAt = now.toISOString();
}
export function settle(state: UsageState, id: string, actual: number) {
  const r = state.reservations[id];
  if (!r) return;
  for (const scope of r.scopes)
    for (const [period, key] of [
      ["h", r.hour],
      ["d", r.day],
    ]) {
      const b = state.buckets[`${scope}/${period}/${key}`];
      if (b) {
        b.reserved = Math.max(0, b.reserved - r.amount);
        b.used += Math.max(0, actual);
      }
    }
  delete state.reservations[id];
  state.updatedAt = new Date().toISOString();
}
export function usageReport(state: UsageState, now = new Date()) {
  const day = now.toISOString().slice(0, 10),
    hour = now.toISOString().slice(0, 13);
  const scopes = [
    ...new Set(Object.keys(state.buckets).map((k) => k.split("/")[0])),
  ];
  return {
    limits,
    updatedAt: state.updatedAt,
    pending: Object.keys(state.reservations).length,
    rows: scopes.map((scope) => {
      const daily = Array.from({ length: 7 }, (_, i) => {
        const date = new Date(now.getTime() - i * 86400000)
          .toISOString()
          .slice(0, 10);
        return { date, tokens: used(state.buckets[`${scope}/d/${date}`]) };
      });
      const cap =
        scope === "global"
          ? limits.globalDay
          : scope.startsWith("ip:")
          ? limits.ipDay
          : limits.browserDay;
      let streak = 0;
      // Include today's partial day only if it has already reached the threshold.
      for (const d of daily.slice(daily[0].tokens >= cap * 0.7 ? 0 : 1)) {
        if (d.tokens < cap * 0.7) break;
        streak++;
      }
      return {
        scope,
        hour: used(state.buckets[`${scope}/h/${hour}`]),
        day: used(state.buckets[`${scope}/d/${day}`]),
        reserved: state.buckets[`${scope}/d/${day}`]?.reserved || 0,
        requests: state.buckets[`${scope}/d/${day}`]?.requests || 0,
        daily,
        streak,
        high: streak >= 3,
      };
    }),
  };
}
