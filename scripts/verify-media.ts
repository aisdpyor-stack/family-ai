import assert from "node:assert/strict";
import {
  geminiContents,
  mediaBytes,
  MAX_MEDIA_BYTES,
} from "../app/family/media";
import { validateMedia } from "../app/family/media-server";
const a = {
  id: "12345678-1234-1234-1234-123456789012",
  name: "sample.png",
  mimeType: "image/png",
  data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString("base64"),
};
assert.equal(mediaBytes([a]), 9);
validateMedia([a]);
assert.throws(
  () => validateMedia([{ ...a, mimeType: "image/svg+xml" }]),
  /格式/,
);
assert.throws(() => validateMedia([{ ...a, data: "<html>" }]), /格式/);
assert.throws(() => validateMedia([{ ...a, mimeType: "image/jpeg" }]), /格式/);
assert.throws(
  () =>
    validateMedia([
      { ...a, data: Buffer.alloc(MAX_MEDIA_BYTES + 1).toString("base64") },
    ]),
  /大小/,
);
assert.throws(() => validateMedia([{ ...a, duration: 61 }]), /语音/);
const contents = geminiContents([
  { role: "user", text: "看图", attachments: [a] },
  { role: "assistant", text: "回答" },
  { role: "user", text: "继续" },
]);
assert.deepEqual(contents[0].parts[1], {
  inline_data: { mime_type: "image/png", data: a.data },
});
assert.equal(contents[1].role, "model");
assert.equal(contents[2].parts.length, 1);
console.log(
  "PASS: file signatures, MIME allowlist, invalid base64, size/duration bounds, multimodal history and Gemini REST payload.",
);
