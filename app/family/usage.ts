import {
  get,
  head,
  put,
  BlobNotFoundError,
  BlobPreconditionFailedError,
} from "@vercel/blob";
import { createHmac } from "crypto";
import { NextRequest } from "next/server";
import { emptyUsage, type UsageState } from "./usage-policy";
const PATH = "family-usage/v1/counters.json";
export function networkKey(req: NextRequest) {
  // Vercel overwrites x-vercel-forwarded-for at its trusted edge.
  const ip = process.env.VERCEL
    ? req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
    : req.ip || "local";
  // Missing trusted source collapses to one shared bucket; never trust a client header fallback.
  return createHmac("sha256", process.env.FAMILY_ADMIN_PASSWORD!)
    .update("network:" + (ip || "unknown"))
    .digest("hex")
    .slice(0, 24);
}
export async function readUsage() {
  // HEAD supplies the storage version's strong ETag. A compressed GET may
  // carry an HTTP representation ETag that is unsuitable for conditional PUT.
  let etag: string;
  try {
    etag = (await head(PATH, { token: process.env.BLOB_READ_WRITE_TOKEN }))
      .etag;
  } catch (e) {
    if (e instanceof BlobNotFoundError)
      return { state: emptyUsage(), etag: undefined };
    throw e;
  }
  const file = await get(PATH, {
    access: "private",
    useCache: false,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });
  return file?.statusCode === 200
    ? {
        state: JSON.parse(await new Response(file.stream).text()) as UsageState,
        etag,
      }
    : { state: emptyUsage(), etag: undefined };
}
export async function changeUsage(change: (state: UsageState) => void) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { state, etag } = await readUsage();
    change(state);
    try {
      await put(PATH, JSON.stringify(state), {
        access: "private",
        addRandomSuffix: false,
        allowOverwrite: !!etag,
        ifMatch: etag,
        cacheControlMaxAge: 60,
        token: process.env.BLOB_READ_WRITE_TOKEN,
        contentType: "application/json",
      });
      return;
    } catch (e) {
      if (
        e instanceof BlobPreconditionFailedError ||
        (!etag && e instanceof Error && /already exists/i.test(e.message))
      )
        continue;
      throw e;
    }
  }
  throw new Error("用量正在更新，请稍后再试");
}
