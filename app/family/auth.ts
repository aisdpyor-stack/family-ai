import { createHmac, createHash, timingSafeEqual, randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const CHAT_COOKIE = "family_chat_session";
export const ADMIN_COOKIE = "family_admin_session";
type Session = { role: "chat" | "admin"; visitor: string; exp: number };
function secret() {
  const value = process.env.FAMILY_ADMIN_PASSWORD;
  if (!value || value.length < 24)
    throw new Error("Administrator credential is not configured");
  return value;
}
export function equal(a: string, b: string) {
  return timingSafeEqual(
    createHash("sha256").update(a).digest(),
    createHash("sha256").update(b).digest(),
  );
}
export function issueSession(
  role: Session["role"],
  visitor: string = randomUUID(),
) {
  const payload = Buffer.from(
    JSON.stringify({
      role,
      visitor,
      exp: Date.now() + (role === "admin" ? 8 * 3600 : 7 * 86400) * 1000,
    }),
  ).toString("base64url");
  return (
    payload +
    "." +
    createHmac("sha256", secret()).update(payload).digest("base64url")
  );
}
export function readSession(
  req: NextRequest,
  role: Session["role"],
): Session | null {
  const token = req.cookies.get(role === "admin" ? ADMIN_COOKIE : CHAT_COOKIE)
    ?.value;
  if (!token) return null;
  try {
    const [payload, signature] = token.split(".");
    if (
      !signature ||
      !equal(
        signature,
        createHmac("sha256", secret()).update(payload).digest("base64url"),
      )
    )
      return null;
    const session = JSON.parse(
      Buffer.from(payload, "base64url").toString(),
    ) as Session;
    return session.role === role &&
      session.exp > Date.now() &&
      /^[a-zA-Z0-9-]{16,64}$/.test(session.visitor)
      ? session
      : null;
  } catch {
    return null;
  }
}
export function sameOrigin(req: NextRequest) {
  return req.headers.get("origin") === req.nextUrl.origin;
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};
