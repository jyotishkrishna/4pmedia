import { z } from "zod";
import { businessToday } from "../config/env.js";
import { optionalPhoneNumberSchema } from "./phone.validators.js";
import { optionalEmailSchema, requireEmailOrPhone } from "./contact.validators.js";

const optionalText = (max) => z.string().trim().max(max).optional().nullable();
const optionalEmail = optionalEmailSchema;
const optionalUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().url().max(2000).refine((value) => /^https?:\/\//iu.test(value), { message: "URL must use HTTP or HTTPS" }).optional().nullable(),
);
const optionalHttpsUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().url().max(2000).refine((value) => value.startsWith("https://"), {
    message: "URL must use HTTPS",
  }).optional().nullable(),
);
const optionalDestinationUrl = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().min(1).max(2000).refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" || parsed.protocol === "tel:";
    } catch {
      return false;
    }
  }, { message: "Destination must use HTTPS or tel:" }).optional().nullable(),
);
const destinationUrl = z.string().trim().min(1).max(2000).refine((value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "tel:";
  } catch {
    return false;
  }
}, { message: "Destination must use HTTPS or tel:" });
const optionalDateTime = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().datetime({ offset: true }).optional().nullable(),
);
const pageSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const MAX_PAYMENT_AMOUNT = 9999999999.99;
const MAX_AD_AMOUNT = MAX_PAYMENT_AMOUNT;

export const paymentListSchema = pageSchema.extend({
  status: z.enum(["pending", "success", "failed", "refunded"]).optional(),
  transaction_type: z.enum(["payment", "renewal", "refund"]).optional(),
});
export const paymentCreateSchema = z.object({
  payment_ref: z.string().trim().min(2).max(100).optional(),
  transaction_type: z.enum(["payment", "renewal"]).default("payment"),
  customer_name: z.string().trim().min(2).max(200),
  customer_email: optionalEmail,
  purpose: z.enum(["premium", "advertising", "business", "jobs", "other"]).default("other"),
  subscription_id: z.string().uuid().optional().nullable(),
  amount: z.coerce.number().finite().min(0).max(MAX_PAYMENT_AMOUNT),
  currency: z.string().trim().length(3).default("NPR"),
  gateway: z.enum(["manual", "esewa", "khalti", "stripe", "other", "esewa_wallet", "khalti_wallet"]).default("manual"),
  status: z.enum(["pending", "success", "failed"]).default("pending"),
  invoice_number: optionalText(100),
  notes: optionalText(5000),
}).strict()
  .refine((data) => !["esewa", "khalti"].includes(data.gateway) || data.amount > 0, {
    message: "Online gateway payments require an amount greater than zero",
    path: ["amount"],
  })
  .refine((data) => !data.subscription_id || data.purpose === "premium", {
    message: "Subscription payments must use the premium purpose",
    path: ["purpose"],
  })
  .refine((data) => data.transaction_type !== "renewal"
    || (data.purpose === "premium" && Boolean(data.subscription_id)), {
    message: "Premium renewal payments must reference a subscription",
    path: ["subscription_id"],
  });
export const paymentUpdateSchema = z.object({
  status: z.enum(["pending", "success", "failed"]).optional(),
  amount: z.coerce.number().finite().positive().max(MAX_PAYMENT_AMOUNT).optional(),
  invoice_number: optionalText(100),
  notes: optionalText(5000),
}).strict();
export const refundSchema = z.object({
  payment_ref: z.string().trim().min(2).max(100).optional(),
  amount: z.coerce.number().finite().positive().max(MAX_PAYMENT_AMOUNT),
  notes: optionalText(5000),
}).strict();

export const subscriptionListSchema = pageSchema.extend({
  status: z.enum(["pending", "active", "expired", "cancelled"]).optional(),
});
export const subscriptionCreateSchema = z.object({
  customer_type: z.enum(["business", "employer", "listing", "other"]),
  customer_name: z.string().trim().min(2).max(200),
  customer_email: optionalEmail,
  plan_name: z.string().trim().min(2).max(120),
  status: z.enum(["pending", "active", "expired", "cancelled"]).default("pending"),
  starts_at: optionalDateTime,
  expires_at: optionalDateTime,
  renewal_period: z.enum(["monthly", "quarterly", "yearly", "custom"]).default("monthly"),
  auto_renew: z.boolean().default(false),
}).strict().refine((data) => !data.starts_at || !data.expires_at
  || new Date(data.expires_at) > new Date(data.starts_at), {
  message: "expires_at must be later than starts_at",
  path: ["expires_at"],
}).refine((data) => data.renewal_period !== "custom" || Boolean(data.expires_at), {
  message: "expires_at is required for a custom renewal period",
  path: ["expires_at"],
});
export const subscriptionUpdateSchema = z.object({
  status: z.enum(["pending", "active", "expired", "cancelled"]).optional(),
  starts_at: optionalDateTime,
  expires_at: optionalDateTime,
  renewal_period: z.enum(["monthly", "quarterly", "yearly", "custom"]).optional(),
  auto_renew: z.boolean().optional(),
}).strict().refine((data) => !data.starts_at || !data.expires_at
  || new Date(data.expires_at) > new Date(data.starts_at), {
  message: "expires_at must be later than starts_at",
  path: ["expires_at"],
}).refine((data) => data.renewal_period !== "custom" || data.expires_at !== undefined, {
  message: "expires_at must be supplied when changing to a custom renewal period",
  path: ["expires_at"],
});
export const renewalSchema = z.object({
  payment_ref: z.string().trim().min(2).max(100).optional(),
  amount: z.coerce.number().finite().min(0).max(MAX_PAYMENT_AMOUNT),
  currency: z.string().trim().length(3).default("NPR"),
  gateway: z.literal("manual").default("manual"),
  invoice_number: optionalText(100),
  notes: optionalText(5000),
}).strict();

export const gatewayUpdateSchema = z.object({
  environment: z.enum(["test", "live"]),
  public_key: optionalText(500),
  is_enabled: z.boolean(),
}).strict();

export const adListSchema = pageSchema.extend({
  status: z.enum(["pending", "active", "inactive", "rejected", "expired"]).optional(),
});
const adPlacementSchema = z.enum([
  "top_header_banner",
  "homepage_main_banner",
  "homepage_standard_banner",
  "sidebar_premium_banner",
  "sidebar_standard_banner",
  "news_article_banner",
  "in_content_ad",
  "sticky_floating_ad",
  "popup_ad",
  "full_screen_interstitial",
  "native_in_feed",
  "sponsored_business_article",
  "featured_business_ad",
  "category_sponsorship",
]);
const adFields = z.object({
  title: z.string().trim().min(2).max(240),
  advertiser_name: z.string().trim().min(2).max(200),
  advertiser_email: optionalEmail,
  advertiser_phone: optionalPhoneNumberSchema,
  ad_space: adPlacementSchema,
  banner_url: optionalUrl,
  creative_type: z.enum(["image", "gif", "html5"]).default("image"),
  creative_url: optionalHttpsUrl,
  cta_label: optionalText(60),
  category: optionalText(120),
  approval_status: z.enum(["pending", "approved", "rejected"]).default("approved"),
  quoted_amount: z.coerce.number().finite().min(0).max(MAX_AD_AMOUNT).default(0),
  sponsored_content: optionalText(10000),
  sponsored_url: optionalDestinationUrl,
  start_date: z.string().date(),
  end_date: z.string().date(),
  status: z.enum(["pending", "active", "inactive", "rejected", "expired"]).default("inactive"),
  target_device: z.enum(["all", "desktop", "mobile"]).default("all"),
  impressions: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  clicks: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
}).strict();
export const adCreateSchema = requireEmailOrPhone(adFields.refine((data) => data.end_date >= data.start_date, {
  message: "end_date must not be earlier than start_date",
  path: ["end_date"],
}).refine((data) => data.status !== "active" || Boolean(data.sponsored_url), {
  message: "A destination URL is required before a campaign can go active",
  path: ["sponsored_url"],
}), "advertiser_email", "advertiser_phone");
export const adUpdateSchema = adFields.partial().refine((data) => !data.start_date || !data.end_date
  || data.end_date >= data.start_date, {
  message: "end_date must not be earlier than start_date",
  path: ["end_date"],
}).refine((data) => data.status !== "active" || Boolean(data.sponsored_url), {
  message: "A destination URL is required before a campaign can go active",
  path: ["sponsored_url"],
});

const advertiserCampaignBaseSchema = z.object({
  title: z.string().trim().min(2).max(240),
  advertiser_name: z.string().trim().min(2).max(200),
  advertiser_email: optionalEmail,
  advertiser_phone: optionalPhoneNumberSchema,
  ad_space: adPlacementSchema,
  creative_type: z.enum(["image", "gif", "html5"]).default("image"),
  creative_url: optionalHttpsUrl,
  banner_url: optionalHttpsUrl,
  sponsored_content: optionalText(10000),
  sponsored_url: destinationUrl,
  cta_label: optionalText(60),
  category: optionalText(120),
  start_date: z.string().date(),
  end_date: z.string().date(),
  target_device: z.enum(["all", "desktop", "mobile"]).default("all"),
  gateway: z.enum(["esewa", "khalti"]),
}).strict().refine((data) => data.end_date >= data.start_date, {
  message: "end_date must not be earlier than start_date",
  path: ["end_date"],
}).refine((data) => data.start_date >= businessToday(), {
  message: "Campaign start date cannot be in the past",
  path: ["start_date"],
}).refine((data) => {
  const duration = Date.parse(`${data.end_date}T00:00:00Z`) - Date.parse(`${data.start_date}T00:00:00Z`);
  return duration <= 364 * 86400000;
}, {
  message: "Campaign duration cannot exceed 365 days",
  path: ["end_date"],
}).refine((data) => data.creative_type !== "html5" || Boolean(data.creative_url), {
  message: "An HTTPS creative URL is required for HTML5 ads",
  path: ["creative_url"],
}).refine((data) => data.ad_space !== "sponsored_business_article"
  || Boolean(data.sponsored_content?.trim()), {
  message: "Sponsored content is required for a sponsored business article",
  path: ["sponsored_content"],
});
export const advertiserCampaignSchema = requireEmailOrPhone(
  advertiserCampaignBaseSchema,
  "advertiser_email",
  "advertiser_phone",
);
export const advertiserCampaignStatusSchema = z.object({
  status: z.enum(["inactive", "active"]),
}).strict();
export const adSpaceUpdateSchema = z.object({
  daily_price: z.coerce.number().finite().min(0).max(MAX_AD_AMOUNT),
  cooldown_hours: z.coerce.number().int().min(0).max(8760).default(0),
  is_active: z.boolean(),
}).strict();

export function parseCommercialPayload(schema, payload) {
  return schema.safeParse(payload);
}
