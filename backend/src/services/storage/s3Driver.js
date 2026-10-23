// backend/src/services/storage/s3Driver.js
// Production driver for any S3-compatible object store. Intentionally has no AWS
// SDK dependency yet — this sandbox has no network access to install/verify one.
// To activate: `npm install @aws-sdk/client-s3`, then fill in the two functions
// below using that SDK's PutObjectCommand / DeleteObjectCommand. The rest of the
// backend (controllers, module tables) already only depends on this file's
// exported shape { driver, storageKey, publicUrl, mimeType, sizeBytes }, so no
// other file needs to change when you switch STORAGE_DRIVER=s3.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { env } from "../../config/env.js";

export async function save({ module, buffer, originalName, mimeType }) {
  const ext = path.extname(originalName || "") || "";
  const key = `${module}/${randomUUID()}${ext}`;

  throw Object.assign(
    new Error(
      "S3 storage driver is not implemented yet — install @aws-sdk/client-s3 and implement save()/remove() in backend/src/services/storage/s3Driver.js, then set STORAGE_DRIVER=s3 in backend/.env. Until then, use STORAGE_DRIVER=local."
    ),
    { status: 501 }
  );

  // Reference shape once implemented:
  // return { driver: "s3", storageKey: key, publicUrl: `${env.s3.publicBaseUrl}/${key}`, mimeType, sizeBytes: buffer.length };
}

export async function remove(_storageKey) {
  throw Object.assign(
    new Error("S3 storage driver is not implemented yet — see save() in this file."),
    { status: 501 }
  );
}
