// backend/src/services/storage/localDriver.js
// Development-friendly file storage: writes to storage/uploads/<module>/ on disk,
// serves files back out through the /files route in files.routes.js.
import { mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";

const ROOT = path.resolve(process.cwd(), env.storageLocalRoot);

export async function save({ module, buffer, originalName, mimeType }) {
  const dir = path.join(ROOT, module);
  await mkdir(dir, { recursive: true });
  const ext = path.extname(originalName || "") || "";
  const key = `${module}/${randomUUID()}${ext}`;
  await writeFile(path.join(ROOT, key), buffer);
  return {
    driver: "local",
    storageKey: key,
    publicUrl: `${env.storagePublicBaseUrl}/${key}`,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export async function remove(storageKey) {
  await unlink(path.join(ROOT, storageKey)).catch(() => {
    // Already gone — fine, deletion is idempotent.
  });
}

export function absolutePathFor(storageKey) {
  return path.join(ROOT, storageKey);
}
