import test from "node:test";
import assert from "node:assert/strict";
import { buildCallCenterLeadsQueries } from "../src/db/callCenter.repo.js";
import {
  callCenterCallSchema,
  callCenterListSchema,
  callCenterManualLeadSchema,
} from "../src/validators/callCenter.validators.js";

test("call logs require a follow-up date when a callback is requested", () => {
  const missingDate = callCenterCallSchema.safeParse({
    direction: "outgoing",
    outcome: "callback_requested",
    notes: "Asked us to call tomorrow",
  });
  assert.equal(missingDate.success, false);

  const valid = callCenterCallSchema.safeParse({
    direction: "outgoing",
    outcome: "callback_requested",
    follow_up_at: "2026-12-06",
    notes: "Asked us to call tomorrow",
  });
  assert.equal(valid.success, true);
});

test("call logs reject unknown fields and oversized notes", () => {
  const base = { direction: "incoming", outcome: "answered", follow_up_at: null };
  assert.equal(callCenterCallSchema.safeParse({ ...base, unexpected: true }).success, false);
  assert.equal(callCenterCallSchema.safeParse({ ...base, notes: "x".repeat(5001) }).success, false);
  assert.equal(callCenterCallSchema.safeParse({ ...base, notes: "Confirmed details" }).success, true);
});

test("call center filters validate lead types and normalize pagination", () => {
  assert.deepEqual(callCenterListSchema.parse({
    type: "business_enquiry",
    category: "research",
    source: "referral",
    follow_up: "scheduled",
    page: "2",
    limit: "25",
  }), {
    type: "business_enquiry",
    category: "research",
    source: "referral",
    follow_up: "scheduled",
    page: 2,
    limit: 25,
  });
  assert.equal(callCenterListSchema.safeParse({ type: "newsletter" }).success, false);
  assert.equal(callCenterListSchema.safeParse({ follow_up: "future" }).success, false);
  assert.equal(callCenterListSchema.safeParse({ source: "unknown" }).success, false);
});

test("manual call-center leads require either phone or email", () => {
  const lead = callCenterManualLeadSchema.parse({
    name: "Asha Rai",
    phone: "+977 9800000000",
    email: "",
    company: "Example Co",
    notes: "Asked about advertising",
    follow_up_at: "",
    assigned_staff_id: "",
  });
  assert.equal(lead.email, undefined);
  assert.equal(lead.company, "Example Co");
  assert.equal(lead.follow_up_at, null);
  assert.equal(lead.assigned_staff_id, null);
  assert.equal(lead.initial_call, null);
  assert.equal(lead.category, "general");
  assert.equal(lead.source, "phone");
  assert.equal(lead.status, "pending");
  assert.equal(callCenterManualLeadSchema.safeParse({ name: "Asha Rai" }).success, false);
  assert.equal(callCenterManualLeadSchema.safeParse({
    name: "Asha Rai",
    phone: "",
    email: "asha@example.com",
  }).success, true);
  assert.equal(callCenterManualLeadSchema.safeParse({
    name: "Asha Rai",
    phone: "9800000000",
    email: "not-an-email",
  }).success, false);
  assert.equal(callCenterManualLeadSchema.safeParse({
    name: "Asha Rai",
    phone: "9800000000",
    initial_call: { direction: "outgoing", outcome: "callback_requested" },
  }).success, false);
  assert.equal(callCenterManualLeadSchema.safeParse({
    name: "Asha Rai",
    phone: "9800000000",
    email: "",
    category: "unknown",
  }).success, false);
  assert.equal(callCenterManualLeadSchema.safeParse({
    name: "Asha Rai",
    phone: "9800000000",
    follow_up_at: "2026-12-06",
    initial_call: { direction: "outgoing", outcome: "callback_requested" },
  }).success, true);
});

test("call lead queries bind search input and restrict results to call-capable submissions", () => {
  const hostileSearch = "' OR 1=1 --";
  const statements = buildCallCenterLeadsQueries({
    type: null,
    status: null,
    q: hostileSearch,
    category: null,
    source: null,
    assignee: null,
    followUp: null,
    page: 2,
    limit: 25,
  });
  assert.match(statements.leads.text, /FROM contact_messages/);
  assert.match(statements.leads.text, /FROM research_requests/);
  assert.match(statements.leads.text, /FROM directory_enquiries/);
  assert.match(statements.leads.text, /FROM job_applications/);
  assert.match(statements.leads.text, /FROM buy_requests/);
  assert.equal(statements.leads.text.includes(hostileSearch), false);
  assert.deepEqual(statements.leads.values, [
    null, null, `%${hostileSearch}%`, null, null, null, null, 25, 25,
  ]);
});

test("call-center lead queries bind category, source, follow-up and assignee filters", () => {
  const assignee = "d811a9ca-0ff6-4f5c-bf10-a6ac1cd8920d";
  const statements = buildCallCenterLeadsQueries({
    type: null,
    status: null,
    q: null,
    category: "research",
    source: "referral",
    assignee,
    followUp: "scheduled",
    page: 1,
    limit: 25,
  });
  assert.match(statements.leads.text, /assigned_staff_id = \$7/);
  assert.deepEqual(statements.leads.values, [
    null, null, null, "scheduled", "research", "referral", assignee, 25, 0,
  ]);
});
