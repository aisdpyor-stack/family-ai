"use client";
import { useEffect, useRef, useState } from "react";
import {
  Attachment,
  MAX_ATTACHMENTS,
  MAX_MEDIA_BYTES,
  mediaBytes,
  mediaUrl,
  AUDIO_TYPES,
} from "./media";
import { prepareAudio, prepareImage } from "./media-client";
import styles from "./family.module.scss";
import { attachmentLabel } from "./message-display";
export function Attachments({
  items,
  remove,
  sources,
}: {
  items: Attachment[];
  remove?: (id: string) => void;
  sources?: Record<string, string>;
}) {
  return (
    <div className={styles.attachments}>
      {items.map((a) => (
        <div className={styles.attachment} key={a.id}>
          {a.mimeType.startsWith("image/") ? (
            <a
              href={sources?.[a.id] || mediaUrl(a)}
              target="_blank"
              rel="noreferrer"
            >
              <img src={sources?.[a.id] || mediaUrl(a)} alt={a.name} />
            </a>
          ) : (
            <audio
              controls
              preload="none"
              src={sources?.[a.id] || mediaUrl(a)}
              aria-label={attachmentLabel(a)}
            />
          )}
          <span>{attachmentLabel(a)}</span>
          {remove && (
            <button
              type="button"
              aria-label={`移除 ${attachmentLabel(a)}`}
              onClick={() => remove(a.id)}
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
export function MediaControls({
  items,
  onChange,
  disabled,
  onProcessing,
  onError,
}: {
  items: Attachment[];
  onChange: (items: Attachment[]) => void;
  disabled: boolean;
  onProcessing: (value: boolean) => void;
  onError: (text: string) => void;
}) {
  const imageInput = useRef<HTMLInputElement>(null),
    audioInput = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null),
    tracks = useRef<MediaStream | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout>>(),
    interval = useRef<ReturnType<typeof setInterval>>();
  const mounted = useRef(true);
  const [recording, setRecording] = useState(false),
    [seconds, setSeconds] = useState(0),
    [processing, setProcessing] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timeout.current);
      clearInterval(interval.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
      tracks.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  function add(prepared: Attachment[]) {
    const all = [...items, ...prepared];
    if (all.length > MAX_ATTACHMENTS || mediaBytes(all) > MAX_MEDIA_BYTES)
      throw new Error("每次最多 3 个附件，总大小不超过 2 MB");
    onChange(all);
  }
  async function choose(files: File[], images: boolean) {
    setProcessing(true);
    onProcessing(true);
    onError("");
    try {
      if (items.length + files.length > MAX_ATTACHMENTS)
        throw new Error("每次最多选择 3 个附件");
      const prepared = [];
      for (const file of files) {
        const attachment = await (images
          ? prepareImage(file)
          : prepareAudio(file));
        if (!images && !AUDIO_TYPES.includes(attachment.mimeType))
          throw new Error("请使用 MP3、WAV、M4A、OGG 或 WebM 音频");
        prepared.push(attachment);
      }
      if (mounted.current) add(prepared);
    } catch (e) {
      onError(e instanceof Error ? e.message : "附件处理失败，请重试");
    } finally {
      if (mounted.current) {
        setProcessing(false);
        onProcessing(false);
      }
    }
  }
  async function record() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    if (items.length >= MAX_ATTACHMENTS) {
      onError("每次最多 3 个附件，请先移除一个附件");
      return;
    }
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      audioInput.current?.click();
      return;
    }
    setProcessing(true);
    onProcessing(true);
    onError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      tracks.current = stream;
      if (!mounted.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mime = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((t) => MediaRecorder.isTypeSupported(t));
      const mic = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        audioBitsPerSecond: 64000,
      });
      recorder.current = mic;
      const chunks: Blob[] = [];
      const start = Date.now();
      mic.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mic.onstop = async () => {
        clearTimeout(timeout.current);
        clearInterval(interval.current);
        stream.getTracks().forEach((t) => t.stop());
        if (!mounted.current) return;
        setRecording(false);
        try {
          const type = mic.mimeType.split(";")[0];
          const blob = new Blob(chunks, { type });
          if (!blob.size) throw new Error("没有录到声音，请重试");
          const attachment = await prepareAudio(
            new File(
              [blob],
              `语音-${new Date().toLocaleTimeString().replace(/:/g, "-")}.${
                type.includes("mp4")
                  ? "m4a"
                  : type.includes("ogg")
                  ? "ogg"
                  : "webm"
              }`,
              { type },
            ),
          );
          attachment.duration = Math.min(60, (Date.now() - start) / 1000);
          if (mounted.current) add([attachment]);
        } catch (e) {
          onError(e instanceof Error ? e.message : "录音处理失败");
        } finally {
          if (mounted.current) {
            setProcessing(false);
            onProcessing(false);
          }
        }
      };
      mic.onerror = () => {
        onError("录音中断，请重试或上传音频文件");
        if (mic.state === "recording") mic.stop();
      };
      mic.start();
      setSeconds(0);
      setRecording(true);
      interval.current = setInterval(
        () => setSeconds(Math.min(60, Math.floor((Date.now() - start) / 1000))),
        1000,
      );
      timeout.current = setTimeout(() => {
        if (mic.state === "recording") mic.stop();
      }, 60000);
    } catch {
      tracks.current?.getTracks().forEach((t) => t.stop());
      setProcessing(false);
      onProcessing(false);
      onError("无法使用麦克风，请允许录音权限，或点击“音频文件”上传。");
    }
  }
  return (
    <div className={styles.mediaControls}>
      <input
        ref={imageInput}
        className={styles.srOnly}
        type="file"
        accept="image/*"
        multiple
        aria-label="选择图片"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length) void choose(files, true);
        }}
      />
      <input
        ref={audioInput}
        className={styles.srOnly}
        type="file"
        accept="audio/*,.m4a,.wav,.mp3,.ogg,.webm,.flac"
        aria-label="选择音频文件"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = "";
          if (files.length) void choose(files, false);
        }}
      />
      <button
        type="button"
        disabled={disabled || processing}
        onClick={() => imageInput.current?.click()}
      >
        ＋ 图片
      </button>
      <button
        type="button"
        disabled={disabled || (processing && !recording)}
        onClick={() => void record()}
        aria-pressed={recording}
      >
        {recording ? `停止录音 · ${seconds}s` : "语音"}
      </button>
      <button
        type="button"
        disabled={disabled || processing}
        onClick={() => audioInput.current?.click()}
      >
        音频文件
      </button>
      {processing && !recording && <span role="status">正在处理…</span>}
    </div>
  );
}
