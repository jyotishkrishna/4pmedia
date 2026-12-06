import { z } from "zod";
import { optionalPhoneNumberSchema } from "./phone.validators.js";

export const optionalText = (max) => z.string().trim().max(max).optional().nullable();
const optionalNumber = (max) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.coerce.number().finite().min(0).max(max).optional().nullable(),
);
export const optionalDate = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().date().optional().nullable(),
);
/**
 * Optional absolute http(s) URL. Plain `z.string().url()` also accepts
 * "javascript:" / "data:" URLs, which become stored XSS once rendered as an href.
 */
export const optionalUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().url().max(2000)
    .refine((value) => /^https?:\/\//i.test(value), "URL must start with http:// or https://")
    .optional().nullable(),
);

const article = z.object({
  title: z.string().trim().min(3).max(300),
  summary: z.string().trim().max(1000).default(""),
  body: z.string().trim().min(1).max(100000),
  category: z.string().trim().min(1).max(120),
  author: optionalText(200),
  source: optionalText(300),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  image_url: optionalUrl,
  video_url: optionalUrl,
  seo_title: optionalText(300),
  seo_description: optionalText(1000),
  is_featured: z.boolean().optional(),
  is_breaking: z.boolean().optional(),
  editorial_track: z.enum(["latest", "popular", "trending"]).optional(),
  scheduled_at: z.string().datetime({ offset: true }).optional().nullable(),
  ai_generated: z.boolean().optional(),
  ai_review_status: z.enum(["unreviewed", "approved", "needs_revision"]).optional(),
  status: z.enum(["draft", "pending", "published", "rejected", "scheduled"]).optional(),
}).strict();

const directory = z.object({
  business_name: z.string().trim().min(2).max(240),
  description: z.string().trim().max(10000).default(""),
  category: z.string().trim().min(1).max(120),
  city: optionalText(120),
  province: optionalText(120),
  phone: optionalPhoneNumberSchema,
  email: z.string().trim().email().max(254).optional().nullable(),
  website: optionalUrl,
  status: z.enum(["pending", "published", "rejected"]).optional(),
}).strict();

const job = z.object({
  title: z.string().trim().min(2).max(240),
  company_name: z.string().trim().min(2).max(240),
  education: optionalText(200),
  description: z.string().trim().max(20000).default(""),
  requirements: z.string().trim().max(10000).default(""),
  category: z.string().trim().min(1).max(120),
  salary_text: optionalText(120),
  contact_name: optionalText(200),
  contact_email: z.string().trim().email().max(254).optional().nullable(),
  contact_phone: optionalPhoneNumberSchema,
  location: optionalText(160),
  employment_type: optionalText(60),
  experience_level: optionalText(60),
  salary_min: optionalNumber(100000000),
  salary_max: optionalNumber(100000000),
  salary_negotiable: z.boolean().optional(),
  application_url: optionalUrl,
  application_method: optionalText(200),
  closes_at: optionalDate,
  is_featured: z.boolean().optional(),
  status: z.enum(["pending", "published", "rejected", "closed"]).optional(),
});

const marketplace = z.object({
  title: z.string().trim().min(2).max(240),
  description: z.string().trim().max(20000).default(""),
  category: z.string().trim().min(1).max(120),
  condition: optionalText(80),
  price: optionalNumber(1000000000),
  price_negotiable: z.boolean().optional(),
  location: optionalText(160),
  seller_name: z.string().trim().min(2).max(200),
  seller_phone: optionalPhoneNumberSchema,
  expires_at: optionalDate,
  seller_email: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().email().max(254).optional().nullable()),
  whatsapp: optionalPhoneNumberSchema,
  status: z.enum(["pending", "published", "rejected", "sold"]).optional(),
}).strict();

export const contentTypes = Object.freeze({
  news: { table: "articles", permission: "news.edit", schema: article, discriminator: "news" },
  business: { table: "articles", permission: "news.edit", schema: article, discriminator: "business" },
  directory: { table: "directory_listings", permission: "directory.moderate", schema: directory },
  jobs: { table: "job_posts", permission: "jobs.moderate", schema: job },
  marketplace: { table: "marketplace_listings", permission: "buysell.moderate", schema: marketplace },
});

const bulkNewsIdsSchema = z.array(z.string().uuid()).min(1).max(100)
  .refine((ids) => new Set(ids).size === ids.length, "Duplicate news IDs are not allowed");

export const bulkDeleteNewsSchema = z.object({
  ids: bulkNewsIdsSchema,
}).strict();

export const bulkNewsStatusSchema = z.object({
  ids: bulkNewsIdsSchema,
  status: z.enum(["published", "draft"]),
}).strict();

export function validateContentPayload(type, payload, partial = false) {
  const config = contentTypes[type];
  if (!config) return null;
  const schema = partial ? config.schema.partial() : config.schema;
  const result = type === "jobs"
    ? schema.refine((data) => data.salary_min == null
      || data.salary_max == null
      || data.salary_min <= data.salary_max, {
      message: "salary_min must not exceed salary_max",
      path: ["salary_min"],
    }).safeParse(payload)
    : schema.safeParse(payload);
  if (result.success && config.discriminator && result.data.status === "scheduled" && !result.data.scheduled_at) {
    return {
      success: false,
      error: new z.ZodError([{
        code: z.ZodIssueCode.custom,
        message: "scheduled_at is required for scheduled news",
        path: ["scheduled_at"],
      }]),
    };
  }
  if (result.success && partial && payload !== null && typeof payload === "object" && !Array.isArray(payload)) {
    return {
      ...result,
      data: Object.fromEntries(
        Object.entries(result.data).filter(([key]) => Object.hasOwn(payload, key)),
      ),
    };
  }
  return result;
}
