import { z } from "zod";
import * as contentRepo from "../db/content.repo.js";
import * as submissionsRepo from "../db/submissions.repo.js";
import * as usersRepo from "../db/users.repo.js";
import { withTransaction, query } from "../config/db.js";
import * as storage from "../services/storage/index.js";
import { notifyStaff, notifySubmitter } from "../services/notifications.service.js";
import { recordActivity } from "../services/activityLog.service.js";
import { businessToday, env } from "../config/env.js";
import { isEmailConfigured } from "../services/email.service.js";
import {
  buyRequestSchema,
  jobApplicationSchema,
  newsTipSchema,
  serviceEnquirySchema,
  submissionSchemas,
} from "../validators/submission.validators.js";

const idSchema = z.string().uuid();
const listSchema = z.object({
  status: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
const followUpFields = {
  assigned_staff_id: z.string().uuid().nullable().optional(),
  follow_up_at: z.string().date().nullable().optional(),
  internal_notes: z.string().trim().max(5000).nullable().optional(),
};
const statusSchemas = {
  research: z.object({ status: z.enum(["pending", "in_progress", "completed", "rejected"]) }).strict(),
  contact: z.object({
    status: z.enum(["pending", "in_progress", "resolved", "rejected"]).optional(),
    ...followUpFields,
  }).strict().refine((data) => Object.keys(data).length > 0, "At least one field is required"),
  newsletter: z.object({ name: z.string().trim().max(200).optional().nullable(), is_subscribed: z.boolean() }).strict(),
  jobs: z.object({ status: z.enum(["pending", "published", "rejected", "closed"]) }).strict(),
  marketplace: z.object({ status: z.enum(["pending", "published", "rejected", "sold"]) }).strict(),
  job_application: z.object({
    status: z.enum(["pending", "in_progress", "resolved", "rejected"]).optional(),
    ...followUpFields,
  }).strict().refine((data) => Object.keys(data).length > 0, "At least one field is required"),
  buy_request: z.object({
    status: z.enum(["pending", "in_progress", "resolved", "rejected"]).optional(),
    ...followUpFields,
  }).strict().refine((data) => Object.keys(data).length > 0, "At least one field is required"),
  business_enquiry: z.object({
    status: z.enum(["pending", "in_progress", "resolved", "rejected"]).optional(),
    ...followUpFields,
  }).strict().refine((data) => Object.keys(data).length > 0, "At least one field is required"),
};

const notificationTypes = {
  contact: "contact",
  research: "research",
  job_application: "job_application",
  buy_request: "buy_request",
  business_enquiry: "business_enquiry",
  directory: "listing",
};

const statusLabels = {
  pending: "Pending",
  in_progress: "In progress",
  resolved: "Resolved",
  rejected: "Rejected",
  completed: "Completed",
};

const typeLabels = {
  contact: "सम्पर्क अनुरोध",
  research: "अनुसन्धान अनुरोध",
  job_application: "रोजगारी आवेदन",
  buy_request: "किनुको अनुरोध",
  business_enquiry: "व्यवसाय सोधपुछ",
  directory: "व्यवसाय लिस्टिङ",
};

const serviceLabels = {
  media_content: "Media & Content",
  digital_marketing: "Digital Marketing",
  advertising: "Advertising",
  business_story: "Business Story",
  "4p_tv": "4P TV",
  social_media_promotion: "Social Media Promotion",
  fact_check: "Fact-Check & Verification",
  research: "Research",
  website_digital_services: "Website/Digital Services",
  brand_solutions: "Brand Solutions",
  other: "Other",
};

function trackingNote(reference) {
  return reference
    ? `तपाईंको reference: ${reference} — वेबसाइटको "आवेदन / सोधपुछ ट्र्याक" मा यो reference र इमेल पठाएर स्थिति हेर्न सक्नुहुन्छ।`
    : "";
}

async function announceNewSubmission({ type, title, body, entityId, reference, submitterEmail }) {
  await notifyStaff({
    type: notificationTypes[type] || "contact",
    title,
    body,
    entityType: "submission",
    entityId,
    referenceCode: reference || null,
  });
  if (submitterEmail) {
    await notifySubmitter({
      to: submitterEmail,
      subject: `4P: ${title}`,
      text: [body, "", trackingNote(reference), "", "4P Media & Research Center"].filter(Boolean).join("\n"),
    });
  }
}

/** Insert the metadata row for a private submission attachment and return its id. */
async function insertPrivateFile(client, savedFile) {
  if (!savedFile) return null;
  const fileResult = await client.query(
    `INSERT INTO files (module, driver, storage_key, public_url, mime_type, size_bytes)
     VALUES ('submissions', $1, $2, NULL, $3, $4)
     RETURNING id`,
    [savedFile.driver, savedFile.storageKey, savedFile.mimeType, savedFile.sizeBytes],
  );
  return fileResult.rows[0].id;
}

/** Remove bytes saved for a submission whose database write failed. */
async function discardSavedFile(savedFile, label) {
  if (!savedFile) return;
  try {
    await storage.deleteFile(savedFile.storageKey);
  } catch (cleanupError) {
    console.error(`[${label}] Uploaded file cleanup failed.`, cleanupError);
  }
}

function validationError(res, result) {
  return res.status(400).json({
    error: "Validation failed",
    details: result.error.issues.map(({ path, message }) => ({ field: path.join("."), message })),
  });
}

export async function create(req, res, next) {
  const schema = submissionSchemas[req.params.type];
  if (!schema) return res.status(404).json({ error: "Unknown submission type" });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  // "consent" is a form acknowledgement, not a column on any submission table
  // (inserting it made every public contact submission fail with a 500).
  const { consent, ...record } = parsed.data;
  if (req.params.type === "newsletter") return subscribeNewsletter(record, res, next);
  try {
    const item = req.params.type === "jobs" || req.params.type === "marketplace" || req.params.type === "directory"
      ? await contentRepo.createContent(req.params.type, record, { submissionConsent: consent === "true" })
      : await submissionsRepo.createSubmission(req.params.type, record);
    if (notificationTypes[req.params.type]) {
      await announceNewSubmission({
        type: req.params.type,
        title: `नयाँ ${typeLabels[req.params.type]}`,
        body: [
          parsed.data.business_name || parsed.data.name || parsed.data.email,
          parsed.data.subject || parsed.data.research_type || parsed.data.category || "",
        ].filter(Boolean).join(" — "),
        entityId: item.id,
        reference: item.reference_code,
        submitterEmail: parsed.data.email,
      });
    }
    res.status(201).json({
      item,
      message: req.params.type === "newsletter"
        ? "Subscription saved"
        : item.reference_code
          ? `प्राप्त भयो। तपाईंको reference: ${item.reference_code} — स्थिति हेर्न "आवेदन / सोधपुछ ट्र्याक" मा जानुहोस्।`
          : "Submission received for review",
    });
  } catch (error) {
    next(error);
  }
}

export const NEWSLETTER_PENDING_RESPONSE = Object.freeze({
  status: "pending_confirmation",
  message: "कृपया आफ्नो इमेल जाँच्नुहोस् र सदस्यता पुष्टि गर्न लिङ्क खोल्नुहोस्। / Please check your email and open the link to confirm your subscription.",
});

export function newsletterConfirmationUrl(token) {
  const url = new URL(`${env.publicApiBaseUrl.replace(/\/$/, "")}/submissions/newsletter/confirm`);
  url.searchParams.set("token", token);
  return url.toString();
}

/**
 * Double opt-in subscribe. The response is identical whether the address is
 * new, pending or already confirmed, so it never reveals list membership.
 */
async function subscribeNewsletter(record, res, next) {
  try {
    const result = await submissionsRepo.requestNewsletterSubscription(record);
    if (result.token) {
      const link = newsletterConfirmationUrl(result.token);
      if (isEmailConfigured()) {
        await notifySubmitter({
          to: record.email,
          subject: "4P Media: newsletter सदस्यता पुष्टि गर्नुहोस् / Confirm your subscription",
          text: [
            `Namaste ${record.name || ""},`.trim(),
            "",
            "4P Media newsletter सदस्यता पुष्टि गर्न तलको लिङ्क खोल्नुहोस् (४८ घण्टाभित्र):",
            "Open the link below within 48 hours to confirm your 4P Media newsletter subscription:",
            link,
            "",
            "तपाईंले यो अनुरोध गर्नुभएको होइन भने यो इमेल बेवास्ता गर्नुहोस्।",
            "If you did not request this, simply ignore this email.",
          ].join("\n"),
        });
      } else if (!env.isProduction) {
        console.log(`[4p-backend] SMTP not configured — newsletter confirmation link for ${record.email}: ${link}`);
      } else {
        console.warn("[4p-backend] SMTP not configured — newsletter confirmation email could not be sent.");
      }
    }
    res.status(202).json({ ...NEWSLETTER_PENDING_RESPONSE });
  } catch (error) {
    next(error);
  }
}

/** GET /submissions/newsletter/confirm?token=… — always redirects to the public site. */
export async function confirmNewsletter(req, res) {
  const target = new URL("/", env.frontendBaseUrl);
  try {
    const confirmed = await submissionsRepo.confirmNewsletterSubscription(req.query.token);
    target.searchParams.set("newsletter", confirmed ? "confirmed" : "invalid");
  } catch (error) {
    console.error("[4p-backend] Newsletter confirmation failed.", error);
    target.searchParams.set("newsletter", "invalid");
  }
  res.redirect(302, target.toString());
}

export async function createNewsTip(req, res, next) {
  const parsed = newsTipSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);

  let savedFile;
  try {
    if (req.file) savedFile = await storage.saveFile("submissions", req.file);
    const item = await withTransaction(async (client) => {
      const attachmentFileId = await insertPrivateFile(client, savedFile);
      const result = await client.query(
        `INSERT INTO contact_messages
           (name, email, phone, subject, message, attachment_file_id, reference_code)
         VALUES ($1, $2, $3, 'News tip', $4, $5, $6)
         RETURNING id, status, created_at, reference_code`,
        [
          parsed.data.name,
          parsed.data.email,
          parsed.data.phone,
          parsed.data.description,
          attachmentFileId,
          submissionsRepo.generateReferenceCode("contact"),
        ],
      );
      return result.rows[0];
    });
    await announceNewSubmission({
      type: "contact",
      title: "नयाँ समाचार/सुझाव",
      body: `${parsed.data.name} — ${parsed.data.description.slice(0, 120)}`,
      entityId: item.id,
      reference: item.reference_code,
      submitterEmail: parsed.data.email,
    });
    res.status(201).json({
      item,
      message: `समाचार/सुझाव समीक्षा लागि सुरक्षित गरियो। ${trackingNote(item.reference_code)}`,
    });
  } catch (error) {
    await discardSavedFile(savedFile, "news-tip");
    next(error);
  }
}

function hasValidEnquiryAttachment(file) {
  // Same MIME allow-list + magic-byte check the storage layer applies on save.
  try {
    storage.assertAllowed("submissions", file);
    return true;
  } catch {
    return false;
  }
}

export async function createServiceEnquiry(req, res, next) {
  const parsed = serviceEnquirySchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  if (req.file && !hasValidEnquiryAttachment(req.file)) {
    return res.status(415).json({ error: "Attachment content does not match a supported image or PDF file" });
  }

  let savedFile;
  try {
    if (req.file) savedFile = await storage.saveFile("submissions", req.file);
    const item = await withTransaction(async (client) => {
      const attachmentFileId = await insertPrivateFile(client, savedFile);
      const result = await client.query(
        `INSERT INTO contact_messages
           (name, organization, email, phone, subject, message, service_key,
            budget_range, timeline, attachment_file_id, reference_code)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, status, created_at, reference_code`,
        [
          parsed.data.name,
          parsed.data.organization || null,
          parsed.data.email,
          parsed.data.phone,
          serviceLabels[parsed.data.service_key],
          parsed.data.message,
          parsed.data.service_key,
          parsed.data.budget_range || null,
          parsed.data.timeline || null,
          attachmentFileId,
          submissionsRepo.generateReferenceCode("contact"),
        ],
      );
      return result.rows[0];
    });
    await announceNewSubmission({
      type: "contact",
      title: `नयाँ सेवा enquiry: ${serviceLabels[parsed.data.service_key]}`,
      body: `${parsed.data.name} — ${parsed.data.message.slice(0, 120)}`,
      entityId: item.id,
      reference: item.reference_code,
      submitterEmail: parsed.data.email,
    });
    res.status(201).json({
      item,
      message: `तपाईंको सेवा सम्बन्धी enquiry 4P मा पठाइयो। हाम्रो टोलीले follow-up गर्नेछ। ${trackingNote(item.reference_code)}`,
    });
  } catch (error) {
    await discardSavedFile(savedFile, "service-enquiry");
    next(error);
  }
}

export async function createJobApplication(req, res, next) {
  const parsed = jobApplicationSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);

  let savedFile;
  try {
    const { rows } = await query(
      "SELECT id, title, company_name, status, closes_at FROM job_posts WHERE id = $1",
      [parsed.data.job_id],
    );
    const job = rows[0];
    if (!job || job.status !== "published") {
      return res.status(404).json({ error: "यो रोजगारी अहिले उपलब्ध छैन।" });
    }
    const closesAt = job.closes_at instanceof Date
      ? job.closes_at.toISOString().slice(0, 10)
      : String(job.closes_at || "").slice(0, 10);
    if (closesAt && closesAt < businessToday()) {
      return res.status(410).json({ error: "यो पदको आवेदन म्याद सकिएको छ।" });
    }
    if (req.file) savedFile = await storage.saveFile("submissions", req.file);
    const item = await withTransaction(async (client) => {
      const cvFileId = await insertPrivateFile(client, savedFile);
      const result = await client.query(
        `INSERT INTO job_applications
           (reference_code, job_id, job_title, company_name, name, email, phone,
            cover_letter, experience_level, education, cv_file_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, reference_code, job_title, company_name, status, created_at`,
        [
          submissionsRepo.generateReferenceCode("job_application"),
          job.id,
          job.title,
          job.company_name,
          parsed.data.name,
          parsed.data.email,
          parsed.data.phone,
          parsed.data.cover_letter || null,
          parsed.data.experience_level || null,
          parsed.data.education || null,
          cvFileId,
        ],
      );
      return result.rows[0];
    });
    await announceNewSubmission({
      type: "job_application",
      title: `नयाँ रोजगारी आवेदन: ${job.title}`,
      body: `${parsed.data.name} — ${job.company_name}${parsed.data.experience_level ? ` · ${parsed.data.experience_level}` : ""}`,
      entityId: item.id,
      reference: item.reference_code,
      submitterEmail: parsed.data.email,
    });
    res.status(201).json({
      item,
      message: `आवेदन पठाइयो। ${trackingNote(item.reference_code)}`,
    });
  } catch (error) {
    await discardSavedFile(savedFile, "job-application");
    next(error);
  }
}

export async function createBuyRequest(req, res, next) {
  const parsed = buyRequestSchema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const { rows } = await query(
      "SELECT id, title, status FROM marketplace_listings WHERE id = $1",
      [parsed.data.listing_id],
    );
    const listing = rows[0];
    if (!listing || listing.status !== "published") {
      return res.status(404).json({ error: "यो लिस्टिङ अहिले उपलब्ध छैन।" });
    }
    const item = await submissionsRepo.createSubmission("buy_request", {
      listing_id: listing.id,
      listing_title: listing.title,
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone,
      quantity: parsed.data.quantity ?? null,
      message: parsed.data.message || null,
    });
    await announceNewSubmission({
      type: "buy_request",
      title: `नयाँ किनुको अनुरोध: ${listing.title}`,
      body: `${parsed.data.name}${parsed.data.quantity ? ` · मात्रा ${parsed.data.quantity}` : ""}${parsed.data.message ? ` · ${parsed.data.message.slice(0, 120)}` : ""}`,
      entityId: item.id,
      reference: item.reference_code,
      submitterEmail: parsed.data.email,
    });
    res.status(201).json({
      item,
      message: `किनुको अनुरोध पठाइयो। ${trackingNote(item.reference_code)}`,
    });
  } catch (error) {
    next(error);
  }
}

const assignableTypes = ["contact", "job_application", "buy_request", "business_enquiry"];

export async function listContactAssignees(req, res, next) {
  if (!assignableTypes.includes(req.params.type)) {
    return res.status(404).json({ error: "Unknown submission type" });
  }
  try {
    const items = (await usersRepo.listStaff())
      .filter((user) => user.is_active)
      .map(({ id, full_name, email }) => ({ id, full_name, email }));
    res.json({ items });
  } catch (error) {
    next(error);
  }
}

export async function list(req, res, next) {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) return validationError(res, parsed);
  if (req.params.type === "newsletter" && parsed.data.status
    && !["active", "pending", "unsubscribed"].includes(parsed.data.status)) {
    return res.status(400).json({ error: "Newsletter status must be active, pending or unsubscribed" });
  }
  try {
    res.json(await submissionsRepo.listSubmissions(req.params.type, parsed.data));
  } catch (error) {
    next(error);
  }
}

export async function update(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid submission ID" });
  const schema = statusSchemas[req.params.type];
  if (!schema) return res.status(404).json({ error: "Unknown submission type" });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return validationError(res, parsed);
  try {
    const item = await submissionsRepo.updateSubmission(req.params.type, id.data, parsed.data);
    if (!item) return res.status(404).json({ error: "Submission not found" });
    if (parsed.data.status && item.email && notificationTypes[req.params.type]) {
      await notifySubmitter({
        to: item.email,
        subject: `4P: तपाईंको ${typeLabels[req.params.type]} को स्थिति अपडेट (${item.reference_code})`,
        text: [
          `Namaste ${item.name || ""},`.trim(),
          "",
          `तपाईंको ${typeLabels[req.params.type]} (${item.reference_code}) को स्थिति अब "${statusLabels[parsed.data.status] || parsed.data.status}" छ।`,
          trackingNote(item.reference_code),
          "",
          "4P Media & Research Center",
        ].filter(Boolean).join("\n"),
      });
    }
    if (parsed.data.status) {
      // Both are independent best-effort writes; run them concurrently.
      const reference = item.reference_code || item.title || item.id;
      await Promise.all([
        notifyStaff({
          type: "status_change",
          title: `${typeLabels[req.params.type] || req.params.type} ${statusLabels[parsed.data.status] || parsed.data.status}: ${reference}`,
          body: `${item.name || ""}${item.email ? ` · ${item.email}` : ""}`,
          entityType: "submission",
          entityId: item.id,
          referenceCode: item.reference_code || null,
        }),
        recordActivity(req, {
          action: "submission.status_change",
          entityType: "submission",
          entityId: item.id,
          summary: `${typeLabels[req.params.type] || req.params.type} ${reference} → ${parsed.data.status}`,
          details: parsed.data,
        }),
      ]);
    }
    res.json({ item });
  } catch (error) {
    next(error);
  }
}

export async function remove(req, res, next) {
  const id = idSchema.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: "Invalid submission ID" });
  try {
    const item = await submissionsRepo.deleteSubmission(req.params.type, id.data);
    if (!item) return res.status(404).json({ error: "Submission not found" });
    for (const file of item.files || []) {
      try {
        await storage.deleteFile(file.storage_key);
      } catch (cleanupError) {
        console.error("[submissions] Attachment cleanup failed.", cleanupError);
      }
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}
