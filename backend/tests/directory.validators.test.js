import test from "node:test";
import assert from "node:assert/strict";
import {
  directoryEnquirySchema,
  premiumDirectorySchema,
  premiumUpgradeSchema,
  productsServicesSchema,
} from "../src/validators/directory.validators.js";

const description = Array.from({ length: 220 }, (_, index) => `व्यवसायविवरण${index + 1}`).join(" ");
const premiumListing = {
  business_name: "Example Business",
  tagline: "Quality services",
  category: "Services",
  registration_number: "PAN-123",
  established_year: "2012",
  phone: "+977-9800000000",
  secondary_phone: "",
  email: "owner@example.com",
  website: "https://example.com",
  physical_address: "Kathmandu, Nepal",
  city: "Kathmandu",
  province: "Bagmati",
  description,
  highlights: "Free delivery\n24/7 support",
  working_hours: "Sunday-Friday 9-6",
  promotional_video_url: "https://youtu.be/example",
  facebook_url: "https://facebook.com/example",
  instagram_url: "",
  linkedin_url: "",
  tiktok_url: "",
  whatsapp: "+9779800000000",
  contact_person: "Business Owner",
  products_services_json: JSON.stringify([
    { name: "Consulting", description: "Business advisory service", price: "NPR 5000" },
  ]),
  consent: "true",
  gateway: "esewa_wallet",
};

test("accepts a premium listing with a detailed profile and supported promotional video", () => {
  const result = premiumDirectorySchema.safeParse(premiumListing);
  assert.equal(result.success, true);
  assert.equal(productsServicesSchema.safeParse(JSON.parse(result.data.products_services_json)).success, true);
  assert.equal(premiumDirectorySchema.safeParse({ ...premiumListing, phone: "" }).success, true);
  assert.equal(premiumDirectorySchema.safeParse({ ...premiumListing, email: "" }).success, true);
  assert.equal(premiumDirectorySchema.safeParse({ ...premiumListing, phone: "", email: "" }).success, false);
});

test("premium listing descriptions are optional", () => {
  const withoutDescription = premiumDirectorySchema.safeParse({ ...premiumListing, description: "" });
  const withoutDescriptionField = { ...premiumListing };
  delete withoutDescriptionField.description;
  const missingDescription = premiumDirectorySchema.safeParse(withoutDescriptionField);
  const shortDescription = premiumDirectorySchema.safeParse({ ...premiumListing, description: "A short description." });
  assert.equal(withoutDescription.success, true);
  assert.equal(withoutDescription.data.description, "");
  assert.equal(missingDescription.success, true);
  assert.equal(missingDescription.data.description, "");
  assert.equal(shortDescription.success, true);
  assert.equal(shortDescription.data.description, "A short description.");
  assert.equal(premiumDirectorySchema.safeParse({ ...premiumListing, description: "a".repeat(5001) }).success, false);
});

test("product and service descriptions are optional", () => {
  const productsWithoutDescription = productsServicesSchema.safeParse([
    { name: "Consulting", price: "" },
  ]);
  assert.equal(productsWithoutDescription.success, true);
  assert.equal(productsWithoutDescription.data[0].description, "");
});

test("premium listing still limits highlights", () => {
  const manyHighlights = premiumDirectorySchema.safeParse({
    ...premiumListing,
    highlights: Array.from({ length: 11 }, (_, index) => `Feature ${index}`).join("\n"),
  });
  assert.equal(manyHighlights.success, false);
});

test("rejects non-YouTube/Vimeo video links and too many showcase items", () => {
  assert.equal(premiumDirectorySchema.safeParse({
    ...premiumListing,
    promotional_video_url: "https://example.com/video",
  }).success, false);
  assert.equal(productsServicesSchema.safeParse(
    Array.from({ length: 11 }, (_, index) => ({
      name: `Service ${index}`,
      description: "Description",
      price: "",
    })),
  ).success, false);
});

test("premium directory submissions accept only manual wallet options", () => {
  assert.equal(premiumDirectorySchema.safeParse({
    ...premiumListing,
    gateway: "khalti_wallet",
  }).success, true);
  assert.equal(premiumDirectorySchema.safeParse({
    ...premiumListing,
    gateway: "esewa",
  }).success, false);
});

test("accepts enquiry consent from a multipart form and rejects missing consent", () => {
  const enquiry = {
    name: "Customer Name",
    email: "customer@example.com",
    phone: "+977-9800000001",
    message: "Please send more details.",
    consent: "true",
  };
  assert.equal(directoryEnquirySchema.safeParse(enquiry).success, true);
  assert.equal(directoryEnquirySchema.safeParse({ ...enquiry, phone: "" }).success, true);
  assert.equal(directoryEnquirySchema.safeParse({ ...enquiry, email: "" }).success, true);
  assert.equal(directoryEnquirySchema.safeParse({ ...enquiry, email: "", phone: "" }).success, false);
  assert.equal(directoryEnquirySchema.safeParse({ ...enquiry, consent: "false" }).success, false);
});

const upgradeRequest = {
  listing_reference: "lst-a1b2c3d4",
  email: "owner@example.com",
  gateway: "esewa_wallet",
  payment_reference: "TXN-123456",
  consent: "true",
};

test("normalizes and accepts a valid free-to-premium upgrade request", () => {
  const result = premiumUpgradeSchema.safeParse(upgradeRequest);
  assert.equal(result.success, true);
  assert.equal(result.data.listing_reference, "LST-A1B2C3D4");
  assert.equal(result.data.gateway, "esewa_wallet");
});

test("rejects malformed listing references", () => {
  for (const badReference of ["DIR-A1B2C3D4", "LST-XYZ", "A1B2C3D4", "LST-A1B2C3D45"]) {
    assert.equal(premiumUpgradeSchema.safeParse({ ...upgradeRequest, listing_reference: badReference }).success, false, badReference);
  }
});

test("upgrade requests accept only manual wallet options and require consent", () => {
  assert.equal(premiumUpgradeSchema.safeParse({
    ...upgradeRequest,
    gateway: "khalti_wallet",
  }).success, true);
  assert.equal(premiumUpgradeSchema.safeParse({ ...upgradeRequest, gateway: "esewa" }).success, false);
  assert.equal(premiumUpgradeSchema.safeParse({ ...upgradeRequest, consent: "false" }).success, false);
  assert.equal(premiumUpgradeSchema.safeParse({ ...upgradeRequest, consent: undefined }).success, false);
});

test("upgrade requests reject unknown fields and malformed email", () => {
  assert.equal(premiumUpgradeSchema.safeParse({ ...upgradeRequest, amount: 5000 }).success, false);
  assert.equal(premiumUpgradeSchema.safeParse({ ...upgradeRequest, email: "not-an-email" }).success, false);
});
