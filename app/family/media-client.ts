import { Attachment, MAX_MEDIA_BYTES } from "./media";
function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = () => reject(new Error("文件读取失败，请重新选择"));
    reader.readAsDataURL(blob);
  });
}
export async function prepareImage(file: File): Promise<Attachment> {
  if (file.size > 20 * 1024 * 1024) throw new Error("请选择小于 20 MB 的图片");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight)
      throw new Error("无法读取这张图片");
    const scale = Math.min(
      1,
      1600 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器暂时无法处理图片");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    let blob: Blob | null = null;
    for (const quality of [0.85, 0.7, 0.5, 0.3]) {
      blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size <= 600 * 1024) break;
    }
    if (!blob || blob.size > 600 * 1024)
      throw new Error("图片内容较多，请裁剪后重新选择");
    return {
      id: crypto.randomUUID(),
      name: file.name.slice(0, 90),
      mimeType: "image/jpeg",
      data: await dataUrl(blob),
    };
  } catch (e) {
    throw new Error(
      e instanceof Error && /请|浏览器/.test(e.message)
        ? e.message
        : "无法读取这张图片，请改用 JPG、PNG 或截图",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function prepareAudio(file: File): Promise<Attachment> {
  if (file.size > MAX_MEDIA_BYTES) throw new Error("音频请控制在 2 MB 以内");
  let mimeType = file.type.split(";")[0];
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (mimeType === "audio/mp4" || ext === "m4a") mimeType = "audio/m4a";
  if (mimeType === "audio/x-wav" || ext === "wav") mimeType = "audio/wav";
  if (!mimeType)
    mimeType = (
      {
        mp3: "audio/mpeg",
        ogg: "audio/ogg",
        flac: "audio/flac",
        aac: "audio/aac",
        webm: "audio/webm",
      } as Record<string, string>
    )[ext || ""];
  const url = URL.createObjectURL(file);
  try {
    const audio = new Audio();
    audio.preload = "metadata";
    const duration = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => {
        audio.src = "";
        reject(new Error("音频读取超时，请换一个文件"));
      }, 10000);
      audio.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve(audio.duration);
      };
      audio.onerror = () => {
        clearTimeout(timer);
        reject(new Error("浏览器无法读取此音频，请改用 MP3 或 WAV"));
      };
      audio.src = url;
    });
    if (Number.isFinite(duration) && duration > 60.5)
      throw new Error("每段语音最长 60 秒，请剪短后再发送");
    return {
      id: crypto.randomUUID(),
      name: file.name.slice(0, 90),
      mimeType,
      data: await dataUrl(file),
      ...(Number.isFinite(duration) ? { duration } : {}),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
