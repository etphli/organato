import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { createHash } from "node:crypto";
const [credentialPath, sourceReportPath] = process.argv.slice(2);
if (!credentialPath || !sourceReportPath)
  throw new Error(
    "Usage: node verify-live-notification-downloads.mjs <private credential JSON> <Pi source report>",
  );
const { token } = JSON.parse(await fs.readFile(credentialPath, "utf8"));
const lines = (await fs.readFile(sourceReportPath, "utf8")).split("\n");
const source = lines
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .find((line) => line.sourceFiles)?.sourceFiles;
assert.ok(source?.length, "Source file hashes are required");
const origin = "https://organato.vercel.app";
const headers = { Authorization: `Bearer ${token}` };
const response = await fetch(`${origin}/api/v1/items?limit=200`, { headers });
assert.equal(response.status, 200);
const { items, nextCursor } = await response.json();
assert.equal(
  nextCursor,
  null,
  "Verification must include all assignment records",
);
const files = [];
for (const item of items)
  for (const attachment of item.attachments ?? [])
    if (attachment.id.startsWith("canvas-file-")) {
      assert.ok(
        attachment.url.startsWith("kv://"),
        "Every discovered notification should have a stored copy",
      );
      const r = await fetch(
        `${origin}/api/v1/attachments/${attachment.id}/file`,
        { headers },
      );
      assert.equal(r.status, 200);
      const bytes = Buffer.from(await r.arrayBuffer());
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const expected = source.find(
        (file) =>
          (file.itemId === item.id ||
            (file.assignmentId &&
              file.assignmentId === item.canvasAssignmentId)) &&
          file.sha256 === sha256,
      );
      assert.ok(expected, "API bytes must match an original Canvas file");
      assert.equal(bytes.length, expected.bytes);
      assert.equal(r.headers.get("content-type"), expected.mime);
      files.push({
        fileId: expected.source?.id ?? expected.fileId,
        sourceKind: expected.source?.kind ?? "file",
        itemId: item.id,
        bytes: bytes.length,
        mime: expected.mime,
        sha256,
        apiStatus: r.status,
      });
    }
assert.equal(files.length, source.length);
assert.equal(
  new Set(files.map((f) => `${f.itemId}:${f.sourceKind}:${f.fileId}`)).size,
  source.length,
  "Copies must not be duplicated",
);
const unauthorized = await fetch(
  `${origin}/api/v1/attachments/not-a-real-attachment/file`,
);
assert.equal(unauthorized.status, 401);
console.log(
  JSON.stringify(
    {
      verified: true,
      files: files.length,
      pdfs: files.filter((f) => f.mime === "application/pdf").length,
      wordDocuments: files.filter((f) => f.mime.includes("wordprocessingml"))
        .length,
      inlinePageCopies: files.filter((f) => f.sourceKind === "page").length,
      totalBytes: files.reduce((n, f) => n + f.bytes, 0),
      sourceBytesMatch: true,
      unauthorizedStatus: unauthorized.status,
      fileChecks: files,
    },
    null,
    2,
  ),
);
