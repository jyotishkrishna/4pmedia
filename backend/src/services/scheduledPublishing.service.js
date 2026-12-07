import { query } from "../config/db.js";
import { deleteFile } from "./storage/index.js";
import { findFileReferences, storageKeyFromUrl } from "./fileReferences.service.js";

// The interval in server.js fires every 30s regardless of how long the previous
// run took; skip a tick instead of stacking concurrent UPDATEs on a slow database.
// (The single conditional UPDATE is itself atomic, so separate app instances can
// never publish the same row twice: the loser re-checks status = 'scheduled'.)
let running = false;

export async function publishScheduledArticles({ db = { query } } = {}) {
  if (running) return 0;
  running = true;
  try {
    // Both article types (news and business) accept status "scheduled", so both
    // must be released here — otherwise scheduled business articles never publish.
    const result = await db.query(
      `UPDATE articles
       SET status = 'published',
           published_at = scheduled_at,
           scheduled_at = NULL
       WHERE status = 'scheduled'
         AND scheduled_at <= now()
         AND (
           articles.content_type <> 'news'
           OR EXISTS (
             SELECT 1 FROM news_categories AS category
             WHERE lower(category.name) = lower(articles.category)
               AND category.is_active = TRUE
           )
         )
       RETURNING id`,
    );
    return result.rowCount;
  } finally {
    running = false;
  }
}

let deletingExpired = false;

/**
 * After expired news rows are gone, remove the uploaded images/videos they
 * pointed at — but only files this backend stored itself (never external
 * URLs), that no remaining row in any content table still references, and
 * that are not media-library items (module "media", managed by editors).
 * Every failure is logged and skipped; cleanup never throws.
 */
export async function cleanupOrphanedArticleFiles(urls, {
  db = { query },
  removeFile = deleteFile,
  findReferences = (target) => findFileReferences(target, { db }),
  log = console,
} = {}) {
  const keys = [...new Set((urls || []).map((url) => storageKeyFromUrl(url)).filter(Boolean))];
  let removed = 0;
  for (const storageKey of keys) {
    try {
      const { rows } = await db.query(
        "SELECT id, module FROM files WHERE storage_key = $1",
        [storageKey],
      );
      if (rows.some((file) => file.module === "media")) continue;
      const references = await findReferences({ storageKey, fileId: rows[0]?.id });
      if (references.length) continue;
      if (rows.length) {
        await db.query("DELETE FROM files WHERE storage_key = $1 AND module <> 'media'", [storageKey]);
      }
      await removeFile(storageKey);
      removed += 1;
    } catch (error) {
      log.error(`[4p-backend] Could not clean up file ${storageKey} after news retention.`, error);
    }
  }
  return removed;
}

/**
 * Permanently delete published news older than `retentionDays` days.
 * Business articles, drafts and items awaiting review are never touched.
 * Rows are removed in batches so a large backlog never locks the table for
 * long; news_ingestions keep their dedupe record (article_id becomes NULL via
 * ON DELETE SET NULL), so a deleted story is not collected again.
 * Locally uploaded images of deleted stories are removed afterwards once
 * nothing else uses them (see cleanupOrphanedArticleFiles).
 */
export async function deleteExpiredNews(retentionDays) {
  if (!retentionDays || deletingExpired) return 0;
  deletingExpired = true;
  let total = 0;
  const mediaUrls = [];
  try {
    for (;;) {
      const result = await query(
        `DELETE FROM articles
         WHERE id IN (
           SELECT id FROM articles
           WHERE content_type = 'news'
             AND status = 'published'
             AND published_at < now() - make_interval(days => $1::int)
           LIMIT 500
         )
         RETURNING image_url, video_url`,
        [retentionDays],
      );
      total += result.rowCount;
      for (const row of result.rows || []) mediaUrls.push(row.image_url, row.video_url);
      if (result.rowCount < 500) break;
    }
    if (total > 0) {
      console.log(`[4p-backend] Auto-deleted ${total} news article(s) older than ${retentionDays} days.`);
      const removed = await cleanupOrphanedArticleFiles(mediaUrls.filter(Boolean));
      if (removed > 0) console.log(`[4p-backend] Removed ${removed} orphaned news media file(s).`);
    }
    return total;
  } finally {
    deletingExpired = false;
  }
}
