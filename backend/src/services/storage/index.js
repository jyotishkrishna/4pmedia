// backend/src/services/storage/index.js
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../../config/env.js";
import * as localDriver from "./localDriver.js";
import * as s3Driver from "./s3Driver.js";

// Read via fs instead of a JSON import attribute, so this runs on Node 18+
// without depending on which import-attribute syntax a given Node version expects.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appConfig = JSON.parse(
  readFileSync(path.join(__dirname, "..", "..", "..", "config", "app.config.json"), "utf-8")
);

const drivers = { local: localDriver, s3: s3Driver };

function driverFor() {
  const d = drivers[env.storageDriver];
  if (!d) throw new Error(`Unknown STORAGE_DRIVER: ${env.storageDriver}`);
  return d;
}

export function moduleConfig(moduleName) {
  const cfg = appConfig.uploads.modules[moduleName];
  if (!cfg) throw new Error(`Unknown upload module: ${moduleName}`);
  return cfg;
}

const signatureChecks = {
  "image/jpeg": (b) => b.length > 2 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.length > 7 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (b) => b.length > 11 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP",
  "image/gif": (b) => b.length > 5 && ["GIF87a", "GIF89a"].includes(b.subarray(0, 6).toString("ascii")),
  "application/pdf": (b) => b.length > 4 && b.subarray(0, 5).toString("ascii") === "%PDF-",
  "application/msword": (b) => b.length > 7 && b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": (b) => b.length > 3 && b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
  "video/mp4": (b) => b.length > 11 && b.subarray(4, 8).toString("ascii") === "ftyp",
  "video/webm": (b) => b.length > 3 && b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
};

export function assertAllowed(moduleName, file) {
  const cfg = moduleConfig(moduleName);
  const maxMB = cfg.maxFileSizeMB || appConfig.uploads.maxFileSizeMB;
  if (file.size > maxMB * 1024 * 1024) {
    throw Object.assign(new Error(`File exceeds ${maxMB}MB limit for "${moduleName}"`), { status: 413 });
  }
  if (cfg.allowedMime && !cfg.allowedMime.includes(file.mimetype)) {
    throw Object.assign(new Error(`File type ${file.mimetype} not allowed for "${moduleName}"`), { status: 415 });
  }
  const check = signatureChecks[file.mimetype];
  if (check && !(file.buffer && check(file.buffer))) {
    throw Object.assign(
      new Error(`File contents do not match the declared type ${file.mimetype}`),
      { status: 415 }
    );
  }
}

/** Save an uploaded file for a given module ('news' | 'jobs' | 'buysell' | ...). */
export async function saveFile(moduleName, file) {
  assertAllowed(moduleName, file);
  const cfg = moduleConfig(moduleName);
  const result = await driverFor().save({
    module: moduleName,
    buffer: file.buffer,
    originalName: file.originalname,
    mimeType: file.mimetype,
  });
  return {
    ...result,
    publicUrl: cfg.visibility === "private" ? null : result.publicUrl,
  };
}

export async function deleteFile(storageKey) {
  return driverFor().remove(storageKey);
}
