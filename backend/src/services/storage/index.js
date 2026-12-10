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
  // Own-property lookup only: "__proto__", "constructor" etc. must not resolve
  // to an inherited object (that would bypass the allowedMime/upload policy).
  const modules = appConfig.uploads.modules;
  const cfg = typeof moduleName === "string" && Object.hasOwn(modules, moduleName) ? modules[moduleName] : null;
  if (!cfg) throw Object.assign(new Error(`Unknown upload module: ${moduleName}`), { status: 404 });
  return cfg;
}

/** Per-module upload size limit in bytes (used to size multer's hard limit). */
export function maxUploadBytes(moduleName) {
  const cfg = moduleConfig(moduleName);
  return (cfg.maxFileSizeMB || appConfig.uploads.maxFileSizeMB) * 1024 * 1024;
}

/**
 * Stored file extensions are derived from the validated MIME type, never from the
 * client-supplied file name, so an upload can never land on disk as ".html"/".svg".
 */
export const extensionForMime = Object.freeze({
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "audio/mpeg": ".mp3",
  "audio/mp4": ".m4a",
  "audio/aac": ".aac",
  "audio/ogg": ".ogg",
});

/** Content-Type to serve for a stored file name; unknown extensions return null. */
export function mimeForStoredFile(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  if (ext === ".jpeg") return "image/jpeg";
  const entry = Object.entries(extensionForMime).find(([, value]) => value === ext);
  return entry ? entry[0] : null;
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
  "audio/mpeg": (b) => detectAudioMime(b) === "audio/mpeg",
  "audio/mp4": (b) => detectAudioMime(b) === "audio/mp4",
  "audio/aac": (b) => detectAudioMime(b) === "audio/aac",
  "audio/ogg": (b) => detectAudioMime(b) === "audio/ogg",
};

/**
 * Audio type from the file bytes alone. Browsers label the same file several
 * ways (audio/mp3, audio/x-m4a, application/octet-stream), so radio uploads are
 * typed by content, never by the client-supplied MIME type or file name.
 */
export function detectAudioMime(b) {
  if (!b || b.length < 12) return null;
  if (b.subarray(0, 3).toString("ascii") === "ID3") return "audio/mpeg";
  if (b.subarray(0, 4).toString("ascii") === "OggS") return "audio/ogg";
  if (b.subarray(4, 8).toString("ascii") === "ftyp") return "audio/mp4";
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return "audio/aac"; // ADTS: sync + layer 00
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return "audio/mpeg"; // MPEG audio frame
  return null;
}

export function assertAllowed(moduleName, file) {
  const cfg = moduleConfig(moduleName);
  if (!file || !file.buffer || !file.buffer.length) {
    throw Object.assign(new Error("Uploaded file is empty"), { status: 400 });
  }
  const maxMB = cfg.maxFileSizeMB || appConfig.uploads.maxFileSizeMB;
  if (file.buffer.length > maxMB * 1024 * 1024) {
    throw Object.assign(new Error(`File exceeds ${maxMB}MB limit for "${moduleName}"`), { status: 413 });
  }
  // Deny by default: a module without an allow-list accepts nothing.
  if (!Array.isArray(cfg.allowedMime) || !cfg.allowedMime.includes(file.mimetype)) {
    throw Object.assign(new Error(`File type ${file.mimetype} not allowed for "${moduleName}"`), { status: 415 });
  }
  const check = signatureChecks[file.mimetype];
  if (!check || !check(file.buffer)) {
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
    extension: extensionForMime[file.mimetype] || "",
    mimeType: file.mimetype,
  });
  return {
    ...result,
    publicUrl: cfg.visibility === "private" ? null : result.publicUrl,
  };
}

/** A readable stream of a stored file, from whichever driver is configured. */
export async function readFileStream(storageKey) {
  return driverFor().read(storageKey);
}

export async function deleteFile(storageKey) {
  return driverFor().remove(storageKey);
}
