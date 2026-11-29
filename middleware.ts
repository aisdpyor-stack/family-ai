import { NextRequest, NextResponse } from "next/server";
export function middleware(req: NextRequest) {
  const host = process.env.FAMILY_HOST;
  if (
    host &&
    req.nextUrl.hostname !== host &&
    process.env.NODE_ENV === "production"
  )
    return new NextResponse("Not found", { status: 404 });
  // Retired provider proxies must not bypass the archive and token limits.
  if (
    req.nextUrl.pathname.startsWith("/api/") &&
    !req.nextUrl.pathname.startsWith("/api/family/")
  )
    return NextResponse.json(
      { error: "此接口已停用，请使用聊天页面" },
      { status: 410 },
    );
  const res = NextResponse.next();
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  return res;
}
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
