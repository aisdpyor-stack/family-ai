import { get, list, put } from "@vercel/blob";
export const PREFIX = "family-chats/v1/";
export type Turn = {
  id: string;
  conversation: string;
  visitor: string;
  createdAt: string;
  updatedAt: string;
  model: string;
  question: string;
  answer: string;
  status: "pending" | "complete" | "error";
  error?: string;
  network?: string;
  tokens?: {
    input: number;
    output: number;
    thinking: number;
    total: number;
    estimated: boolean;
  };
};
export async function saveTurn(path: string, turn: Turn) {
  await put(path, JSON.stringify(turn), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });
}
export async function listArchive(prefix = PREFIX, cursor?: string) {
  return list({
    prefix,
    cursor,
    limit: 1000,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });
}
export async function readTurn(path: string): Promise<Turn> {
  const file = await get(path, {
    access: "private",
    useCache: false,
    token: process.env.BLOB_READ_WRITE_TOKEN,
  });
  if (!file || file.statusCode !== 200) throw new Error("Record unavailable");
  return JSON.parse(await new Response(file.stream).text()) as Turn;
}
