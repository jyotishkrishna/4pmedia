// backend/src/services/newsCollection.service.js
// News Collection System for the AI News Desk:
//   fetch RSS/API feeds -> normalize -> duplicate removal -> AI analysis ->
//   editorial review queue -> articles table.
//
// The same primitives serve the webhook and manual-draft entry points so every
// item that reaches the dashboard follows one pipeline.

import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { env } from "../config/env.js";
import * as repo from "../db/newsPipeline.repo.js";
import * as contentRepo from "../db/content.repo.js";
import { parseFeed, safeHttpUrl } from "../utils/feedParser.js";
import { analyzeNews } from "./ai.service.js";
import { notifyStaff } from "./notifications.service.js";

const USER_AGENT = "4P-NewsBot/1.0 (+https://4pmedia.example.com; news-desk)";
const AUTO_PUBLISH_CATEGORY_ALIASES = {
  राजनीति: "राजनीति तथा शासन",
  अर्थतन्त्र: "अर्थ/व्यापार",
  व्यवसाय: "अर्थ/व्यापार",
};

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
    source_url: safeHttpUrl(item.url) || null,
    external_id: item.externalId ? String(item.externalId).slice(0, 500) : null,
    original_title: title || null,
    original_content: content,
    original_language: source.language || "ne",
    image_url: safeHttpUrl(item.imageUrl) || null,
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

const MAX_FEED_BYTES = 5 * 1024 * 1024;
const MAX_FEED_REDIRECTS = 5;

// Addresses a feed URL must never reach: loopback, private, link-local (cloud
// metadata at 169.254.169.254), CGNAT, multicast and reserved ranges.
const blockedAddresses = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
]) blockedAddresses.addSubnet(network, prefix, "ipv4");
for (const [network, prefix] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
  ["64:ff9b::", 96], ["2001:db8::", 32],
]) blockedAddresses.addSubnet(network, prefix, "ipv6");

export function isBlockedAddress(address) {
  const family = isIP(address);
  if (!family) return true;
  if (family === 6) {
    const mapped = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/u);
    if (mapped) return blockedAddresses.check(mapped[1], "ipv4");
    return blockedAddresses.check(address, "ipv6");
  }
  return blockedAddresses.check(address, "ipv4");
}

/** DNS lookup used for the actual connection, so a rebinding answer cannot slip past validation. */
function guardedLookup(hostname, options, callback) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const blocked = addresses.find((entry) => isBlockedAddress(entry.address));
    if (blocked || !addresses.length) {
      return callback(Object.assign(new Error(`feed host ${hostname} resolves to a private or reserved address`), { code: "EFEEDBLOCKED" }));
    }
    if (options?.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

export function assertFetchableFeedUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("feed URL is not valid");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("feed URL must use http or https");
  if (url.username || url.password) throw new Error("feed URL must not contain credentials");
  const host = url.hostname.replace(/^\[|\]$/gu, "");
  if (isIP(host) && isBlockedAddress(host)) throw new Error("feed URL points to a private or reserved address");
  if (/^localhost$|\.localhost$|\.internal$|\.local$/iu.test(host)) throw new Error("feed URL points to a local host");
  return url;
}

function requestOnce(url, deadline) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const remaining = deadline - Date.now();
    if (remaining <= 0) return reject(new Error("feed request timed out"));
    const request = transport.get(url, {
      lookup: guardedLookup,
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/atom+xml, application/json, text/xml, */*" },
      timeout: remaining,
    }, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        return resolve({ redirect: new URL(response.headers.location, url).toString() });
      }
      if (status < 200 || status >= 300) {
        response.resume();
        return reject(new Error(`feed returned HTTP ${status}`));
      }
      const declared = Number(response.headers["content-length"]);
      if (Number.isFinite(declared) && declared > MAX_FEED_BYTES) {
        response.destroy();
        return reject(new Error("feed response is too large"));
      }
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_FEED_BYTES) {
          response.destroy();
          reject(new Error("feed response is too large"));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve({ body: Buffer.concat(chunks).toString("utf8") }));
      response.on("error", reject);
    });
    request.on("timeout", () => request.destroy(new Error("feed request timed out")));
    request.on("error", reject);
  });
}

/**
 * Fetch a feed body with SSRF protection: http(s) only, no private/reserved
 * destinations (checked on every redirect hop and at connect time), a hard
 * overall timeout and a response size cap.
 */
async function fetchFeed(rawUrl) {
  const deadline = Date.now() + env.newsPipeline.fetchTimeoutMs;
  let url = assertFetchableFeedUrl(rawUrl);
  for (let hop = 0; hop <= MAX_FEED_REDIRECTS; hop += 1) {
    const result = await requestOnce(url, deadline);
    if (result.body !== undefined) return result.body;
    url = assertFetchableFeedUrl(result.redirect);
  }
  throw new Error("feed redirected too many times");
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
  return collectSources(sources, { includeId: false });
}

/** Collect every active RSS/API source on demand (dashboard "collect now"). */
export async function runAllCollections() {
  const sources = await repo.listPollableSources();
  return collectSources(sources, { includeId: true });
}

const FEED_FETCH_CONCURRENCY = 4;

/**
 * Collect several sources with bounded parallelism (feeds are network-bound,
 * so one slow feed no longer delays every other source). Results keep the
 * input order. Never throws for a single failing source.
 */
async function collectSources(sources, { includeId }) {
  const results = new Array(sources.length);
  let next = 0;
  async function worker() {
    while (next < sources.length) {
      const index = next;
      next += 1;
      const source = sources[index];
      const base = includeId ? { id: source.id, source: source.name } : { source: source.name };
      try {
        results[index] = { ...base, ...(await runSourceCollection(source)) };
      } catch (error) {
        await repo.recordSourceFetch(source.id, { status: "error", error: error.message }).catch(() => {});
        console.error("[news-collection] Feed fetch failed.", { source: source.name, error: error.message });
        results[index] = { ...base, error: error.message };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(FEED_FETCH_CONCURRENCY, sources.length) }, worker));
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
 * Run AI analysis for one staging row and persist the draft fields. Only the
 * background pipeline passes `autoPublish`; an editor's manual re-analysis must
 * never publish (e.g. an item the desk already rejected or is revising).
 * When the source opts into auto-publish, the item is converted to a published article.
 */
export async function analyzeIngestion(rowOrId, { autoPublish = false } = {}) {
  const ingestion = typeof rowOrId === "string" ? await repo.findIngestion(rowOrId) : rowOrId;
  if (!ingestion) return null;
  if (ingestion.status !== "analyzing") await repo.updateIngestion(ingestion.id, { status: "analyzing" });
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
  if (autoPublish && source?.auto_publish && source.is_active && updated) {
    const suggestedCategory = updated.ai_category || source.category_hint || "समाज";
    const categoryName = AUTO_PUBLISH_CATEGORY_ALIASES[suggestedCategory] || suggestedCategory;
    const activeCategory = await repo.findActiveNewsCategory(categoryName);
    if (activeCategory) {
      await convertIngestionToArticle(updated, {
        status: "published",
        overrides: { category: activeCategory.name },
        onlyIfUnreviewed: true,
      });
    }
  }
  return updated;
}

/**
 * Analyze queued items in the background. Returns how many were processed.
 * (The former "publish every analyzed+unreviewed row" sweep was removed: it
 * republished items an editor had manually re-analyzed, and mass-published the
 * backlog whenever auto-publish was switched on for a source.)
 */
export async function processQueuedIngestions(max = 3) {
  let processed = 0;
  for (let index = 0; index < max; index += 1) {
    const row = await repo.claimNextNewIngestion();
    if (!row) break;
    try {
      await analyzeIngestion(row, { autoPublish: true });
    } catch (error) {
      await repo.updateIngestion(row.id, { status: "failed", error: error.message });
      console.error("[news-collection] Analysis failed.", { id: row.id, error: error.message });
    }
    processed += 1;
  }
  return processed;
}

/**
 * Convert a reviewed staging row into a real `articles` record. The row is
 * locked and re-read first so concurrent conversions (double click, editor vs
 * pipeline) produce exactly one article; a second caller gets 409.
 */
export async function convertIngestionToArticle(ingestion, { status = "pending", overrides = {}, actor = null, onlyIfUnreviewed = false } = {}) {
  return repo.withLockedIngestion(ingestion.id, async (current, client) => {
    if (!current) throw Object.assign(new Error("Ingestion not found"), { status: 404 });
    if (current.article_id || current.status === "converted") {
      throw Object.assign(new Error("Already converted to an article"), { status: 409 });
    }
    if (onlyIfUnreviewed && (current.ai_review_status !== "unreviewed" || current.status !== "analyzed")) {
      return null;
    }
    return createArticleFromIngestion(current, { status, overrides, actor, client });
  });
}

async function createArticleFromIngestion(ingestion, { status, overrides, client }) {
  const source = ingestion.source_id ? await repo.findSource(ingestion.source_id) : null;
  const title = clean(overrides.title || ingestion.ai_title || ingestion.original_title || "समाचार", 300);
  const summary = clean(overrides.summary ?? ingestion.ai_summary ?? "", 1000);
  const body = clean(overrides.body || ingestion.ai_body || ingestion.original_content || title, 100000);
  const category = clean(overrides.category || ingestion.ai_category || source?.category_hint || "समाज", 120);
  if (!await repo.isActiveNewsCategory(category)) {
    throw Object.assign(new Error("Select an active news category before publishing this article"), { status: 400 });
  }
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
  }, client);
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
