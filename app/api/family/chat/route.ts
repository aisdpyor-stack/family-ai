import { NextRequest } from "next/server";
import { randomUUID } from "crypto";
import { z } from "zod";
import { getServerSideConfig } from "@/app/config/server";
import { json, readSession, sameOrigin } from "@/app/family/auth";
import { PREFIX, saveTurn, type Turn } from "@/app/family/archive";
import { createGeminiParser } from "@/app/family/stream";
import { changeUsage, networkKey } from "@/app/family/usage";
import { reserve, settle } from "@/app/family/usage-policy";
import { geminiContents } from "@/app/family/media";
import { validateMedia } from "@/app/family/media-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.object({
  conversation: z.string().uuid(),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().min(1).max(20000),
        attachments: z
          .array(
            z.object({
              id: z.string().uuid(),
              name: z.string().min(1).max(100),
              mimeType: z.string().max(40),
              data: z.string().min(4).max(2800000),
              duration: z.number().positive().max(60.5).optional(),
            }),
          )
          .max(3)
          .optional(),
      }),
    )
    .min(1)
    .max(40),
});
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "请求来源无效" }, 403);
  const session = readSession(req, "chat");
  if (!session) return json({ error: "请先输入密码" }, 401);
  let body: z.infer<typeof schema>;
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 3 * 1024 * 1024)
      return json({ error: "对话太长，请开启新对话" }, 413);
    body = schema.parse(JSON.parse(raw));
    if (
      body.messages.some((m) => m.role === "assistant" && m.attachments?.length)
    )
      return json({ error: "只有用户消息可以附带文件" }, 400);
    const attachments = body.messages.flatMap((m) => m.attachments || []);
    if (attachments.length > 12)
      return json({ error: "当前对话附件较多，请开启新对话" }, 413);
    validateMedia(attachments);
    if (
      Buffer.byteLength(
        JSON.stringify(
          body.messages.map((m) => ({ role: m.role, text: m.text })),
        ),
      ) > 150000
    )
      return json({ error: "对话太长，请开启新对话" }, 413);
    if (body.messages.at(-1)?.role !== "user")
      return json({ error: "请先输入问题" }, 400);
  } catch (e) {
    return json(
      {
        error:
          e instanceof Error && /附件|语音/.test(e.message)
            ? e.message
            : "消息格式不正确或内容过长",
      },
      400,
    );
  }
  const config = getServerSideConfig();
  const model = (config.defaultModel || "gemini-4-hydrogen").split("@")[0];
  if (!/^gemini-[a-zA-Z0-9._-]+$/.test(model) || !config.googleApiKey)
    return json({ error: "模型尚未配置，请联系站长" }, 503);
  const now = new Date().toISOString();
  const turn: Turn = {
    id: randomUUID(),
    conversation: body.conversation,
    visitor: session.visitor,
    createdAt: now,
    updatedAt: now,
    model,
    question: body.messages.at(-1)!.text,
    answer: "",
    status: "pending",
    attachments: body.messages.at(-1)!.attachments,
  };
  const path = `${PREFIX}${session.visitor}/${body.conversation}/${now.replace(
    /:/g,
    "-",
  )}-${turn.id}.json`;
  turn.network = networkKey(req);
  const contents = geminiContents(body.messages);
  const base = (
    config.googleUrl || "https://generativelanguage.googleapis.com"
  ).replace(/\/$/, "");
  let inputEstimate =
    Buffer.byteLength(
      JSON.stringify(
        body.messages.map((m) => ({ role: m.role, text: m.text })),
      ),
    ) + 1000;
  if (body.messages.some((m) => m.attachments?.length)) {
    try {
      const count = await fetch(`${base}/v1beta/models/${model}:countTokens`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": config.googleApiKey!,
        },
        body: JSON.stringify({ contents }),
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!count.ok) throw new Error("count failed");
      const usage = await count.json();
      if (!Number.isSafeInteger(usage.totalTokens) || usage.totalTokens < 0)
        throw new Error("invalid count");
      inputEstimate = usage.totalTokens + 256;
    } catch {
      return json({ error: "暂时无法处理附件，请稍后重试" }, 503);
    }
  }
  const reservation = inputEstimate + 32768;
  try {
    await changeUsage((state) =>
      reserve(state, turn.id, session.visitor, turn.network!, reservation),
    );
  } catch (e) {
    console.error(
      "[Family quota]",
      e instanceof Error
        ? { name: e.name, message: e.message }
        : "Unknown failure",
    );
    return json(
      {
        error:
          e instanceof Error && /额度/.test(e.message)
            ? e.message
            : "用量监测暂时不可用，请稍后再试",
      },
      429,
    );
  }
  try {
    await saveTurn(path, turn);
  } catch {
    await changeUsage((state) => settle(state, turn.id, 0)).catch(() => {});
    return json({ error: "聊天记录暂时无法保存，请稍后再试" }, 503);
  }
  const encoder = new TextEncoder();
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 50000);
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          /* The browser may disconnect; still finish archiving. */
        }
      };
      let error = "";
      try {
        const response = await fetch(
          `${base}/v1beta/models/${model}:streamGenerateContent?alt=sse`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": config.googleApiKey!,
            },
            body: JSON.stringify({
              contents,
              generationConfig: { maxOutputTokens: 32768 },
            }),
            signal: abort.signal,
            cache: "no-store",
          },
        );
        if (!response.ok || !response.body)
          throw new Error("模型暂时无法回答，请稍后重试");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        const parse = createGeminiParser(
          (text) => {
            turn.answer += text;
            send({ type: "delta", text });
          },
          (usage) => {
            turn.tokens = {
              input: usage.promptTokenCount || 0,
              output: usage.candidatesTokenCount || 0,
              thinking: usage.thoughtsTokenCount || 0,
              total:
                usage.totalTokenCount ||
                (usage.promptTokenCount || 0) +
                  (usage.candidatesTokenCount || 0) +
                  (usage.thoughtsTokenCount || 0),
              estimated: false,
            };
          },
        );
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          parse(decoder.decode(value, { stream: true }));
        }
        parse(decoder.decode(), true);
        if (!turn.answer.trim())
          throw new Error("这次没有收到回答，请重新发送");
        turn.status = "complete";
      } catch (e) {
        error = abort.signal.aborted
          ? "回答时间较长，请稍后重试或缩短问题"
          : "这次回答未完成，请稍后重试";
        turn.status = "error";
        turn.error = error;
      } finally {
        clearTimeout(timer);
        turn.updatedAt = new Date().toISOString();
        // Without a final provider count, keep the full reservation charged.
        // This includes hidden reasoning and interrupted responses conservatively.
        if (!turn.tokens || turn.status !== "complete")
          turn.tokens = {
            input: inputEstimate,
            output: 0,
            thinking: 0,
            total: reservation,
            estimated: true,
          };
        await changeUsage((state) =>
          settle(state, turn.id, turn.tokens!.total),
        ).catch(() => {
          send({
            type: "warning",
            error: "用量暂按预占额度计入，稍后可在后台核对。",
          });
        });
        let archived = true;
        try {
          await saveTurn(path, turn);
        } catch {
          archived = false;
        }
        if (error) send({ type: "error", error });
        send({ type: "done", archived });
        try {
          controller.close();
        } catch {
          /* Client disconnected. */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Accel-Buffering": "no",
    },
  });
}
