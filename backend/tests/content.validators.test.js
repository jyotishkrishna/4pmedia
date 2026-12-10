import test from "node:test";
import assert from "node:assert/strict";
import { buildBulkNewsStatusQuery, buildDeleteNewsQuery } from "../src/db/content.repo.js";
import {
  bulkDeleteNewsSchema,
  bulkNewsStatusSchema,
  validateContentPayload,
} from "../src/validators/content.validators.js";
import {
  newsTipSchema,
  serviceEnquirySchema,
  submissionSchemas,
} from "../src/validators/submission.validators.js";
import { eventSchema, visitorProfileSchema } from "../src/validators/analytics.validators.js";

test("behavior analytics accepts page views, clicks and scroll-depth events", () => {
  const event = {
    visitor_id: "8f3a0c25-3e78-4ac2-a379-8de5b16a5df0",
    event_type: "scroll_50",
    target_type: "website",
    page_path: "/news",
  };
  assert.equal(eventSchema.safeParse(event).success, true);
  assert.equal(eventSchema.safeParse({ ...event, event_type: "click" }).success, true);
  assert.equal(eventSchema.safeParse({ ...event, event_type: "page_view" }).success, true);
});

test("visitor profiles require explicit profile consent and tracking consent to link activity", () => {
  const profile = {
    visitor_id: "8f3a0c25-3e78-4ac2-a379-8de5b16a5df0",
    name: "Test User",
    email: "test@example.com",
    phone: "+977 9800000000",
    interest: "news",
    consent: "true",
    behavior_tracking_consent: "true",
  };
  assert.equal(visitorProfileSchema.safeParse(profile).success, true);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, phone: "" }).success, true);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, email: "" }).success, true);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, email: "", phone: "" }).success, false);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, behavior_tracking_consent: "false", visitor_id: undefined }).success, true);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, behavior_tracking_consent: "true", visitor_id: undefined }).success, false);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, consent: undefined }).success, false);
  assert.equal(visitorProfileSchema.safeParse({ ...profile, interest: "unknown" }).success, false);
});

test("public job submissions require a contact and cannot set publication status", () => {
  const valid = submissionSchemas.jobs.safeParse({
    title: "Reporter",
    company_name: "4P Media",
    contact_name: "Editor",
    contact_email: "editor@example.com",
    contact_phone: "+977 9800000000",
    category: "Media",
    salary_negotiable: "true",
    consent: "true",
  });
  assert.equal(valid.success, true);
  assert.equal(submissionSchemas.jobs.safeParse({
    title: "Reporter",
    company_name: "4P Media",
    contact_name: "Editor",
    contact_email: "",
    contact_phone: "+977 9800000000",
    category: "Media",
    salary_negotiable: "true",
    consent: "true",
  }).success, true);
  assert.equal(submissionSchemas.jobs.safeParse({
    title: "Reporter",
    company_name: "4P Media",
    contact_name: "Editor",
    contact_email: "editor@example.com",
    contact_phone: "",
    category: "Media",
    salary_negotiable: "true",
    consent: "true",
  }).success, true);
  assert.equal(submissionSchemas.jobs.safeParse({
    title: "Reporter",
    company_name: "4P Media",
    contact_name: "Editor",
    contact_email: "",
    contact_phone: "",
    category: "Media",
    salary_negotiable: "true",
    consent: "true",
  }).success, false);

  const forged = submissionSchemas.jobs.safeParse({
    title: "Reporter",
    company_name: "4P Media",
    contact_name: "Editor",
    contact_email: "editor@example.com",
    contact_phone: "+977 9800000000",
    category: "Media",
    salary_negotiable: "true",
    consent: "true",
    status: "published",
  });
  assert.equal(forged.success, false);
});

test("public contact submissions must include the consent field", () => {
  const payload = {
    name: "Test User",
    phone: "+977 9800000000",
    email: "test@example.com",
    subject: "General Inquiry",
    message: "Please contact me.",
  };
  assert.equal(submissionSchemas.contact.safeParse(payload).success, false);
  assert.equal(submissionSchemas.contact.safeParse({ ...payload, consent: "true" }).success, true);
  assert.equal(submissionSchemas.contact.safeParse({
    ...payload,
    phone: "",
    consent: "true",
  }).success, true);
  assert.equal(submissionSchemas.contact.safeParse({
    ...payload,
    email: "",
    consent: "true",
  }).success, true);
  assert.equal(submissionSchemas.contact.safeParse({
    ...payload,
    email: "",
    phone: "",
    consent: "true",
  }).success, false);
});

test("research and service enquiries accept either contact method, but not neither", () => {
  const research = {
    name: "Test User",
    organization: "",
    email: "",
    phone: "+977 9800000000",
    research_type: "Market Research",
  };
  assert.equal(submissionSchemas.research.safeParse(research).success, true);
  assert.equal(submissionSchemas.research.safeParse({
    ...research,
    email: "test@example.com",
    phone: "",
  }).success, true);
  assert.equal(submissionSchemas.research.safeParse({
    ...research,
    phone: "",
  }).success, false);

  const enquiry = {
    name: "Test User",
    email: "test@example.com",
    phone: "",
    service_key: "other",
    message: "I would like to know more.",
    consent: "true",
  };
  assert.equal(serviceEnquirySchema.safeParse(enquiry).success, true);
  assert.equal(serviceEnquirySchema.safeParse({
    ...enquiry,
    email: "",
    phone: "+977 9800000000",
  }).success, true);
  assert.equal(serviceEnquirySchema.safeParse({
    ...enquiry,
    email: "",
  }).success, false);
});

test("free directory submissions require business contact details and consent, never a public status", () => {
  const listing = {
    business_name: "Example Business",
    category: "Food",
    phone: "+977 9800000000",
    consent: "true",
  };
  assert.equal(submissionSchemas.directory.safeParse(listing).success, true);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, status: "published" }).success, false);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, consent: undefined }).success, false);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, website: "not a url" }).success, false);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, email: "owner@example.com" }).success, true);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, phone: "", email: "owner@example.com" }).success, true);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, phone: "", email: "" }).success, false);
  assert.equal(submissionSchemas.directory.safeParse({ ...listing, email: "not-an-email" }).success, false);
});

test("news tips require one contact method and a description before upload processing", () => {
  const tip = {
    name: "News reader",
    email: "reader@example.com",
    phone: "+977 9800000000",
    description: "A news tip with enough detail.",
  };
  assert.equal(newsTipSchema.safeParse(tip).success, true);
  assert.equal(newsTipSchema.safeParse({ ...tip, phone: "" }).success, true);
  assert.equal(newsTipSchema.safeParse({ ...tip, email: "" }).success, true);
  assert.equal(newsTipSchema.safeParse({ ...tip, email: "", phone: "" }).success, false);
  assert.equal(newsTipSchema.safeParse({ ...tip, attachment: "not-a-file-field" }).success, false);
  assert.equal(newsTipSchema.safeParse({ ...tip, email: "invalid" }).success, false);
});

test("marketplace submissions persist price-negotiation preference", () => {
  const result = submissionSchemas.marketplace.safeParse({
    title: "Bicycle",
    category: "Vehicles",
    seller_name: "Seller",
    seller_phone: "+977 9800000000",
    price_negotiable: "true",
    consent: "true",
  });
  assert.equal(result.success, true);
  assert.equal(result.data.price_negotiable, true);
  assert.equal(submissionSchemas.marketplace.safeParse({
    title: "Bicycle",
    category: "Vehicles",
    seller_name: "Seller",
    seller_phone: "",
    seller_email: "seller@example.com",
    price_negotiable: "true",
    consent: "true",
  }).success, true);
  assert.equal(submissionSchemas.marketplace.safeParse({
    title: "Bicycle",
    category: "Vehicles",
    seller_name: "Seller",
    seller_phone: "",
    seller_email: "",
    price_negotiable: "true",
    consent: "true",
  }).success, false);
});

test("content update schemas reject database columns and invalid salary bounds", () => {
  const schema = validateContentPayload("jobs", {
    salary_min: 60000,
    salary_max: 20000,
  }, true);
  assert.equal(schema.success, false);

  const forged = validateContentPayload("news", {
    content_type: "business",
    title: "A valid title",
  }, true);
  assert.equal(forged.success, false);
});

test("partial job updates preserve omitted long-description fields", () => {
  const statusOnly = validateContentPayload("jobs", { status: "published" }, true);
  assert.deepEqual(statusOnly.data, { status: "published" });

  const clearDescription = validateContentPayload("jobs", { description: "" }, true);
  assert.deepEqual(clearDescription.data, { description: "" });
});

test("manual directory content accepts an optional contact email", () => {
  const listing = {
    business_name: "Example Business",
    category: "Food",
    email: "owner@example.com",
    status: "pending",
  };
  assert.equal(validateContentPayload("directory", listing).success, true);
  assert.equal(validateContentPayload("directory", { ...listing, email: "invalid" }).success, false);
});

test("bulk news deletion requires a unique bounded list of UUIDs", () => {
  const first = "d811a9ca-0ff6-4f5c-bf10-a6ac1cd8920d";
  const second = "a41b1eb2-9780-4dc9-b86c-fbdc1ca4f620";
  assert.deepEqual(bulkDeleteNewsSchema.parse({ ids: [first, second] }), { ids: [first, second] });
  assert.equal(bulkDeleteNewsSchema.safeParse({ ids: [] }).success, false);
  assert.equal(bulkDeleteNewsSchema.safeParse({ ids: [first, first] }).success, false);
  assert.equal(bulkDeleteNewsSchema.safeParse({ ids: ["not-a-uuid"] }).success, false);
  assert.equal(bulkDeleteNewsSchema.safeParse({ ids: Array(101).fill(first) }).success, false);
});

test("bulk news deletion is parameterized and cannot remove business articles", () => {
  const ids = ["d811a9ca-0ff6-4f5c-bf10-a6ac1cd8920d"];
  const statement = buildDeleteNewsQuery(ids);
  assert.match(statement.text, /content_type = 'news'/);
  assert.match(statement.text, /id = ANY\(\$1::uuid\[\]\)/);
  assert.deepEqual(statement.values, [ids]);
});

test("bulk news status changes accept only publish or unpublish and target news rows", () => {
  const ids = ["d811a9ca-0ff6-4f5c-bf10-a6ac1cd8920d"];
  assert.equal(bulkNewsStatusSchema.safeParse({ ids, status: "published" }).success, true);
  assert.equal(bulkNewsStatusSchema.safeParse({ ids, status: "draft" }).success, true);
  assert.equal(bulkNewsStatusSchema.safeParse({ ids, status: "scheduled" }).success, false);
  const statement = buildBulkNewsStatusQuery(ids, "published");
  assert.match(statement.text, /content_type = 'news'/);
  assert.match(statement.text, /id = ANY\(\$1::uuid\[\]\)/);
  assert.deepEqual(statement.values, [ids, "published"]);
});

test("optional blank form fields do not turn into zero dates or amounts", () => {
  const job = submissionSchemas.jobs.safeParse({
    title: "Reporter",
    company_name: "4P Media",
    contact_name: "Editor",
    contact_email: "editor@example.com",
    contact_phone: "+977 9800000000",
    category: "Media",
    salary_negotiable: "true",
    consent: "true",
    salary_min: "",
    salary_max: "",
    closes_at: "",
    application_url: "",
  });
  assert.equal(job.success, true);
  assert.equal(job.data.salary_min, undefined);
  assert.equal(job.data.closes_at, undefined);
});

test("news editorial metadata accepts the dashboard workflow fields", () => {
  const result = validateContentPayload("news", {
    title: "A verified news headline",
    category: "Society",
    summary: "",
    body: "News body",
    source: "4P Desk",
    image_url: "https://example.com/photo.jpg",
    video_url: "https://example.com/video",
    seo_title: "SEO headline",
    seo_description: "SEO summary",
    is_featured: true,
    is_breaking: false,
    editorial_track: "trending",
    scheduled_at: "2026-10-05T08:00:00.000Z",
    ai_generated: true,
    ai_review_status: "approved",
    status: "scheduled",
  });
  assert.equal(result.success, true);
  assert.equal(result.data.status, "scheduled");
});

test("news can be published without an image", () => {
  const result = validateContentPayload("news", {
    title: "A verified news headline",
    category: "Society",
    body: "News body",
    status: "published",
  });

  assert.equal(result.success, true);
  assert.equal(result.data.image_url, undefined);
});

test("news metadata rejects unsupported workflow values", () => {
  const result = validateContentPayload("news", {
    editorial_track: "viral",
    ai_review_status: "accepted",
  }, true);
  assert.equal(result.success, false);
});

test("scheduled news must include a publication time", () => {
  const result = validateContentPayload("news", { status: "scheduled" }, true);
  assert.equal(result.success, false);
  assert.equal(result.error.issues[0].path[0], "scheduled_at");
});

test("job moderation accepts featured vacancies", () => {
  const result = validateContentPayload("jobs", {
    is_featured: true,
    status: "published",
  }, true);
  assert.equal(result.success, true);
});
