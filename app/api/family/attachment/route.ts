import { NextRequest } from "next/server";
import { json, readSession } from "@/app/family/auth";
import { PREFIX, readTurn } from "@/app/family/archive";
import { AUDIO_TYPES, IMAGE_TYPES } from "@/app/family/media";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  if (!readSession(req, "admin")) return json({ error: "需要管理员登录" }, 401);
  const path = req.nextUrl.searchParams.get("path") || "",
    id = req.nextUrl.searchParams.get("id");
  if (
    !path.startsWith(PREFIX) ||
    !/^[a-zA-Z0-9/_.-]+$/.test(path) ||
    path.includes("..") ||
    path.split("/").length !== 5
  )
    return json({ error: "无效的附件" }, 400);
  try {
    const item = (await readTurn(path)).attachments?.find((a) => a.id === id);
    if (!item || ![...IMAGE_TYPES, ...AUDIO_TYPES].includes(item.mimeType))
      return json({ error: "附件不存在" }, 404);
    return new Response(Buffer.from(item.data, "base64"), {
      headers: {
        "Content-Type": item.mimeType,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": "inline",
      },
    });
  } catch {
    return json({ error: "暂时无法读取附件" }, 503);
  }
}
