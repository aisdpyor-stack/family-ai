import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { issueSession, readSession } from "../app/family/auth";
import { createGeminiParser } from "../app/family/stream";
import {
  emptyUsage,
  reserve,
  settle,
  usageReport,
  limits,
} from "../app/family/usage-policy";
process.env.FAMILY_ADMIN_PASSWORD = "local-test-only-secret-not-for-production";
const visitor = "12345678-1234-1234-1234-123456789012";
const token = issueSession("chat", visitor);
const request = new NextRequest("https://example.com", {
  headers: { Cookie: "family_chat_session=" + token },
});
assert.equal(readSession(request, "chat")?.visitor, visitor);
assert.equal(readSession(request, "admin"), null);
assert.equal(
  readSession(
    new NextRequest("https://example.com", {
      headers: { Cookie: "family_chat_session=" + token + "x" },
    }),
    "chat",
  ),
  null,
);
let text = "",
  tokens = 0;
const parse = createGeminiParser(
  (t) => (text += t),
  (u) => (tokens = u.totalTokenCount || 0),
);
const events =
  'data: {"candidates":[{"content":{"parts":[{"text":"hidden","thought":true},{"text":"你好"}]}}]}\r\n\r\ndata: {"usageMetadata":{"totalTokenCount":42}}';
for (const c of events) parse(c);
parse("", true);
assert.equal(text, "你好");
assert.equal(tokens, 42);
const state = emptyUsage();
const now = new Date("2026-11-29T10:01:00Z");
reserve(state, "a", visitor, "network", 40000, now);
reserve(state, "b", visitor, "network", 40000, now);
assert.throws(
  () => reserve(state, "c", visitor, "network", 40000, now),
  /额度/,
);
settle(state, "a", 1000);
settle(state, "a", 1000);
assert.equal(state.buckets[`browser:${visitor}/h/2026-11-29T10`].used, 1000);
assert.equal(
  state.buckets[`browser:${visitor}/h/2026-11-29T10`].reserved,
  40000,
);
reserve(state, "d", "other-browser", "network", 50000, now);
assert.throws(
  () => reserve(state, "e", "incognito", "network", 100000, now),
  /额度/,
);
for (const day of ["2026-11-26", "2026-11-27", "2026-11-28"])
  state.buckets[`browser:${visitor}/d/${day}`] = {
    used: limits.browserDay * 0.8,
    reserved: 0,
    requests: 10,
  };
assert.equal(
  usageReport(state, now).rows.find((r) => r.scope === `browser:${visitor}`)
    ?.high,
  true,
);
const global = emptyUsage();
reserve(global, "all", "x", "n", 10000, now);
global.buckets["global/h/2026-11-29T10"].used = limits.globalHour;
assert.throws(
  () => reserve(global, "new", "new-browser", "new-network", 1000, now),
  /全站/,
);
console.log(
  "PASS: signed sessions, role isolation, tampering, fragmented SSE, hidden reasoning, token totals, concurrent reservations, idempotent settlement, IP/global caps, three-day alerts.",
);
