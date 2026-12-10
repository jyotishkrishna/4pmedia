import { z } from "zod";
import { optionalPhoneNumberSchema } from "./phone.validators.js";
import { optionalEmailSchema, requireEmailOrPhone } from "./contact.validators.js";

export const eventSchema = z.object({
  visitor_id: z.string().uuid(),
  event_type: z.enum([
    "page_view", "click", "scroll_50", "link_click", "news_click", "business_profile_view",
    "job_application_click", "buysell_enquiry_click", "contact_call_click",
    "contact_whatsapp_click", "website_click", "ad_impression", "ad_click",
    "premium_conversion",
  ]),
  target_type: z.enum(["news", "business", "job", "marketplace", "ad", "premium", "contact", "website", "other"]).default("other"),
  target_id: z.string().uuid().optional().nullable(),
  // Path only: query strings/fragments can carry emails, tokens or reference codes.
  page_path: z.string().trim().max(300).default("/").transform((value) => value.split(/[?#]/u)[0] || "/"),
}).strict();

const visitorProfileBaseSchema = z.object({
  visitor_id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(2).max(200),
  email: optionalEmailSchema,
  phone: optionalPhoneNumberSchema,
  interest: z.enum(["news", "business", "research", "jobs", "marketplace", "digital_media", "other"]),
  consent: z.literal("true"),
  behavior_tracking_consent: z.enum(["true", "false"]).default("false").transform((value) => value === "true"),
}).strict().refine((profile) => !profile.behavior_tracking_consent || Boolean(profile.visitor_id), {
  message: "visitor_id is required when behavior tracking is accepted",
  path: ["visitor_id"],
});
export const visitorProfileSchema = requireEmailOrPhone(visitorProfileBaseSchema);
