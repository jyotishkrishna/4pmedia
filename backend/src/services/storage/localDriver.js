// backend/src/services/storage/localDriver.js
// Development-friendly file storage: writes to storage/uploads/<module>/ on disk,
// serves files back out through the /files route in files.routes.js.
import { createReadStream } from "node:fs";
import { access, mkdir, writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { env } from "../../config/env.js";

// A relative STORAGE_LOCAL_ROOT is relative to backend/, whichever folder the
// server was started from (an absolute path is used as-is).
const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const ROOT = path.resolve(BACKEND_DIR, env.storageLocalRoot);
const SAFE_SEGMENT = /^[a-z0-9_-]+$/i;

export async function save({ module, buffer, extension = "", mimeType }) {
  if (!SAFE_SEGMENT.test(String(module))) throw new Error(`Invalid storage module: ${module}`);
  // The extension comes from the validated MIME type (see storage/index.js),
  // never from the client-supplied file name.
  const ext = /^\.[a-z0-9]{1,8}$/.test(extension) ? extension : "";
  const dir = path.join(ROOT, module);
  await mkdir(dir, { recursive: true });
  const key = `${module}/${randomUUID()}${ext}`;
  await writeFile(absolutePathFor(key), buffer);
  return {
    driver: "local",
    storageKey: key,
    publicUrl: `${env.storagePublicBaseUrl}/${key}`,
    mimeType,
    sizeBytes: buffer.length,
  };
}

export async function remove(storageKey) {
  await unlink(absolutePathFor(storageKey)).catch(() => {
    // Already gone — fine, deletion is idempotent.
  });
}

/** A readable stream of a stored file (used by exports). */
export async function read(storageKey) {
  const abs = absolutePathFor(storageKey);
  await access(abs); // fail now (missing file), not halfway through a stream
  return createReadStream(abs);
}

/** Resolve a storage key inside ROOT; throws for keys that would escape it. */
export function absolutePathFor(storageKey) {
  const abs = path.resolve(ROOT, String(storageKey));
  if (!abs.startsWith(ROOT + path.sep)) {
    throw Object.assign(new Error("Invalid storage key"), { status: 400 });
  }
  return abs;
}
