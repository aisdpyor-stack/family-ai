import { NextRequest } from "next/server";
import { json, readSession } from "@/app/family/auth";
import { PREFIX, listArchive, readTurn, type Turn } from "@/app/family/archive";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  if (!readSession(req, "admin")) return json({ error: "需要管理员登录" }, 401);
  const key = req.nextUrl.searchParams.get("conversation");
  if (key && !/^[a-zA-Z0-9-]{16,64}\/[a-zA-Z0-9-]{16,64}$/.test(key))
    return json({ error: "无效的对话" }, 400);
  const cursor = req.nextUrl.searchParams.get("cursor") || undefined;
  try {
    const result = await listArchive(key ? PREFIX + key + "/" : PREFIX, cursor);
    if (key) {
      const turns: Turn[] = [];
      for (const blob of result.blobs) {
        const turn = await readTurn(blob.pathname);
        turns.push({
          ...turn,
          archivePath: blob.pathname,
          attachments: turn.attachments?.map((a) => ({ ...a, data: "" })),
        });
      }
      turns.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return json({ turns, cursor: result.hasMore ? result.cursor : null });
    }
    const conversations = new Map<
      string,
      { key: string; updatedAt: string; turns: number }
    >();
    for (const blob of result.blobs) {
      const parts = blob.pathname.slice(PREFIX.length).split("/");
      const conversation = parts.slice(0, 2).join("/");
      const current = conversations.get(conversation);
      const uploadedAt = new Date(blob.uploadedAt).toISOString();
      conversations.set(conversation, {
        key: conversation,
        updatedAt:
          current && current.updatedAt > uploadedAt
            ? current.updatedAt
            : uploadedAt,
        turns: (current?.turns || 0) + 1,
      });
    }
    return json({
      conversations: [...conversations.values()].sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      ),
      cursor: result.hasMore ? result.cursor : null,
    });
  } catch {
    return json({ error: "暂时无法读取记录，请稍后重试" }, 503);
  }
}
