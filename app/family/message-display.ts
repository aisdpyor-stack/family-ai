import type { Attachment } from "./media";

export const AUDIO_PROMPT = "请理解语音里的内容，并用中文回复。";
export const IMAGE_PROMPT = "请看看这些图片，帮我介绍或解答其中的内容。";
export function attachmentLabel(item: Attachment) {
  return item.mimeType.startsWith("audio/") ? "语音消息" : item.name;
}
export function visibleMessageText(message: {
  role: string;
  text: string;
  autoPrompt?: boolean;
  attachments?: Attachment[];
}) {
  if (message.role !== "user") return message.text;
  if (message.autoPrompt) return "";
  // Previous versions stored the generated instruction without a marker.
  if (
    message.autoPrompt === undefined &&
    message.attachments?.length &&
    (message.text === AUDIO_PROMPT || message.text === IMAGE_PROMPT)
  )
    return "";
  return message.text;
}
export function attachmentTitle(items: Attachment[]) {
  return items.some((a) => a.mimeType.startsWith("audio/"))
    ? "语音消息"
    : "图片消息";
}
