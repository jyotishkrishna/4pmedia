// backend/src/services/fileReferences.service.js
// Answers "is this stored file still used anywhere?" before bytes are deleted
// (media library deletes, news retention cleanup). The checks are deliberately
// broad: a file counts as referenced when its storage key (which embeds a random
// UUID, so substring matches cannot collide) or its files.id appears anywhere in
// a row of a content table — URL columns, JSON galleries, article bodies and
// file_id foreign keys alike.
import { query } from "../config/db.js";
import { env } from "../config/env.js";

const STORAGE_KEY_PATTERN = /^[a-z0-9_-]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.[a-z0-9]{1,8})?$/i;

/** Tables (and human labels) that may point at uploaded files. `files` itself is excluded on purpose. */
export const REFERENCING_TABLES = Object.freeze([
  ["articles", "an article"],
  ["users", "a user profile"],
  ["ad_campaigns", "an ad campaign"],
  ["ad_spaces", "an ad space"],
  ["directory_listings", "a directory listing"],
  ["job_posts", "a job post"],
  ["marketplace_listings", "a marketplace listing"],
  ["listing_images", "a marketplace listing image"],
  ["companies", "a company profile"],
  ["candidate_profiles", "a candidate profile"],
  ["seller_profiles", "a seller profile"],
  ["news_ingestions", "a news pipeline item"],
  ["premium_wallet_qr_codes", "a payment QR code"],
  ["contact_messages", "a contact message"],
  ["job_applications", "a job application"],
  ["radio_tracks", "a 4P Radio song"],
]);

function trimSlash(value) {
  return String(value || "").replace(/\/+$/, "");
}

/** True when `key` has the exact shape the storage drivers generate ("module/<uuid>.ext"). */
export function isStorageKey(key) {
  return typeof key === "string" && STORAGE_KEY_PATTERN.test(key);
}

/**
 * Map a public URL back to the storage key of a file this backend uploaded.
 * Returns null for anything else (external images, malformed values), so
 * callers never delete something they do not own.
 */
export function storageKeyFromUrl(url, {
  publicBaseUrls = [env.storagePublicBaseUrl, env.s3.publicBaseUrl],
} = {}) {
  if (typeof url !== "string" || !url.trim()) return null;
  const value = url.trim().split(/[?#]/)[0];
  const prefixes = publicBaseUrls.map(trimSlash).filter(Boolean).map((base) => `${base}/`);
  // Relative "/files/<module>/<name>" links written by the admin UI.
  prefixes.push("/files/");
  for (const prefix of prefixes) {
    if (value.startsWith(prefix)) {
      let key;
      try {
        key = decodeURIComponent(value.slice(prefix.length));
      } catch {
        return null;
      }
      return isStorageKey(key) ? key : null;
    }
  }
  return null;
}

/**
 * List where a stored file is still used. `needles` are matched as plain
 * substrings of each row's text form (parameterized, never interpolated).
 * Returns labels such as ["an article", "an ad campaign"].
 */
export async function findFileReferences({ storageKey, fileId } = {}, { db = { query } } = {}) {
  const needles = [storageKey, fileId].filter((value) => typeof value === "string" && value.length >= 8);
  if (!needles.length) return [];
  const checks = REFERENCING_TABLES.map(([table], index) => `SELECT ${index} AS idx WHERE EXISTS (
      SELECT 1 FROM ${table} t
      WHERE EXISTS (SELECT 1 FROM unnest($1::text[]) AS needle WHERE strpos(t::text, needle) > 0)
    )`);
  const { rows } = await db.query(checks.join("\nUNION ALL\n"), [needles]);
  return rows.map((row) => REFERENCING_TABLES[Number(row.idx)][1]);
}
