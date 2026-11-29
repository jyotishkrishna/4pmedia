// backend/src/services/newsCollection.service.js
// News Collection System for the AI News Desk:
//   fetch RSS/API feeds -> normalize -> duplicate removal -> AI analysis ->
//   editorial review queue -> articles table.
//
// The same primitives serve the webhook and manual-draft entry points so every
// item that reaches the dashboard follows one pipeline.

import { createHash } from "node:crypto";
import { env } from "../config/env.js";
import * as repo from "../db/newsPipeline.repo.js";
import * as contentRepo from "../db/content.repo.js";
import { parseFeed } from "../utils/feedParser.js";
import { analyzeNews } from "./ai.service.js";
import { notifyStaff } from "./notifications.service.js";

const USER_AGENT = "4P-NewsBot/1.0 (+https://4pmedia.example.com; news-desk)";

function clean(value, max = 100000) {
  return String(value ?? "").replace(/\u0000/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);
}

function normalize(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, " ")
    .trim();
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((tag) => clean(tag, 60)).filter(Boolean))].slice(0, 20);
}

/**
 * Store a collected item in the staging table. Deduplicates two ways:
 *   - exact identity (URL / external id / title) via a unique content hash;
 *   - the same story syndicated across feeds via a recent title hash.
 */
export async function ingestItem(source, item, { method = source.source_type, ingestedBy = null } = {}) {
  const title = clean(item.title, 300);
  const content = clean(item.content, 100000) || title;
  if (!title && !content) return { skipped: true };

  const identity = item.url
    || (item.externalId ? `${source.id}:${item.externalId}` : null)
    || `${source.name}:${title}`;
  const contentHash = hash(normalize(identity));
  const titleHash = title ? hash(normalize(title)) : null;

  const existingTitle = await repo.findRecentByTitleHash(titleHash);
  const record = {
    source_id: source.id,
    source_name: source.name,
    source_url: item.url || null,
    external_id: item.externalId ? String(item.externalId).slice(0, 500) : null,
    original_title: title || null,
    original_content: content,
    original_language: source.language || "ne",
    image_url: item.imageUrl || null,
    ingest_method: method,
    content_hash: contentHash,
    title_hash: titleHash,
    status: existingTitle ? "duplicate" : "new",
    ingested_by: ingestedBy,
  };

  const row = await repo.createIngestion(record);
  if (!row) return { duplicate: true };
  return { ingestion: row, duplicate: row.status === "duplicate" };
}

async function fetchFeed(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.newsPipeline.fetchTimeoutMs);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/atom+xml, application/json, text/xml, */*" },
      signal: controller.signal,
      redirect: "follow",
    });
    if (!response.ok) throw new Error(`feed returned HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Collect one source and return a per-run summary. Throws on fetch failure. */
export async function runSourceCollection(source) {
  const body = await fetchFeed(source.url);
  const items = parseFeed(body, { maxItems: env.newsPipeline.maxItemsPerFetch });
  let created = 0;
  let duplicates = 0;
  let skipped = 0;
  for (const item of items) {
    const result = await ingestItem(source, item, { method: source.source_type });
    if (result.skipped) skipped += 1;
    else if (result.duplicate) duplicates += 1;
    else created += 1;
  }
  const summary = `${created} new · ${duplicates} duplicate · ${skipped} skipped (of ${items.length})`;
  await repo.recordSourceFetch(source.id, { status: summary, error: null });
  if (created > 0) {
    await notifyStaff({
      type: "news_pipeline",
      title: `${source.name}: ${created} नयाँ समाचार संकलित`,
      body: "AI analysis र सम्पादकीय समीक्षाका लागि AI News Desk खोल्नुहोस्।",
      entityType: "news_source",
      entityId: source.id,
    });
  }
  return { created, duplicates, skipped, total: items.length };
}

/** Poll every source whose fetch interval has elapsed. Never throws. */
export async function runDueCollections(limit = 5) {
  const sources = await repo.listDueSources(limit);
  const results = [];
  for (const source of sources) {
    try {
      results.push({ source: source.name, ...(await runSourceCollection(source)) });
    } catch (error) {
      await repo.recordSourceFetch(source.id, { status: "error", error: error.message });
      console.error("[news-collection] Feed fetch failed.", { source: source.name, error: error.message });
      results.push({ source: source.name, error: error.message });
    }
  }
  return results;
}

/** Collect every active RSS/API source on demand (dashboard "collect now"). */
export async function runAllCollections() {
  const sources = await repo.listPollableSources();
  const results = [];
  for (const source of sources) {
    try {
      results.push({ id: source.id, source: source.name, ...(await runSourceCollection(source)) });
    } catch (error) {
      await repo.recordSourceFetch(source.id, { status: "error", error: error.message });
      console.error("[news-collection] Feed fetch failed.", { source: source.name, error: error.message });
      results.push({ id: source.id, source: source.name, error: error.message });
    }
  }
  return results;
}

/** Manually trigger a single source (used by the dashboard "collect now" action). */
export async function collectSourceById(id) {
  const source = await repo.findSource(id);
  if (!source) return null;
  if (source.source_type === "webhook") {
    throw Object.assign(new Error("Webhook sources receive pushes; they are not polled"), { status: 400 });
  }
  return runSourceCollection(source);
}

/**
 * Run AI analysis for one staging row and persist the draft fields. When the
 * source opts into auto-publish, the item is converted to a published article.
 */
export async function analyzeIngestion(rowOrId) {
  const ingestion = typeof rowOrId === "string" ? await repo.findIngestion(rowOrId) : rowOrId;
  if (!ingestion) return null;
  await repo.updateIngestion(ingestion.id, { status: "analyzing" });
  const source = ingestion.source_id ? await repo.findSource(ingestion.source_id) : null;
  const analysis = await analyzeNews({
    title: ingestion.original_title,
    content: ingestion.original_content,
    sourceName: ingestion.source_name || source?.name || null,
    sourceUrl: ingestion.source_url || source?.url || null,
    categoryHint: source?.category_hint || null,
  });
  const updated = await repo.updateIngestion(ingestion.id, {
    status: "analyzed",
    ai_title: analysis.title,
    ai_summary: analysis.summary,
    ai_body: analysis.body,
    ai_category: analysis.category,
    ai_tags: normalizeTags(analysis.tags),
    ai_seo_title: analysis.seoTitle,
    ai_seo_description: analysis.seoDescription,
    ai_language: analysis.language,
    ai_provider: analysis.provider,
    ai_model: analysis.model,
    ai_confidence: analysis.confidence,
    ai_notes: analysis.notes,
    analyzed_at: new Date(),
    error: null,
  });
  if (source?.auto_publish && updated) {
    await convertIngestionToArticle(updated, { status: "published" });
  }
  return updated;
}

/** Analyze queued items in the background. Returns how many were processed. */
export async function processQueuedIngestions(max = 3) {
  let processed = 0;
  const ready = await repo.listReadyAutoPublishIngestions(max);
  for (const row of ready) {
    try {
      await convertIngestionToArticle(row, { status: "published" });
      processed += 1;
    } catch (error) {
      await repo.updateIngestion(row.id, { status: "failed", error: error.message });
      console.error("[news-collection] Auto-publish failed.", { id: row.id, error: error.message });
    }
  }
  for (let index = 0; index < max; index += 1) {
    const row = await repo.claimNextNewIngestion();
    if (!row) break;
    try {
      await analyzeIngestion(row);
    } catch (error) {
      await repo.updateIngestion(row.id, { status: "failed", error: error.message });
      console.error("[news-collection] Analysis failed.", { id: row.id, error: error.message });
    }
    processed += 1;
  }
  return processed;
}

/** Convert a reviewed staging row into a real `articles` record. */
export async function convertIngestionToArticle(ingestion, { status = "pending", overrides = {}, actor = null } = {}) {
  const source = ingestion.source_id ? await repo.findSource(ingestion.source_id) : null;
  const title = clean(overrides.title || ingestion.ai_title || ingestion.original_title || "समाचार", 300);
  const summary = clean(overrides.summary ?? ingestion.ai_summary ?? "", 1000);
  const body = clean(overrides.body || ingestion.ai_body || ingestion.original_content || title, 100000);
  const category = clean(overrides.category || ingestion.ai_category || source?.category_hint || "समाज", 120);
  const sourceLabel = clean([
    ingestion.source_name || source?.name,
    ingestion.source_url || source?.url,
  ].filter(Boolean).join(" · "), 300);
  const tags = normalizeTags(overrides.tags || ingestion.ai_tags || []);

  const payload = {
    title,
    summary,
    body,
    category,
    author: clean(overrides.author || ingestion.source_name || "AI News Desk", 200),
    source: sourceLabel || null,
    image_url: overrides.image_url ?? ingestion.image_url ?? null,
    seo_title: clean(overrides.seo_title || ingestion.ai_seo_title || "", 300) || null,
    seo_description: clean(overrides.seo_description || ingestion.ai_seo_description || "", 1000) || null,
    is_featured: Boolean(overrides.is_featured),
    is_breaking: Boolean(overrides.is_breaking),
    editorial_track: overrides.editorial_track || "latest",
    status,
    ai_generated: true,
    ai_review_status: "approved",
    tags,
  };
  if (overrides.scheduled_at) payload.scheduled_at = overrides.scheduled_at;

  const article = await contentRepo.createContent("news", payload);
  await repo.updateIngestion(ingestion.id, {
    status: "converted",
    article_id: article.id,
    ai_review_status: "approved",
  });
  return article;
}

/** Build a staging row from a manually pasted article, then analyze it inline. */
export async function createManualIngestion(payload, { ingestedBy = null } = {}) {
  const title = clean(payload.title, 300);
  const content = clean(payload.content, 100000);
  const identity = payload.source_url
    || `manual:${ingestedBy || "system"}:${normalize(title).slice(0, 60)}:${hash(content).slice(0, 12)}`;
  const titleHash = title ? hash(normalize(title)) : null;
  const existingTitle = await repo.findRecentByTitleHash(titleHash);
  const row = await repo.createIngestion({
    source_id: null,
    source_name: clean(payload.source_name || "Manual entry", 200),
    source_url: payload.source_url || null,
    original_title: title || null,
    original_content: content,
    original_language: payload.language || "ne",
    image_url: payload.image_url || null,
    ingest_method: "manual",
    content_hash: hash(normalize(identity)),
    title_hash: titleHash,
    status: existingTitle ? "duplicate" : "new",
    ingested_by: ingestedBy,
  });
  if (!row) throw Object.assign(new Error("This content already exists in the pipeline"), { status: 409 });
  if (row.status === "duplicate") return row;
  const analyzed = await analyzeIngestion(row);
  return analyzed;
}

export const __test__ = { normalize, normalizeTags };
export { clean as cleanText, hash as contentHash };
