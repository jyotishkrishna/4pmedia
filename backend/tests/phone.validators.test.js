import test from "node:test";
import assert from "node:assert/strict";
import { advertiserCampaignSchema } from "../src/validators/commercial.validators.js";
import { premiumDirectorySchema } from "../src/validators/directory.validators.js";
import { phoneNumberSchema } from "../src/validators/phone.validators.js";
import { newsTipSchema } from "../src/validators/submission.validators.js";

test("phone numbers accept common formatting but reject letters and invalid digit counts", () => {
  for (const phone of ["+977 980-000-0000", "(01) 555.1212", "9800000000"]) {
    assert.equal(phoneNumberSchema.safeParse(phone).success, true, phone);
  }
  for (const phone of ["abcdefgh", "123456", "1234567890123456", "+977 98abc12345"]) {
    assert.equal(phoneNumberSchema.safeParse(phone).success, false, phone);
  }
});

test("public forms reject malformed phone numbers on the server", () => {
  const tip = {
    name: "News reader",
    email: "reader@example.com",
    phone: "abcdefgh",
    description: "A news tip with enough detail.",
  };
  assert.equal(newsTipSchema.safeParse(tip).success, false);

  const advertiser = {
    title: "4P campaign",
    advertiser_name: "Example Business",
    advertiser_phone: "abcdefgh",
    ad_space: "homepage_main_banner",
    sponsored_url: "https://example.com/",
    start_date: "2027-01-01",
    end_date: "2027-01-02",
    gateway: "esewa",
  };
  assert.equal(advertiserCampaignSchema.safeParse(advertiser).success, false);

  const premium = {
    business_name: "Example Business",
    category: "Services",
    phone: "abcdefgh",
    email: "business@example.com",
    physical_address: "123 Example Street",
    contact_person: "Example Owner",
    products_services_json: '[{"name":"Service"}]',
    consent: "true",
    gateway: "esewa_wallet",
  };
  assert.equal(premiumDirectorySchema.safeParse(premium).success, false);
});
