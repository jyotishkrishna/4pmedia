import { z } from "zod";
import { query } from "../config/db.js";
import * as contentRepo from "../db/content.repo.js";
import * as newsPipelineRepo from "../db/newsPipeline.repo.js";
import {
  bulkDeleteNewsSchema,
  bulkNewsStatusSchema,
  validateContentPayload,
} from "../validators/content.validators.js";
import { recordActivity } from "../services/activityLog.service.js";
import { notifySubmitter } from "../services/notifications.service.js";
import { cleanupOrphanedArticleFiles } from "../services/scheduledPublishing.service.js";

const idSchema = z.string().uuid();
const listSchema = z.object({
  status: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

function validationError(res, result) {
  return res.status(400).json({
    error: "Validation failed",
    details: result.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

export async function list(req, res, next) {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  try {
    res.json(await contentRepo.listContent(req.params.type, parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function get(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid content ID" });
  try {
    const item = await contentRepo.findContent(req.params.type, id.data);
    if (!item) return res.status(404).json({ error: "Content not found" });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function create(req, res, next) {
  const parsed = validateContentPayload(req.params.type, req.body);
  if (!parsed) return res.status(404).json({ error: "Unknown content type" });
  if (!parsed.success) return validationError(res, parsed);
  try {
    if (req.params.type === "news" && !await newsPipelineRepo.isActiveNewsCategory(parsed.data.category)) {
      return res.status(400).json({ error: "Select an active news category before saving the article" });
    }
    const item = await contentRepo.createContent(req.params.type, parsed.data);
    await recordActivity(req, {
      action: "content.create",
      entityType: req.params.type,
      entityId: item.id,
      summary: `Created ${req.params.type} "${item.title || item.id}"`,
    });
    res.status(201).json({ item });
  } catch (error) {
    next(error);
  }
}

export async function update(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid content ID" });
  const parsed = validateContentPayload(req.params.type, req.body, true);
  if (!parsed) return res.status(404).json({ error: "Unknown content type" });
  if (!parsed.success) return validationError(res, parsed);
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({ error: "At least one content field is required" });
  }
  try {
    if (req.params.type === "news") {
      const current = await contentRepo.findContent("news", id.data);
      if (!current) return res.status(404).json({ error: "Content not found" });
      const categoryChanged = parsed.data.category
        && parsed.data.category.toLowerCase() !== current.category.toLowerCase();
      if (categoryChanged && !await newsPipelineRepo.isActiveNewsCategory(parsed.data.category)) {
        return res.status(400).json({ error: "Select an active news category" });
      }
      if (["published", "scheduled"].includes(parsed.data.status)
        && (parsed.data.status !== current.status || categoryChanged)
        && !await newsPipelineRepo.isActiveNewsCategory(parsed.data.category || current.category)) {
        return res.status(400).json({ error: "An active news category is required before publishing" });
      }
    }
    // Capture the listing's contact details before the update so publish /
    // reject decisions can notify the advertiser (free and premium listings).
    const before = req.params.type === "directory"
      ? await query(
        "SELECT status, email, business_name, reference_code FROM directory_listings WHERE id = $1",
        [id.data],
      )
      : null;
    const item = await contentRepo.updateContent(req.params.type, id.data, parsed.data);
    if (!item) return res.status(404).json({ error: "Content not found" });
    const previous = before?.rows[0];
    if (req.params.type === "directory" && previous?.email && parsed.data.status
      && parsed.data.status !== previous.status) {
      const reference = previous.reference_code || item.reference_code || "";
      if (parsed.data.status === "published") {
        await notifySubmitter({
          to: previous.email,
          subject: `4P Business Directory: "${previous.business_name}" प्रकाशित भयो`,
          text: `Namaste,\n\nतपाईंको व्यवसाय लिस्टिङ "${previous.business_name}" समीक्षा पछि 4P Business Directory मा प्रकाशित भएको छ।${reference ? `\n\nReference: ${reference}` : ""}\n\nस्थिति र नवीकरण "आवेदन / सोधपुछ ट्र्याक" मा reference र इमेल पठाएर हेर्न सकिन्छ।\n\n— 4P Media & Research Center`,
        });
      } else if (parsed.data.status === "rejected") {
        await notifySubmitter({
          to: previous.email,
          subject: `4P Business Directory: "${previous.business_name}" स्वीकृत भएन`,
          text: `Namaste,\n\nतपाईंको व्यवसाय लिस्टिङ "${previous.business_name}" प्रकाशनका लागि स्वीकृत भएन। कृपया विवरण सच्याएर पुनः पेश गर्नुहोस् वा 4P कार्यालयमा सम्पर्क गर्नुहोस्।${reference ? `\n\nReference: ${reference}` : ""}\n\n— 4P Media & Research Center`,
        });
      }
    }
    await recordActivity(req, {
      action: "content.update",
      entityType: req.params.type,
      entityId: item.id,
      summary: `Updated ${req.params.type} "${item.title || item.id}"`,
      details: Object.keys(parsed.data),
    });
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function remove(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid content ID" });
  try {
    const item = await contentRepo.deleteContent(req.params.type, id.data);
    if (!item) return res.status(404).json({ error: "Content not found" });
    await recordActivity(req, {
      action: "content.delete",
      entityType: req.params.type,
      entityId: id.data,
      summary: `Deleted ${req.params.type} "${item.title || item.id}"`,
    });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

export async function removeBulkNews(req, res, next) {
  const parsed = bulkDeleteNewsSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const deleted = await contentRepo.deleteNewsByIds(parsed.data.ids);
    if (!deleted.length) return res.status(404).json({ error: "No matching news articles found" });
    await cleanupOrphanedArticleFiles(deleted.flatMap((item) => [item.image_url, item.video_url]).filter(Boolean));
    await recordActivity(req, {
      action: "content.bulk_delete",
      entityType: "news",
      summary: `Bulk deleted ${deleted.length} news article(s)`,
      details: deleted.map(({ id, title }) => ({ id, title })),
    });
    res.json({ deletedCount: deleted.length });
  } catch (error) {
    next(error);
  }
}

export async function updateBulkNewsStatus(req, res, next) {
  const parsed = bulkNewsStatusSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    if (parsed.data.status === "published") {
      const inactiveCategories = await newsPipelineRepo.findInactiveNewsCategories(parsed.data.ids);
      if (inactiveCategories.length) {
        return res.status(400).json({
          error: "Every selected article must have an active category before publishing",
          articles: inactiveCategories,
        });
      }
    }
    const updated = await contentRepo.updateNewsStatusByIds(parsed.data.ids, parsed.data.status);
    if (!updated.length) return res.status(404).json({ error: "No matching news articles found" });
    const action = parsed.data.status === "published" ? "content.bulk_publish" : "content.bulk_unpublish";
    await recordActivity(req, {
      action,
      entityType: "news",
      summary: `${parsed.data.status === "published" ? "Published" : "Unpublished"} ${updated.length} news article(s)`,
      details: updated.map(({ id, title }) => ({ id, title })),
    });
    res.json({ updatedCount: updated.length, status: parsed.data.status });
  } catch (error) {
    next(error);
  }
}
