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

export function assertAllowed(moduleName, file) {
  const cfg = moduleConfig(moduleName);
  const maxMB = cfg.maxFileSizeMB || appConfig.uploads.maxFileSizeMB;
  if (file.size > maxMB * 1024 * 1024) {
    throw Object.assign(new Error(`File exceeds ${maxMB}MB limit for "${moduleName}"`), { status: 413 });
  }
  if (cfg.allowedMime && !cfg.allowedMime.includes(file.mimetype)) {
    throw Object.assign(new Error(`File type ${file.mimetype} not allowed for "${moduleName}"`), { status: 415 });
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
