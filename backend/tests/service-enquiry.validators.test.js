import test from "node:test";
import assert from "node:assert/strict";
import { buildSubmissionListQuery } from "../src/db/submissions.repo.js";
import { serviceEnquirySchema } from "../src/validators/submission.validators.js";

function enquiry(overrides = {}) {
  return {
    name: "A Sample Client",
    organization: "Sample Company",
    email: "client@example.com",
    phone: "9841000000",
    service_key: "digital_marketing",
    message: "We need a campaign for our new product.",
    budget_range: "रु. ५०,०००–१,५०,०००",
    timeline: "२–४ हप्ताभित्र",
    consent: "true",
    ...overrides,
  };
}

test("service enquiry accepts each supported 4P service", () => {
  const services = [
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
  ];
  for (const service_key of services) {
    assert.equal(serviceEnquirySchema.safeParse(enquiry({ service_key })).success, true);
  }
});

test("service enquiry requires contact, project details, valid service and consent", () => {
  assert.equal(serviceEnquirySchema.safeParse(enquiry({ email: "not-an-email" })).success, false);
  assert.equal(serviceEnquirySchema.safeParse(enquiry({ service_key: "unknown" })).success, false);
  assert.equal(serviceEnquirySchema.safeParse(enquiry({ message: "  " })).success, false);
  assert.equal(serviceEnquirySchema.safeParse(enquiry({ consent: "false" })).success, false);
  assert.equal(serviceEnquirySchema.safeParse(enquiry({ unexpected: "value" })).success, false);
});

test("Admin contact inbox query includes assignee names with parameterized filters", () => {
  const query = buildSubmissionListQuery("contact", { status: "pending", page: 2, limit: 25 });
  assert.match(query.items.text, /LEFT JOIN users ON users\.id = contact_messages\.assigned_staff_id/);
  assert.match(query.items.text, /users\.full_name AS assigned_staff_name/);
  assert.match(query.items.text, /contact_messages\.status = \$1/);
  assert.deepEqual(query.items.values, ["pending", 25, 25]);
});
