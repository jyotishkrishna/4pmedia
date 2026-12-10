import { z } from "zod";
import { optionalDate, optionalText, optionalUrl } from "./content.validators.js";
import { optionalPhoneNumberSchema } from "./phone.validators.js";
import { optionalEmailSchema, requireEmailOrPhone } from "./contact.validators.js";

const email = z.string().trim().email().max(254);
const optionalPhone = optionalPhoneNumberSchema;
const optionalEmail = optionalEmailSchema;
const optionalNumber = (max) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.coerce.number().finite().min(0).max(max).optional(),
);
const optionalPositiveInteger = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.coerce.number().int().positive().max(100000000).optional(),
);

export const newsTipSchema = requireEmailOrPhone(z.object({
  name: z.string().trim().min(2).max(200),
  email: optionalEmail,
  phone: optionalPhone,
  description: z.string().trim().min(5).max(10000),
}).strict());

export const jobApplicationSchema = requireEmailOrPhone(z.object({
  job_id: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  email: optionalEmail,
  phone: optionalPhone,
  cover_letter: optionalText(20000),
  experience_level: optionalText(60),
  education: optionalText(200),
  consent: z.literal("true"),
}).strict());

export const buyRequestSchema = requireEmailOrPhone(z.object({
  listing_id: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  email: optionalEmail,
  phone: optionalPhone,
  quantity: optionalPositiveInteger,
  message: optionalText(5000),
  consent: z.literal("true"),
}).strict());

export const serviceEnquirySchema = requireEmailOrPhone(z.object({
  name: z.string().trim().min(2).max(200),
  organization: optionalText(240),
  email: optionalEmail,
  phone: optionalPhone,
  service_key: z.enum([
    "media_content",
    "digital_marketing",
    "advertising",
    "business_story",
    "4p_tv",
    "social_media_promotion",
    "fact_check",
    "research",
    "website_digital_services",
    "brand_solutions",
    "other",
  ]),
  message: z.string().trim().min(5).max(10000),
  budget_range: optionalText(100),
  timeline: optionalText(100),
  consent: z.literal("true"),
}).strict());

export const submissionSchemas = Object.freeze({
  jobs: requireEmailOrPhone(z.object({
    title: z.string().trim().min(2).max(240),
    company_name: z.string().trim().min(2).max(240),
    education: optionalText(200),
    contact_name: z.string().trim().min(2).max(200),
    contact_email: optionalEmail,
    contact_phone: optionalPhone,
    category: z.string().trim().min(1).max(120),
    salary_text: optionalText(120),
    salary_negotiable: z.enum(["true", "false"]).transform((value) => value === "true"),
    location: optionalText(160),
    salary_min: optionalNumber(100000000),
    salary_max: optionalNumber(100000000),
    experience_level: optionalText(60),
    employment_type: optionalText(60),
    description: optionalText(20000),
    requirements: optionalText(10000),
    closes_at: optionalDate,
    application_url: optionalUrl,
    application_method: optionalText(200),
    consent: z.literal("true"),
  }).strict().refine((data) => data.salary_min === undefined
    || data.salary_max === undefined
    || data.salary_min <= data.salary_max, {
    message: "salary_min must not exceed salary_max",
    path: ["salary_min"],
  }), "contact_email", "contact_phone"),
  marketplace: requireEmailOrPhone(z.object({
    title: z.string().trim().min(2).max(240),
    category: z.string().trim().min(1).max(120),
    condition: optionalText(80),
    price: z.preprocess(
      (value) => value === "" ? undefined : value,
      z.coerce.number().finite().min(0).max(1000000000).optional().nullable(),
    ),
    price_negotiable: z.enum(["true", "false"]).transform((value) => value === "true"),
    location: optionalText(160),
    seller_name: z.string().trim().min(2).max(200),
    seller_phone: optionalPhone,
    seller_email: optionalEmail,
    whatsapp: optionalPhoneNumberSchema,
    consent: z.literal("true"),
    description: optionalText(20000),
  }).strict(), "seller_email", "seller_phone"),
  directory: requireEmailOrPhone(z.object({
    business_name: z.string().trim().min(2).max(240),
    category: z.string().trim().min(1).max(120),
    city: optionalText(120),
    province: optionalText(120),
    phone: optionalPhone,
    email: optionalEmail,
    website: optionalUrl,
    description: optionalText(10000),
    consent: z.literal("true"),
  }).strict()),
  research: requireEmailOrPhone(z.object({
    name: z.string().trim().min(2).max(200),
    organization: optionalText(240),
    email: optionalEmail,
    phone: optionalPhone,
    research_type: z.string().trim().min(1).max(100),
    target_audience: optionalText(2000),
    geography: optionalText(200),
    sample_size: optionalPositiveInteger,
    deadline: optionalDate,
    budget_range: optionalText(100),
    description: optionalText(10000),
  }).strict()),
  contact: requireEmailOrPhone(z.object({
    name: z.string().trim().min(2).max(200),
    organization: optionalText(240),
    phone: optionalPhone,
    email: optionalEmail,
    subject: z.string().trim().min(1).max(100),
    message: z.string().trim().min(1).max(10000),
    consent: z.literal("true"),
  }).strict()),
  newsletter: z.object({
    name: optionalText(200),
    email,
  }).strict(),
});

export const submissionTypes = Object.freeze({
  jobs: { permission: "jobs.moderate" },
  marketplace: { permission: "buysell.moderate" },
  research: { permission: "research.manage" },
  contact: { permission: "leads.manage" },
  newsletter: { permission: "newsletter.manage" },
  job_application: { permission: "jobs.moderate" },
  buy_request: { permission: "buysell.moderate" },
  business_enquiry: { permission: "leads.manage" },
});

/** Every submission table now carries a public reference code. */
export const referencePrefixes = Object.freeze({
  contact: "CON",
  research: "RES",
  job_application: "JOB",
  buy_request: "BUY",
  business_enquiry: "DIR",
});
