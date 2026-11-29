export type Attachment = {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  duration?: number;
};
export const MAX_MEDIA_BYTES = 2 * 1024 * 1024;
export const MAX_ATTACHMENTS = 3;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const AUDIO_TYPES = [
  "audio/wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/flac",
  "audio/aac",
  "audio/m4a",
  "audio/webm",
];
export function mediaBytes(items: Attachment[]) {
  return items.reduce(
    (n, a) =>
      n +
      Math.floor((a.data.length * 3) / 4) -
      (a.data.endsWith("==") ? 2 : a.data.endsWith("=") ? 1 : 0),
    0,
  );
}
export function mediaUrl(a: Attachment) {
  return `data:${a.mimeType};base64,${a.data}`;
}
export function geminiContents(
  messages: {
    role: "user" | "assistant";
    text: string;
    attachments?: Attachment[];
  }[],
) {
  return messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [
      { text: m.text },
      ...(m.attachments || []).map((a) => ({
        inline_data: { mime_type: a.mimeType, data: a.data },
      })),
    ],
  }));
}
