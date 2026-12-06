import { z } from "zod";

const blankToUndefined = (value) => (value === "" || value === null ? undefined : value);

// Feed/source/image URLs must be web URLs: z.string().url() alone also accepts
// javascript:, data: and file: URLs.
const httpUrlString = z.string().trim().url().max(2000).refine((value) => /^https?:\/\//iu.test(value), { message: "URL must use HTTP or HTTPS" });

const optionalText = (max) => z.preprocess(blankToUndefined, z.string().trim().max(max).optional().nullable());
const optionalUrl = z.preprocess(blankToUndefined, httpUrlString.optional().nullable());
const optionalBoolean = z.preprocess((value) => {
  if (value === "" || value === null) return undefined;
  if (typeof value === "string") return value === "true" || value === "1";
  return value;
}, z.boolean().optional());

export const SOURCE_TYPES = ["rss", "api", "webhook"];

export const newsCategorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  name_en: z.preprocess(
    (value) => value === "" ? null : value,
    z.string().trim().max(120).nullable().optional(),
  ),
  sort_order: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().int().min(0).max(10000).optional(),
  ),
  is_active: optionalBoolean,
}).strict();

export const newsCategoryUpdateSchema = newsCategorySchema.partial();

export const sourceSchema = z.object({
  name: z.string().trim().min(2).max(200),
  source_type: z.enum(SOURCE_TYPES),
  url: z.preprocess(blankToUndefined, httpUrlString.optional().nullable()),
  category_hint: optionalText(120),
  language: z.preprocess(blankToUndefined, z.string().trim().min(2).max(20).optional()),
  fetch_interval_minutes: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().int().min(5).max(1440).optional(),
  ),
  is_active: optionalBoolean,
  auto_analyze: optionalBoolean,
  auto_publish: optionalBoolean,
}).strict().refine((data) => data.source_type === "webhook" || Boolean(data.url), {
  message: "url is required for RSS/API sources",
  path: ["url"],
});

export const sourceUpdateSchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  source_type: z.enum(SOURCE_TYPES).optional(),
  url: z.preprocess(blankToUndefined, httpUrlString.optional().nullable()),
  category_hint: optionalText(120),
  language: z.preprocess(blankToUndefined, z.string().trim().min(2).max(20).optional()),
  fetch_interval_minutes: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce.number().int().min(5).max(1440).optional(),
  ),
  is_active: optionalBoolean,
  auto_analyze: optionalBoolean,
  auto_publish: optionalBoolean,
}).strict();

export const manualDraftSchema = z.object({
  title: optionalText(300),
  content: z.string().trim().min(20).max(100000),
  source_name: optionalText(200),
  source_url: optionalUrl,
  image_url: optionalUrl,
  category_hint: optionalText(120),
  language: z.preprocess(blankToUndefined, z.string().trim().min(2).max(20).optional()),
}).strict();

export const webhookIngestSchema = z.object({
  title: optionalText(300),
  content: z.string().trim().min(10).max(100000),
  url: optionalUrl,
  image_url: optionalUrl,
  external_id: optionalText(500),
  published_at: optionalText(40),
}).strict().refine((data) => Boolean(data.title || data.content), {
  message: "title or content is required",
  path: ["content"],
});

export const analysisFieldsSchema = z.object({
  ai_title: optionalText(300),
  ai_summary: optionalText(1000),
  ai_body: z.preprocess(blankToUndefined, z.string().trim().min(1).max(100000).optional().nullable()),
  ai_category: optionalText(120),
  ai_tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  ai_seo_title: optionalText(300),
  ai_seo_description: optionalText(1000),
  ai_language: optionalText(20),
  ai_review_status: z.enum(["unreviewed", "approved", "needs_revision"]).optional(),
  ai_notes: optionalText(2000),
}).strict();

export const reviewSchema = z.object({
  ai_review_status: z.enum(["unreviewed", "approved", "needs_revision"]),
  ai_notes: optionalText(2000),
}).strict();

export const convertSchema = z.object({
  status: z.enum(["draft", "pending", "published", "scheduled"]).default("pending"),
  scheduled_at: z.preprocess(blankToUndefined, z.string().datetime({ offset: true }).optional().nullable()),
  author: optionalText(200),
  is_featured: optionalBoolean,
  is_breaking: optionalBoolean,
  editorial_track: z.enum(["latest", "popular", "trending"]).optional(),
  title: optionalText(300),
  summary: optionalText(1000),
  body: z.preprocess(blankToUndefined, z.string().trim().min(1).max(100000).optional().nullable()),
  category: optionalText(120),
  image_url: optionalUrl,
  seo_title: optionalText(300),
  seo_description: optionalText(1000),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
}).strict().refine((data) => data.status !== "scheduled" || Boolean(data.scheduled_at), {
  message: "scheduled_at is required for scheduled articles",
  path: ["scheduled_at"],
});

export const listQuerySchema = z.object({
  status: z.string().trim().max(30).optional(),
  sourceId: z.string().uuid().optional(),
  ingestMethod: z.enum(["rss", "api", "webhook", "manual"]).optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const sourceListQuerySchema = z.object({
  sourceType: z.enum(SOURCE_TYPES).optional(),
  isActive: z.preprocess((value) => {
    if (value === "true") return true;
    if (value === "false") return false;
    return undefined;
  }, z.boolean().optional()),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
