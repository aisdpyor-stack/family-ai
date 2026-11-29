// Gemini SSE chunks can split both UTF-8 characters and JSON records.
export function createGeminiParser(
  onText: (text: string) => void,
  onUsage?: (usage: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
  }) => void,
) {
  let pending = "";
  return (chunk: string, final = false) => {
    pending += chunk;
    const lines = pending.split(/\r?\n/);
    pending = final ? "" : lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      const event = JSON.parse(data);
      if (event.usageMetadata) onUsage?.(event.usageMetadata);
      if (event.error) throw new Error("模型暂时无法回答，请稍后重试");
      for (const part of event.candidates?.[0]?.content?.parts || []) {
        if (typeof part.text === "string" && !part.thought) onText(part.text);
      }
    }
  };
}
