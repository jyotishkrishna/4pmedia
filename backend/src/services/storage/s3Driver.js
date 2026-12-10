// backend/src/services/storage/s3Driver.js
// Production driver for any S3-compatible object store (AWS S3, Cloudflare R2,
// DigitalOcean Spaces, MinIO, Backblaze B2 …) using @aws-sdk/client-s3.
// The rest of the backend only depends on this file's exported shape
// { driver, storageKey, publicUrl, mimeType, sizeBytes } and remove(key), so
// switching STORAGE_DRIVER=s3 needs no other code change.
//
// Configuration (backend/.env): S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID,
// S3_SECRET_ACCESS_KEY, S3_PUBLIC_BASE_URL (public/CDN URL that serves the
// bucket), and for S3-compatible stores S3_ENDPOINT + S3_FORCE_PATH_STYLE=true.
// The SDK is imported lazily so local-driver installs never load it.
import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";

const SAFE_SEGMENT = /^[a-z0-9_-]+$/i;
const STORAGE_KEY = /^[a-z0-9_-]+\/[0-9a-f-]{36}(\.[a-z0-9]{1,8})?$/i;

let clientPromise;

function configError(message) {
  return Object.assign(new Error(message), { status: 503 });
}

export function assertS3Configured(config = env.s3) {
  const missing = [
    ["S3_BUCKET", config.bucket],
    ["S3_REGION", config.region || config.endpoint],
    ["S3_PUBLIC_BASE_URL", config.publicBaseUrl],
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    throw configError(`S3 storage is not configured: set ${missing.join(", ")} in backend/.env (or use STORAGE_DRIVER=local).`);
  }
  if (Boolean(config.accessKeyId) !== Boolean(config.secretAccessKey)) {
    throw configError("S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY must be set together.");
  }
}

async function getClient() {
  assertS3Configured();
  if (!clientPromise) {
    clientPromise = import("@aws-sdk/client-s3")
      .then(({ S3Client }) => new S3Client({
        // Many S3-compatible stores ignore the region but the SDK requires one.
        region: env.s3.region || "us-east-1",
        ...(env.s3.endpoint ? { endpoint: env.s3.endpoint } : {}),
        forcePathStyle: Boolean(env.s3.forcePathStyle),
        // Without explicit keys the SDK's default chain (IAM role, env, profile) is used.
        ...(env.s3.accessKeyId
          ? { credentials: { accessKeyId: env.s3.accessKeyId, secretAccessKey: env.s3.secretAccessKey } }
          : {}),
      }))
      .catch((error) => {
        clientPromise = null;
        throw configError(`Could not load @aws-sdk/client-s3 (${error.message}). Run "npm install" in backend/.`);
      });
  }
  return clientPromise;
}

export function publicUrlFor(storageKey, baseUrl = env.s3.publicBaseUrl) {
  return `${String(baseUrl || "").replace(/\/+$/, "")}/${storageKey}`;
}

export async function save({ module, buffer, extension = "", mimeType }) {
  if (!SAFE_SEGMENT.test(String(module))) throw new Error(`Invalid storage module: ${module}`);
  // The extension comes from the validated MIME type (see storage/index.js).
  const ext = /^\.[a-z0-9]{1,8}$/.test(extension) ? extension : "";
  const key = `${module}/${randomUUID()}${ext}`;
  const client = await getClient();
  const { PutObjectCommand } = await import("@aws-sdk/client-s3");
  await client.send(new PutObjectCommand({
    Bucket: env.s3.bucket,
    Key: key,
    Body: buffer,
    ContentType: mimeType || "application/octet-stream",
    ContentLength: buffer.length,
    // Stored names are random UUIDs that never change content: cache for a year.
    CacheControl: "public, max-age=31536000, immutable",
    // Mirrors the local driver's nosniff serving: anything not image/video/audio downloads.
    ...(/^(image|video|audio)\//.test(mimeType || "") ? {} : { ContentDisposition: "attachment" }),
  }));
  return {
    driver: "s3",
    storageKey: key,
    publicUrl: publicUrlFor(key),
    mimeType,
    sizeBytes: buffer.length,
  };
}

/** A readable stream of a stored object (used by exports). */
export async function read(storageKey) {
  if (!STORAGE_KEY.test(String(storageKey))) {
    throw Object.assign(new Error("Invalid storage key"), { status: 400 });
  }
  const client = await getClient();
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const object = await client.send(new GetObjectCommand({ Bucket: env.s3.bucket, Key: storageKey }));
  return object.Body;
}

export async function remove(storageKey) {
  // Only ever delete keys this driver could have written.
  if (!STORAGE_KEY.test(String(storageKey))) {
    throw Object.assign(new Error("Invalid storage key"), { status: 400 });
  }
  const client = await getClient();
  const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  // S3 DeleteObject is idempotent: a missing key is not an error.
  await client.send(new DeleteObjectCommand({ Bucket: env.s3.bucket, Key: storageKey }));
}
