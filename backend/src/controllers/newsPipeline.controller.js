import { z } from "zod";
import * as repo from "../db/newsPipeline.repo.js";
import { getPermissionsForUser } from "../db/users.repo.js";
import * as service from "../services/newsCollection.service.js";
import { getAiStatus } from "../services/ai.service.js";
import { env } from "../config/env.js";
import { recordActivity } from "../services/activityLog.service.js";
import {
  sourceSchema,
  sourceUpdateSchema,
  newsCategorySchema,
  newsCategoryUpdateSchema,
  sourceListQuerySchema,
  listQuerySchema,
  analysisFieldsSchema,
  reviewSchema,
  convertSchema,
  manualDraftSchema,
  webhookIngestSchema,
} from "../validators/newsPipeline.validators.js";

const idSchema = z.string().uuid();

function validationError(res, result) {
  return res.status(400).json({
    error: "Validation failed",
    details: result.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

/** Early, friendly rejection of feed URLs the SSRF-guarded fetcher would refuse. */
function rejectUnfetchableUrl(res, url) {
  if (!url) return false;
  try {
    service.assertFetchableFeedUrl(url);
    return false;
  } catch (error) {
    res.status(400).json({
      error: "Validation failed",
      details: [{ field: "url", message: error.message }],
    });
    return true;
  }
}

function notFound(res, label = "Record") {
  return res.status(404).json({ error: `${label} not found` });
}

async function hasPublishPermission(req) {
  if (req.user?.accountType !== "staff") return false;
  const permissions = await getPermissionsForUser(req.user.id);
  return permissions.includes("news.publish");
}

export async function status(req, res, next) {
  try {
    const counts = await repo.countByStatus();
    res.json({
      ai: getAiStatus(),
      config: {
        enabled: env.newsPipeline.enabled,
        intervalMs: env.newsPipeline.intervalMs,
        maxItemsPerFetch: env.newsPipeline.maxItemsPerFetch,
      },
      counts,
    });
  } catch (error) {
    next(error);
  }
}

export async function listNewsCategories(req, res, next) {
  try {
    res.json({ items: await repo.listNewsCategories({ includeInactive: true }) });
  } catch (error) {
    next(error);
  }
}

export async function createNewsCategory(req, res, next) {
  const parsed = newsCategorySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const category = await repo.createNewsCategory(parsed.data);
    await recordActivity(req, {
      action: "news_category.create",
      entityType: "news_category",
      entityId: category.id,
      summary: `Created news category "${category.name}"`,
    });
    res.status(201).json({ item: category });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "A category with this name already exists" });
    next(error);
  }
}

export async function updateNewsCategory(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid category ID" });
  const parsed = newsCategoryUpdateSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "At least one category field is required" });
  }
  try {
    const category = await repo.updateNewsCategory(id.data, parsed.data);
    if (!category) return notFound(res, "Category");
    await recordActivity(req, {
      action: "news_category.update",
      entityType: "news_category",
      entityId: category.id,
      summary: `Updated news category "${category.name}"`,
      details: Object.keys(parsed.data),
    });
    res.json({ item: category });
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "A category with this name already exists" });
    next(error);
  }
}

export async function listSources(req, res, next) {
  const parsed = sourceListQuerySchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  try {
    res.json(await repo.listSources(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function createSource(req, res, next) {
  const parsed = sourceSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  if (rejectUnfetchableUrl(res, parsed.data.url)) return;
  try {
    const source = await repo.createSource(parsed.data, { createdBy: req.user.id });
    await recordActivity(req, {
      action: "news_source.create",
      entityType: "news_source",
      entityId: source.id,
      summary: `Created news source "${source.name}" (${source.source_type})`,
    });
    res.status(201).json({ source });
  } catch (error) {
    next(error);
  }
}

export async function updateSource(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid source ID" });
  const parsed = sourceUpdateSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  if (rejectUnfetchableUrl(res, parsed.data.url)) return;
  try {
    const source = await repo.updateSource(id.data, parsed.data);
    if (!source) return notFound(res, "Source");
    await recordActivity(req, {
      action: "news_source.update",
      entityType: "news_source",
      entityId: source.id,
      summary: `Updated news source "${source.name}"`,
      details: Object.keys(parsed.data),
    });
    res.json({ source });
  } catch (error) {
    next(error);
  }
}

export async function deleteSource(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid source ID" });
  try {
    const deleted = await repo.deleteSource(id.data);
    if (!deleted) return notFound(res, "Source");
    await recordActivity(req, {
      action: "news_source.delete",
      entityType: "news_source",
      entityId: id.data,
      summary: "Deleted news source",
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function regenerateToken(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid source ID" });
  try {
    const source = await repo.updateSource(id.data, { webhook_token: repo.generateWebhookToken() });
    if (!source) return notFound(res, "Source");
    await recordActivity(req, {
      action: "news_source.token",
      entityType: "news_source",
      entityId: source.id,
      summary: `Rotated webhook token for "${source.name}"`,
    });
    res.json({ source });
  } catch (error) {
    next(error);
  }
}

export async function collectAll(req, res, next) {
  try {
    const results = await service.runAllCollections();
    const created = results.reduce((sum, entry) => sum + (entry.created || 0), 0);
    const duplicates = results.reduce((sum, entry) => sum + (entry.duplicates || 0), 0);
    await recordActivity(req, {
      action: "news_source.collect_all",
      entityType: "news_source",
      summary: `Collected all feeds — ${created} new, ${duplicates} duplicate`,
    });
    res.json({ results, summary: { sources: results.length, created, duplicates } });
  } catch (error) {
    next(error);
  }
}

export async function collectSource(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid source ID" });
  try {
    const result = await service.collectSourceById(id.data);
    if (!result) return notFound(res, "Source");
    await recordActivity(req, {
      action: "news_source.collect",
      entityType: "news_source",
      entityId: id.data,
      summary: `Collected feed — ${result.created} new, ${result.duplicates} duplicate`,
    });
    res.json({ result });
  } catch (error) {
    next(error);
  }
}

export async function listIngestions(req, res, next) {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  try {
    res.json(await repo.listIngestions(parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function getIngestion(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid ingestion ID" });
  try {
    const item = await repo.findIngestion(id.data);
    if (!item) return notFound(res, "Ingestion");
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function updateIngestion(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid ingestion ID" });
  const parsed = analysisFieldsSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "At least one field is required" });
  }
  try {
    const permissions = await getPermissionsForUser(req.user.id);
    const reviewOnly = ["approved", "needs_revision"].includes(parsed.data.ai_review_status);
    if (reviewOnly && !permissions.includes("news.review")) {
      return res.status(403).json({ error: "Missing permission: news.review" });
    }
    const item = await repo.updateIngestion(id.data, parsed.data);
    if (!item) return notFound(res, "Ingestion");
    await recordActivity(req, {
      action: "news_ingestion.update",
      entityType: "news_ingestion",
      entityId: item.id,
      summary: `Updated AI draft "${item.ai_title || item.original_title || item.id}"`,
      details: Object.keys(parsed.data),
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function reviewIngestion(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid ingestion ID" });
  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const item = await repo.updateIngestion(id.data, {
      ai_review_status: parsed.data.ai_review_status,
      ...(parsed.data.ai_notes !== undefined ? { ai_notes: parsed.data.ai_notes } : {}),
    });
    if (!item) return notFound(res, "Ingestion");
    await recordActivity(req, {
      action: "news_ingestion.review",
      entityType: "news_ingestion",
      entityId: item.id,
      summary: `AI draft marked ${parsed.data.ai_review_status}`,
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function reanalyzeIngestion(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid ingestion ID" });
  try {
    const existing = await repo.findIngestion(id.data);
    if (!existing) return notFound(res, "Ingestion");
    if (existing.status === "converted") {
      return res.status(409).json({ error: "This item has already been converted to an article" });
    }
    await repo.updateIngestion(id.data, { status: "analyzing" });
    const item = await service.analyzeIngestion(id.data);
    await recordActivity(req, {
      action: "news_ingestion.reanalyze",
      entityType: "news_ingestion",
      entityId: id.data,
      summary: "Re-ran AI analysis on a collected item",
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function rejectIngestion(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid ingestion ID" });
  try {
    const item = await repo.updateIngestion(id.data, { status: "rejected" });
    if (!item) return notFound(res, "Ingestion");
    await recordActivity(req, {
      action: "news_ingestion.reject",
      entityType: "news_ingestion",
      entityId: item.id,
      summary: "Rejected a collected news item",
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function convertIngestion(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid ingestion ID" });
  const parsed = convertSchema.safeParse(req.body || {});
  if (!parsed.success) return validationError(res, parsed);
  try {
    const ingestion = await repo.findIngestion(id.data);
    if (!ingestion) return notFound(res, "Ingestion");
    if (ingestion.article_id) return res.status(409).json({ error: "Already converted to an article" });
    if (["published", "scheduled"].includes(parsed.data.status) && !await hasPublishPermission(req)) {
      return res.status(403).json({ error: "Missing permission: news.publish" });
    }
    const source = ingestion.source_id ? await repo.findSource(ingestion.source_id) : null;
    const category = parsed.data.category || ingestion.ai_category || source?.category_hint || "समाज";
    if (!await repo.isActiveNewsCategory(category)) {
      return res.status(400).json({ error: "Select an active news category before converting this draft" });
    }
    const { status, ...overrides } = parsed.data;
    const article = await service.convertIngestionToArticle(ingestion, { status, overrides, actor: req.user });
    await recordActivity(req, {
      action: "news_ingestion.convert",
      entityType: "articles",
      entityId: article.id,
      summary: `AI draft converted to article (${status})`,
    });
    res.status(201).json({ article });
  } catch (error) {
    next(error);
  }
}

export async function createManualDraft(req, res, next) {
  const parsed = manualDraftSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const item = await service.createManualIngestion(parsed.data, { ingestedBy: req.user.id });
    await recordActivity(req, {
      action: "news_ingestion.manual",
      entityType: "news_ingestion",
      entityId: item.id,
      summary: "Created an AI draft from pasted content",
    });
    res.status(201).json({ item });
  } catch (error) {
    next(error);
  }
}

/** Public webhook entry point — authenticated by a per-source secret token. */
export async function webhook(req, res, next) {
  const token = String(req.params.token || "");
  const parsed = webhookIngestSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const source = await repo.findSourceByToken(token);
    if (!source) return res.status(404).json({ error: "Unknown or inactive webhook token" });
    const result = await service.ingestItem(source, {
      title: parsed.data.title,
      content: parsed.data.content,
      url: parsed.data.url,
      imageUrl: parsed.data.image_url,
      externalId: parsed.data.external_id,
    }, { method: "webhook" });
    if (result.skipped) return res.status(400).json({ error: "Empty item" });
    res.status(202).json({ accepted: true, duplicate: Boolean(result.duplicate), id: result.ingestion?.id || null });
  } catch (error) {
    next(error);
  }
}
