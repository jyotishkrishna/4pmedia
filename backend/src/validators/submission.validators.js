import { z } from "zod";

const phone = z.string().trim().min(7).max(20);
const email = z.string().trim().email().max(254);
const optionalText = (max) => z.string().trim().max(max).optional().nullable();
const optionalNumber = (max) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.coerce.number().finite().min(0).max(max).optional(),
);
const optionalPositiveInteger = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.coerce.number().int().positive().max(100000000).optional(),
);
const optionalDate = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().date().optional().nullable(),
);

export const newsTipSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email,
  phone,
  description: z.string().trim().min(5).max(10000),
}).strict();

export const jobApplicationSchema = z.object({
  job_id: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  email,
  phone,
  cover_letter: optionalText(20000),
  experience_level: optionalText(60),
  education: optionalText(200),
  consent: z.literal("true"),
}).strict();

export const buyRequestSchema = z.object({
  listing_id: z.string().uuid(),
  name: z.string().trim().min(2).max(200),
  email,
  phone,
  quantity: optionalPositiveInteger,
  message: optionalText(5000),
  consent: z.literal("true"),
}).strict();

export const serviceEnquirySchema = z.object({
  name: z.string().trim().min(2).max(200),
  organization: optionalText(240),
  email,
  phone,
  service_key: z.enum([
    "media_content",
    "digital_marketing",
    "advertising",
    "business_story",
    "4p_tv",
    "social_media_promotion",
    "research",
    "website_digital_services",
    "brand_solutions",
    "other",
  ]),
  message: z.string().trim().min(5).max(10000),
  budget_range: optionalText(100),
  timeline: optionalText(100),
  consent: z.literal("true"),
}).strict();

export const submissionSchemas = Object.freeze({
  jobs: z.object({
    title: z.string().trim().min(2).max(240),
    company_name: z.string().trim().min(2).max(240),
    education: optionalText(200),
    contact_name: z.string().trim().min(2).max(200),
    contact_email: email,
    contact_phone: phone,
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
    application_url: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().url().max(2000).optional().nullable()),
    application_method: optionalText(200),
    consent: z.literal("true"),
  }).strict().refine((data) => data.salary_min === undefined
    || data.salary_max === undefined
    || data.salary_min <= data.salary_max, {
    message: "salary_min must not exceed salary_max",
    path: ["salary_min"],
  }),
  marketplace: z.object({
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
    seller_phone: phone,
    seller_email: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().email().max(254).optional().nullable()),
    whatsapp: optionalText(30),
    consent: z.literal("true"),
    description: optionalText(20000),
  }).strict(),
  directory: z.object({
    business_name: z.string().trim().min(2).max(240),
    category: z.string().trim().min(1).max(120),
    city: optionalText(120),
    province: optionalText(120),
    phone: phone,
    email: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().email().max(254).optional().nullable()),
    website: z.preprocess((value) => value === "" ? undefined : value, z.string().trim().url().max(2000).optional().nullable()),
    description: optionalText(10000),
    consent: z.literal("true"),
  }).strict(),
  research: z.object({
    name: z.string().trim().min(2).max(200),
    organization: optionalText(240),
    email,
    phone,
    research_type: z.string().trim().min(1).max(100),
    target_audience: optionalText(2000),
    geography: optionalText(200),
    sample_size: optionalPositiveInteger,
    deadline: optionalDate,
    budget_range: optionalText(100),
    description: optionalText(10000),
  }).strict(),
  contact: z.object({
    name: z.string().trim().min(2).max(200),
    organization: optionalText(240),
    phone,
    email,
    subject: z.string().trim().min(1).max(100),
    message: z.string().trim().min(1).max(10000),
    consent: z.literal("true"),
  }).strict(),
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
