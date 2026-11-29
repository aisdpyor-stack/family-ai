import {
  Attachment,
  MAX_MEDIA_BYTES,
  IMAGE_TYPES,
  AUDIO_TYPES,
  mediaBytes,
} from "./media";
export function validateMedia(items: Attachment[]) {
  if (mediaBytes(items) > MAX_MEDIA_BYTES)
    throw new Error("附件总大小不能超过 2 MB；请开启新对话或减少附件");
  for (const a of items) {
    if (
      ![...IMAGE_TYPES, ...AUDIO_TYPES].includes(a.mimeType) ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
        a.data,
      )
    )
      throw new Error("附件格式不正确");
    const bytes = Buffer.from(a.data, "base64");
    const ascii = (start: number, end: number) =>
      bytes.subarray(start, end).toString("ascii");
    const valid =
      a.mimeType === "image/jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : a.mimeType === "image/png"
        ? bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        : a.mimeType === "image/webp"
        ? ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP"
        : a.mimeType === "audio/wav"
        ? ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE"
        : a.mimeType === "audio/webm"
        ? bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163]))
        : a.mimeType === "audio/ogg"
        ? ascii(0, 4) === "OggS"
        : a.mimeType === "audio/flac"
        ? ascii(0, 4) === "fLaC"
        : a.mimeType === "audio/m4a"
        ? ascii(4, 8) === "ftyp"
        : ascii(0, 3) === "ID3" ||
          (bytes[0] === 255 && (bytes[1] & 224) === 224);
    if (!bytes.length || !valid)
      throw new Error("附件内容与格式不匹配，请重新选择");
    if (a.duration !== undefined && (a.duration <= 0 || a.duration > 60.5))
      throw new Error("每段语音最长 60 秒");
  }
}
