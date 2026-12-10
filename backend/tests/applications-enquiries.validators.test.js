import test from "node:test";
import assert from "node:assert/strict";
import { buildSubmissionListQuery, generateReferenceCode, submissionType } from "../src/db/submissions.repo.js";
import {
  buyRequestSchema,
  jobApplicationSchema,
  submissionTypes,
} from "../src/validators/submission.validators.js";
import { trackSchema } from "../src/validators/track.validators.js";

const jobId = "6f1d0a3e-9d0a-4f6b-8f2a-1c4b9d7e5a11";
const listingId = "2b7c4d9e-1a53-4c88-9f10-7d2e6a4c3b55";

function application(overrides = {}) {
  return {
    job_id: jobId,
    name: "Ram Sharma",
    email: "ram@example.com",
    phone: "9841000000",
    cover_letter: "I am interested in this role.",
    experience_level: "१-३ वर्ष",
    education: "Bachelor",
    consent: "true",
    ...overrides,
  };
}

function buyRequest(overrides = {}) {
  return {
    listing_id: listingId,
    name: "Sita Devi",
    email: "sita@example.com",
    phone: "9841000001",
    quantity: "2",
    message: "Is this still available?",
    consent: "true",
    ...overrides,
  };
}

test("job applications require consent and valid contact details", () => {
  assert.equal(jobApplicationSchema.safeParse(application()).success, true);
  assert.equal(jobApplicationSchema.safeParse(application({ phone: "" })).success, true);
  assert.equal(jobApplicationSchema.safeParse(application({ email: "" })).success, true);
  assert.equal(jobApplicationSchema.safeParse(application({ email: "", phone: "" })).success, false);
  assert.equal(jobApplicationSchema.safeParse(application({ consent: "false" })).success, false);
  assert.equal(jobApplicationSchema.safeParse(application({ email: "not-an-email" })).success, false);
  assert.equal(jobApplicationSchema.safeParse(application({ job_id: "not-a-uuid" })).success, false);
  assert.equal(jobApplicationSchema.safeParse(application({ cover_letter: "" })).success, true);
  assert.equal(jobApplicationSchema.safeParse(application({ unexpected: "value" })).success, false);
});

test("buy requests require consent, a listing and a positive quantity", () => {
  assert.equal(buyRequestSchema.safeParse(buyRequest()).success, true);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ phone: "" })).success, true);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ email: "" })).success, true);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ email: "", phone: "" })).success, false);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ quantity: "0" })).success, false);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ quantity: "" })).success, true);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ consent: "false" })).success, false);
  assert.equal(buyRequestSchema.safeParse(buyRequest({ listing_id: "123" })).success, false);
});

test("new enquiry types are staff-gated by the existing moderation permissions", () => {
  assert.equal(submissionTypes.job_application.permission, "jobs.moderate");
  assert.equal(submissionTypes.buy_request.permission, "buysell.moderate");
  assert.equal(submissionTypes.business_enquiry.permission, "leads.manage");
  assert.equal(submissionType("job_application").permission, "jobs.moderate");
  assert.throws(() => submissionType("nope"), /Unknown submission type/);
});

test("reference codes are unique-looking and prefixed per submission type", () => {
  for (const type of ["job_application", "buy_request", "business_enquiry", "contact", "research"]) {
    assert.match(generateReferenceCode(type), /^(JOB|BUY|DIR|CON|RES)-[0-9A-F]{8}$/);
  }
  assert.throws(() => generateReferenceCode("newsletter"), /Unknown submission type/);
});

test("staff inbox joins assignees and listing titles for every enquiry type", () => {
  const applicationQuery = buildSubmissionListQuery("job_application", { status: "pending", page: 1, limit: 25 });
  assert.match(applicationQuery.items.text, /FROM job_applications LEFT JOIN users/);
  assert.match(applicationQuery.items.text, /users\.full_name AS assigned_staff_name/);
  assert.match(applicationQuery.items.text, /job_applications\.status = \$1/);
  assert.deepEqual(applicationQuery.items.values, ["pending", 25, 0]);

  const enquiryQuery = buildSubmissionListQuery("business_enquiry", { status: "resolved", page: 2, limit: 10 });
  assert.match(enquiryQuery.items.text, /LEFT JOIN directory_listings ON directory_listings\.id = directory_enquiries\.listing_id/);
  assert.match(enquiryQuery.items.text, /directory_listings\.business_name AS listing_name/);
  assert.deepEqual(enquiryQuery.items.values, ["resolved", 10, 10]);

  const researchQuery = buildSubmissionListQuery("research", { page: 1, limit: 25 });
  assert.doesNotMatch(researchQuery.items.text, /JOIN users/);
  assert.equal(researchQuery.count.text, "SELECT COUNT(*)::int AS total FROM research_requests ");
});

test("public tracking requires a reference code and an email address", () => {
  assert.equal(trackSchema.safeParse({ reference: "JOB-1A2B3C4D", email: "ram@example.com" }).success, true);
  assert.equal(trackSchema.safeParse({ reference: "JOB", email: "ram@example.com" }).success, false);
  assert.equal(trackSchema.safeParse({ reference: "JOB-1A2B3C4D", email: "nope" }).success, false);
  assert.equal(trackSchema.safeParse({ reference: "JOB-1A2B3C4D" }).success, false);
});
