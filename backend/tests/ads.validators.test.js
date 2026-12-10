import test from "node:test";
import assert from "node:assert/strict";
import {
  adCreateSchema,
  adSpaceUpdateSchema,
  adUpdateSchema,
  advertiserCampaignSchema,
} from "../src/validators/commercial.validators.js";

function futureDate(days) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function campaign(overrides = {}) {
  return {
    title: "4P campaign",
    advertiser_name: "Example Business",
    advertiser_email: "ads@example.com",
    advertiser_phone: "9841000000",
    ad_space: "homepage_main_banner",
    creative_type: "image",
    banner_url: "https://example.com/banner.png",
    sponsored_url: "https://example.com/",
    start_date: futureDate(1),
    end_date: futureDate(7),
    target_device: "all",
    gateway: "esewa",
    ...overrides,
  };
}

test("advertiser booking accepts supported placements and HTTPS destinations", () => {
  assert.equal(advertiserCampaignSchema.safeParse(campaign()).success, true);
  assert.equal(advertiserCampaignSchema.safeParse(campaign({ advertiser_phone: "" })).success, true);
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    advertiser_email: "",
    advertiser_phone: "9841000000",
  })).success, true);
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    advertiser_email: "",
    advertiser_phone: "",
  })).success, false);
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    sponsored_url: "tel:+9779841000000",
  })).success, true);
});

test("advertiser booking rejects unsafe creative URLs and excessive duration", () => {
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    creative_type: "html5",
    creative_url: "http://example.com/ad.html",
  })).success, false);
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    sponsored_url: "javascript:alert(1)",
  })).success, false);
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    end_date: futureDate(366),
  })).success, false);
});

test("sponsored article bookings require content and fixed legacy placements are rejected", () => {
  assert.equal(advertiserCampaignSchema.safeParse(campaign({
    ad_space: "sponsored_business_article",
  })).success, false);
  assert.equal(adCreateSchema.safeParse({
    title: "Old placement",
    advertiser_name: "Example Business",
    advertiser_email: "ads@example.com",
    ad_space: "homepage_leaderboard",
    start_date: futureDate(1),
    end_date: futureDate(2),
  }).success, false);
});

test("placement settings require nonnegative pricing and a boolean availability flag", () => {
  assert.equal(adSpaceUpdateSchema.safeParse({ daily_price: 100, is_active: true }).success, true);
  assert.equal(adSpaceUpdateSchema.safeParse({ daily_price: -1, is_active: true }).success, false);
  assert.equal(adSpaceUpdateSchema.safeParse({ daily_price: 100, is_active: "true" }).success, false);
});

test("a destination URL is required before a staff campaign can go active", () => {
  const base = {
    title: "Desk campaign",
    advertiser_name: "Example Business",
    advertiser_email: "ads@example.com",
    ad_space: "homepage_standard_banner",
    start_date: futureDate(1),
    end_date: futureDate(2),
  };
  assert.equal(adCreateSchema.safeParse({ ...base, status: "inactive" }).success, true);
  assert.equal(adCreateSchema.safeParse({ ...base, status: "active" }).success, false);
  assert.equal(adCreateSchema.safeParse({
    ...base,
    status: "active",
    sponsored_url: "https://example.com/",
  }).success, true);
  assert.equal(adUpdateSchema.safeParse({ status: "active" }).success, false);
  assert.equal(adUpdateSchema.safeParse({
    status: "active",
    sponsored_url: "tel:+9779841000000",
  }).success, true);
  assert.equal(adUpdateSchema.safeParse({ status: "inactive" }).success, true);
});

test("staff ad creation requires either an advertiser email or phone", () => {
  const base = {
    title: "Desk campaign",
    advertiser_name: "Example Business",
    advertiser_email: "ads@example.com",
    ad_space: "homepage_standard_banner",
    start_date: futureDate(1),
    end_date: futureDate(2),
  };
  assert.equal(adCreateSchema.safeParse({ ...base, advertiser_email: "ads@example.com" }).success, true);
  assert.equal(adCreateSchema.safeParse({ ...base, advertiser_phone: "9841000000" }).success, true);
  assert.equal(adCreateSchema.safeParse({ ...base, advertiser_email: "", advertiser_phone: "" }).success, false);
});

test("staff campaign URLs and date ranges are validated on the server", () => {
  const base = {
    title: "Desk campaign",
    advertiser_name: "Example Business",
    ad_space: "homepage_standard_banner",
    start_date: "2027-01-02",
    end_date: "2027-01-03",
    status: "inactive",
  };
  assert.equal(adCreateSchema.safeParse({ ...base, sponsored_url: "javascript:alert(1)" }).success, false);
  assert.equal(adUpdateSchema.safeParse({ sponsored_url: "javascript:alert(1)" }).success, false);
  assert.equal(adCreateSchema.safeParse({
    ...base,
    start_date: "2027-01-03",
    end_date: "2027-01-02",
  }).success, false);
});
