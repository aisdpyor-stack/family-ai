import { NextRequest } from "next/server";
import {
  CHAT_COOKIE,
  ADMIN_COOKIE,
  cookieOptions,
  equal,
  issueSession,
  json,
  readSession,
  sameOrigin,
} from "@/app/family/auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  return json({
    chat: !!readSession(req, "chat"),
    admin: !!readSession(req, "admin"),
  });
}
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "请求来源无效" }, 403);
  try {
    const body = await req.json();
    if (typeof body.password !== "string" || body.password.length > 256)
      return json({ error: "请输入密码" }, 400);
    const admin = body.mode === "admin";
    const passwords = admin
      ? [process.env.FAMILY_ADMIN_PASSWORD || ""]
      : (process.env.CODE || "")
          .split(",")
          .map((p) => p.trim())
          .filter(Boolean);
    if (!passwords.some((p) => p && equal(p, body.password)))
      return json({ error: "密码不正确，请再试一次" }, 401);
    const role = admin ? "admin" : "chat";
    const res = json({ ok: true });
    res.cookies.set(
      admin ? ADMIN_COOKIE : CHAT_COOKIE,
      issueSession(role, readSession(req, role)?.visitor),
      { ...cookieOptions, maxAge: admin ? 8 * 3600 : 7 * 86400 },
    );
    return res;
  } catch {
    return json({ error: "暂时无法登录，请稍后重试" }, 503);
  }
}
export async function DELETE(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "请求来源无效" }, 403);
  const res = json({ ok: true });
  const admin = req.nextUrl.searchParams.get("mode") === "admin";
  res.cookies.set(admin ? ADMIN_COOKIE : CHAT_COOKIE, "", {
    ...cookieOptions,
    maxAge: 0,
  });
  return res;
}
