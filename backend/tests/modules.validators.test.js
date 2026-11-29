import test from "node:test";
import assert from "node:assert/strict";
import {
  candidateProfileSchema,
  companySchema,
  jobCreateSchema,
  listingCreateSchema,
  inquirySchema,
  reportSchema,
} from "../src/validators/modules.validators.js";

test("candidate profile accepts a valid professional profile", () => {
  const result = candidateProfileSchema.safeParse({
    headline: "Frontend Developer",
    objective: "Build accessible public services",
    expected_salary: "80000",
    availability: "Immediate",
    preferred_categories: ["IT"],
    preferred_locations: ["Kathmandu"],
    languages: ["Nepali", "English"],
    certifications: [],
  });
  assert.equal(result.success, true);
  assert.equal(result.data.expected_salary, 80000);
});

test("company profile requires a valid name", () => {
  assert.equal(companySchema.safeParse({ name: "A" }).success, false);
  assert.equal(companySchema.safeParse({
    name: "4P Example",
    website: "https://example.com",
  }).success, true);
});

test("job posting rejects an invalid salary range", () => {
  const result = jobCreateSchema.safeParse({
    title: "Senior Reporter",
    company_name: "4P Media",
    category: "Media",
    salary_min: 90000,
    salary_max: 50000,
    description: "Lead editorial reporting and production work.",
  });
  assert.equal(result.success, false);
  assert.match(result.error.issues[0].message, /salary/);
});

test("listing accepts supported conditions and rejects unknown fields", () => {
  assert.equal(listingCreateSchema.safeParse({
    title: "Used Laptop",
    category: "Computers and IT",
    description: "A well-maintained laptop for daily work.",
    condition: "Used",
    seller_name: "Test Seller",
  }).success, true);
  assert.equal(listingCreateSchema.safeParse({
    title: "Used Laptop",
    category: "Other",
    description: "A well-maintained laptop.",
    condition: "Damaged",
    seller_name: "Test Seller",
  }).success, false);
  assert.equal(listingCreateSchema.safeParse({
    title: "Used Laptop",
    category: "Other",
    description: "A well-maintained laptop.",
    condition: "Used",
    seller_name: "Test Seller",
    unknown: true,
  }).success, false);
});

test("listing inquiry requires consent and a contact method", () => {
  assert.equal(inquirySchema.safeParse({
    name: "Buyer",
    phone: "9800000000",
    message: "Is this item still available?",
    consent: "true",
  }).success, true);
  assert.equal(inquirySchema.safeParse({
    name: "Buyer",
    message: "Is this item still available?",
    consent: "true",
  }).success, false);
});

test("listing reports accept only supported reasons", () => {
  assert.equal(reportSchema.safeParse({
    reason: "Scam or fraud",
    details: "Seller requested an unsafe advance payment.",
  }).success, true);
  assert.equal(reportSchema.safeParse({
    reason: "Something else",
  }).success, false);
});
