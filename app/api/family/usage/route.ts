import { NextRequest } from "next/server";
import { json, readSession } from "@/app/family/auth";
import { readUsage } from "@/app/family/usage";
import { usageReport } from "@/app/family/usage-policy";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  if (!readSession(req, "admin")) return json({ error: "需要管理员登录" }, 401);
  try {
    return json(usageReport((await readUsage()).state));
  } catch {
    return json({ error: "暂时无法读取用量" }, 503);
  }
}
