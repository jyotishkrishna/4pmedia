import { z } from "zod";
import { optionalPhoneNumberSchema } from "./phone.validators.js";
import { optionalEmailSchema, requireEmailOrPhone } from "./contact.validators.js";

export const callCenterLeadTypes = Object.freeze([
  "contact",
  "research",
  "business_enquiry",
  "job_application",
  "buy_request",
]);

export const callCenterCategories = Object.freeze([
  "general",
  "research",
  "business_enquiry",
  "job_application",
  "buy_request",
  "other",
]);

export const callCenterSources = Object.freeze([
  "phone",
  "website",
  "referral",
  "walk_in",
  "social_media",
  "email",
  "other",
]);

const callCenterLeadType = z.enum(callCenterLeadTypes);

export const callCenterListSchema = z.object({
  type: callCenterLeadType.optional(),
  category: z.enum(callCenterCategories).optional(),
  source: z.enum(callCenterSources).optional(),
  assignee: z.string().uuid().optional(),
  status: z.enum(["pending", "in_progress", "resolved", "rejected"]).optional(),
  follow_up: z.enum(["due", "scheduled", "none"]).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

export const callCenterCallSchema = z.object({
  direction: z.enum(["incoming", "outgoing"]),
  outcome: z.enum([
    "answered",
    "no_answer",
    "voicemail",
    "callback_requested",
    "wrong_number",
    "not_interested",
    "converted",
  ]),
  notes: z.string().trim().max(5000).optional().default(""),
  follow_up_at: z.preprocess(
    (value) => value === "" || value == null ? null : value,
    z.string().date().nullable(),
  ),
}).strict().superRefine((call, context) => {
  if (call.outcome === "callback_requested" && !call.follow_up_at) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["follow_up_at"],
      message: "A follow-up date is required when a callback is requested",
    });
  }
});

const callCenterManualLeadBaseSchema = z.object({
  name: z.string().trim().min(1).max(200),
  phone: optionalPhoneNumberSchema,
  email: optionalEmailSchema,
  company: z.string().trim().max(240).optional().default(""),
  notes: z.string().trim().max(5000).optional().default(""),
  category: z.enum(callCenterCategories).default("general"),
  source: z.enum(callCenterSources).default("phone"),
  status: z.enum(["pending", "in_progress", "resolved", "rejected"]).default("pending"),
  follow_up_at: z.preprocess(
    (value) => value === "" || value == null ? null : value,
    z.string().date().nullable(),
  ),
  assigned_staff_id: z.preprocess(
    (value) => value === "" || value == null ? null : value,
    z.string().uuid().nullable(),
  ),
  initial_call: z.object({
    direction: z.enum(["incoming", "outgoing"]),
    outcome: z.enum([
      "answered",
      "no_answer",
      "voicemail",
      "callback_requested",
      "wrong_number",
      "not_interested",
      "converted",
    ]),
    notes: z.string().trim().max(5000).optional().default(""),
  }).strict().nullable().default(null),
}).strict().superRefine((lead, context) => {
  if (lead.initial_call?.outcome === "callback_requested" && !lead.follow_up_at) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["follow_up_at"],
      message: "A follow-up date is required when the initial call requests a callback",
    });
  }
});

export const callCenterManualLeadSchema = requireEmailOrPhone(
  callCenterManualLeadBaseSchema,
);

export { callCenterLeadType };
