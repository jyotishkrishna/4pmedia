import { randomBytes } from "node:crypto";
import { query, withTransaction } from "../config/db.js";

const SOURCE_COLUMNS = [
  "name", "source_type", "url", "category_hint", "language",
  "fetch_interval_minutes", "webhook_token", "is_active",
  "auto_analyze", "auto_publish",
];

const INGESTION_COLUMNS = [
  "source_id", "source_name", "source_url", "external_id", "original_title",
  "original_content", "original_language", "image_url", "ingest_method",
  "content_hash", "title_hash", "status",
  "ai_title", "ai_summary", "ai_body", "ai_category", "ai_tags",
  "ai_seo_title", "ai_seo_description", "ai_language", "ai_provider",
  "ai_model", "ai_confidence", "ai_notes", "ai_review_status",
  "article_id", "error", "ingested_by", "analyzed_at",
];

export function generateWebhookToken() {
  return `npw_${randomBytes(24).toString("hex")}`;
}

export async function listNewsCategories({ includeInactive = false } = {}) {
  const result = await query(
    `SELECT id, name, name_en, sort_order, is_active, created_at, updated_at
     FROM news_categories
     ${includeInactive ? "" : "WHERE is_active = TRUE"}
     ORDER BY sort_order ASC, name ASC`,
  );
  return result.rows;
}

export async function isActiveNewsCategory(name) {
  return Boolean(await findActiveNewsCategory(name));
}

export async function findActiveNewsCategory(name) {
  const result = await query(
    `SELECT id, name, name_en
     FROM news_categories
     WHERE is_active = TRUE AND lower(name) = lower($1)
     LIMIT 1`,
    [name],
  );
  return result.rows[0] || null;
}

export async function findInactiveNewsCategories(ids) {
  const result = await query(
    `SELECT articles.id, articles.category
     FROM articles
     WHERE articles.content_type = 'news'
       AND articles.id = ANY($1::uuid[])
       AND NOT EXISTS (
         SELECT 1 FROM news_categories
         WHERE is_active = TRUE AND lower(news_categories.name) = lower(articles.category)
       )`,
    [ids],
  );
  return result.rows;
}

export async function createNewsCategory(payload) {
  const result = await query(
    `INSERT INTO news_categories (name, name_en, sort_order, is_active)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [payload.name, payload.name_en ?? null, payload.sort_order ?? 0, payload.is_active ?? true],
  );
  return result.rows[0];
}

export async function updateNewsCategory(id, patch) {
  return withTransaction(async (client) => {
    const currentResult = await client.query("SELECT * FROM news_categories WHERE id = $1 FOR UPDATE", [id]);
    const current = currentResult.rows[0];
    if (!current) return null;

    const next = {
      name: patch.name ?? current.name,
      name_en: patch.name_en === undefined ? current.name_en : patch.name_en,
      sort_order: patch.sort_order ?? current.sort_order,
      is_active: patch.is_active ?? current.is_active,
    };
    const updatedResult = await client.query(
      `UPDATE news_categories
       SET name = $1, name_en = $2, sort_order = $3, is_active = $4, updated_at = now()
       WHERE id = $5 RETURNING *`,
      [next.name, next.name_en, next.sort_order, next.is_active, id],
    );
    if (next.name !== current.name) {
      await client.query(
        "UPDATE articles SET category = $1 WHERE content_type = 'news' AND lower(category) = lower($2)",
        [next.name, current.name],
      );
      await client.query(
        "UPDATE news_sources SET category_hint = $1 WHERE lower(category_hint) = lower($2)",
        [next.name, current.name],
      );
      await client.query(
        "UPDATE news_ingestions SET ai_category = $1 WHERE lower(ai_category) = lower($2)",
        [next.name, current.name],
      );
    }
    return updatedResult.rows[0];
  });
}

function pagination(page, limit, total) {
  return { page, limit, total, pages: Math.ceil(total / limit) };
}

export async function listSources({ page, limit, sourceType, isActive, search }) {
  const filters = [];
  const values = [];
  if (sourceType) {
    values.push(sourceType);
    filters.push(`source_type = $${values.length}`);
  }
  if (typeof isActive === "boolean") {
    values.push(isActive);
    filters.push(`is_active = $${values.length}`);
  }
  if (search) {
    values.push(`%${search}%`);
    filters.push(`(name ILIKE $${values.length} OR COALESCE(url, '') ILIKE $${values.length})`);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const count = await query(`SELECT COUNT(*)::int AS total FROM news_sources ${where}`, values);
  values.push(limit, (page - 1) * limit);
  const rows = await query(
    `SELECT * FROM news_sources ${where}
     ORDER BY is_active DESC, name ASC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { items: rows.rows, pagination: pagination(page, limit, count.rows[0].total) };
}

export async function findSource(id) {
  const result = await query("SELECT * FROM news_sources WHERE id = $1", [id]);
  return result.rows[0] || null;
}

export async function findSourceByToken(token) {
  const result = await query(
    "SELECT * FROM news_sources WHERE webhook_token = $1 AND is_active = TRUE",
    [token],
  );
  return result.rows[0] || null;
}

export async function createSource(payload, { createdBy = null } = {}) {
  const record = { ...payload, created_by: createdBy };
  if (record.source_type === "webhook" && !record.webhook_token) {
    record.webhook_token = generateWebhookToken();
  }
  const columns = SOURCE_COLUMNS.filter((column) => record[column] !== undefined);
  const values = columns.map((column) => record[column]);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const result = await query(
    `INSERT INTO news_sources (${columns.join(", ")})
     VALUES (${placeholders.join(", ")}) RETURNING *`,
    values,
  );
  return result.rows[0];
}

export async function updateSource(id, patch) {
  const record = { ...patch };
  if (record.source_type === "webhook" && record.webhook_token === undefined) {
    const current = await findSource(id);
    if (current && !current.webhook_token) record.webhook_token = generateWebhookToken();
  }
  const columns = SOURCE_COLUMNS.filter((column) => record[column] !== undefined);
  if (!columns.length) return findSource(id);
  const values = columns.map((column) => record[column]);
  const assignments = columns.map((column, index) => `${column} = $${index + 1}`);
  values.push(id);
  const result = await query(
    `UPDATE news_sources SET ${assignments.join(", ")} WHERE id = $${values.length} RETURNING *`,
    values,
  );
  return result.rows[0] || null;
}

export async function deleteSource(id) {
  const result = await query("DELETE FROM news_sources WHERE id = $1 RETURNING id", [id]);
  return result.rows[0] || null;
}

/**
 * Atomically claim active RSS/API sources whose polling interval has elapsed.
 * Stamping last_fetched_at in the same statement means overlapping runs (a
 * second app instance, or a slow run overlapping the next tick) never fetch
 * the same source twice; recordSourceFetch stamps it again when done.
 */
export async function listDueSources(limit = 5) {
  const result = await query(
    `UPDATE news_sources
     SET last_fetched_at = now()
     WHERE id IN (
       SELECT id FROM news_sources
       WHERE is_active = TRUE
         AND source_type IN ('rss', 'api')
         AND url IS NOT NULL
         AND (last_fetched_at IS NULL
              OR last_fetched_at <= now() - (fetch_interval_minutes * interval '1 minute'))
       ORDER BY COALESCE(last_fetched_at, 'epoch'::timestamptz) ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [limit],
  );
  return result.rows;
}

/** Every active RSS/API source, regardless of its polling interval. */
export async function listPollableSources() {
  const result = await query(
    `SELECT * FROM news_sources
     WHERE is_active = TRUE
       AND source_type IN ('rss', 'api')
       AND url IS NOT NULL
     ORDER BY name ASC`,
  );
  return result.rows;
}

export async function recordSourceFetch(id, { status, error }) {
  await query(
    `UPDATE news_sources
     SET last_fetched_at = now(), last_status = $2, last_error = $3
     WHERE id = $1`,
    [id, status ? String(status).slice(0, 300) : null, error ? String(error).slice(0, 2000) : null],
  );
}

export async function findRecentByTitleHash(titleHash, { withinDays = 14 } = {}) {
  if (!titleHash) return null;
  const result = await query(
    `SELECT id, status, article_id FROM news_ingestions
     WHERE title_hash = $1
       AND status <> 'duplicate'
       AND created_at >= now() - ($2 * interval '1 day')
     ORDER BY created_at DESC
     LIMIT 1`,
    [titleHash, withinDays],
  );
  return result.rows[0] || null;
}

export async function createIngestion(record) {
  const columns = INGESTION_COLUMNS.filter((column) => record[column] !== undefined);
  const values = columns.map((column) => record[column] ?? null);
  const placeholders = columns.map((_, index) => `$${index + 1}`);
  const result = await query(
    `INSERT INTO news_ingestions (${columns.join(", ")})
     VALUES (${placeholders.join(", ")})
     ON CONFLICT (content_hash) DO NOTHING
     RETURNING *`,
    values,
  );
  return result.rows[0] || null;
}

export async function listIngestions({ page, limit, status, sourceId, ingestMethod, search }) {
  const filters = [];
  const values = [];
  if (status) {
    values.push(status);
    filters.push(`status = $${values.length}`);
  }
  if (sourceId) {
    values.push(sourceId);
    filters.push(`source_id = $${values.length}`);
  }
  if (ingestMethod) {
    values.push(ingestMethod);
    filters.push(`ingest_method = $${values.length}`);
  }
  if (search) {
    values.push(`%${search}%`);
    filters.push(`(COALESCE(original_title, '') ILIKE $${values.length} OR COALESCE(ai_title, '') ILIKE $${values.length} OR COALESCE(source_name, '') ILIKE $${values.length})`);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const count = await query(`SELECT COUNT(*)::int AS total FROM news_ingestions ${where}`, values);
  values.push(limit, (page - 1) * limit);
  const rows = await query(
    `SELECT * FROM news_ingestions ${where}
     ORDER BY created_at DESC, id DESC
     LIMIT $${values.length - 1} OFFSET $${values.length}`,
    values,
  );
  return { items: rows.rows, pagination: pagination(page, limit, count.rows[0].total) };
}

export async function findIngestion(id) {
  const result = await query("SELECT * FROM news_ingestions WHERE id = $1", [id]);
  return result.rows[0] || null;
}

export async function updateIngestion(id, patch, executor = { query }) {
  const columns = INGESTION_COLUMNS.filter((column) => patch[column] !== undefined);
  if (!columns.length) return findIngestion(id);
  const values = columns.map((column) => patch[column] ?? null);
  const assignments = columns.map((column, index) => `${column} = $${index + 1}`);
  values.push(id);
  const result = await executor.query(
    `UPDATE news_ingestions SET ${assignments.join(", ")}
     WHERE id = $${values.length} RETURNING *`,
    values,
  );
  return result.rows[0] || null;
}

/**
 * Run `work` while holding a row lock on the ingestion, so two converters
 * (editor + auto-publish, or a double click) cannot both create an article.
 * `work(row, client)` receives the locked, freshly read row.
 */
export async function withLockedIngestion(id, work) {
  return withTransaction(async (client) => {
    const result = await client.query("SELECT * FROM news_ingestions WHERE id = $1 FOR UPDATE", [id]);
    return work(result.rows[0] || null, client);
  });
}

/** Atomically claim the oldest queued item whose source permits AI analysis. */
export async function claimNextNewIngestion({ db = { query } } = {}) {
  const result = await db.query(
    `UPDATE news_ingestions SET status = 'analyzing'
     WHERE id = (
       SELECT ingestion.id FROM news_ingestions AS ingestion
       LEFT JOIN news_sources AS news_source ON news_source.id = ingestion.source_id
       WHERE (ingestion.status = 'new'
          -- Recover rows orphaned in 'analyzing' by a crash/restart mid-analysis.
          OR (ingestion.status = 'analyzing' AND ingestion.updated_at < now() - interval '15 minutes'))
         AND (news_source.id IS NULL OR news_source.auto_analyze = TRUE)
       ORDER BY ingestion.created_at ASC
       LIMIT 1
       FOR UPDATE OF ingestion SKIP LOCKED
     )
       AND status IN ('new', 'analyzing')
     RETURNING *`,
  );
  return result.rows[0] || null;
}

export async function countByStatus() {
  const result = await query(
    `SELECT status, COUNT(*)::int AS total
     FROM news_ingestions
     GROUP BY status`,
  );
  return result.rows.reduce((acc, row) => ({ ...acc, [row.status]: row.total }), {});
}
