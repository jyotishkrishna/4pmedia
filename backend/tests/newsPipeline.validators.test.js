import test from "node:test";
import assert from "node:assert/strict";
import {
  sourceSchema,
  sourceUpdateSchema,
  newsCategorySchema,
  newsCategoryUpdateSchema,
  manualDraftSchema,
  webhookIngestSchema,
  analysisFieldsSchema,
  convertSchema,
  listQuerySchema,
} from "../src/validators/newsPipeline.validators.js";

test("RSS and API news sources require a feed URL", () => {
  assert.equal(sourceSchema.safeParse({ name: "Kantipur", source_type: "rss" }).success, false);
  assert.equal(sourceSchema.safeParse({ name: "Kantipur", source_type: "rss", url: "https://example.com/rss" }).success, true);
  assert.equal(sourceSchema.safeParse({ name: "Partner API", source_type: "api", url: "https://example.com/feed.json" }).success, true);
  assert.equal(sourceSchema.safeParse({ name: "Kantipur", source_type: "rss", url: "not-a-url" }).success, false);
});

test("webhook news sources are created without a URL and default to inactive polling", () => {
  const result = sourceSchema.safeParse({ name: "Partner push", source_type: "webhook" });
  assert.equal(result.success, true);
  assert.equal(sourceSchema.safeParse({ name: "Partner push", source_type: "ftp" }).success, false);
});

test("source updates accept partial fields and reject unknown columns", () => {
  assert.equal(sourceUpdateSchema.safeParse({ is_active: false }).success, true);
  assert.equal(sourceUpdateSchema.safeParse({ fetch_interval_minutes: 2 }).success, false);
  assert.equal(sourceUpdateSchema.safeParse({ webhook_token: "injected" }).success, false);
});

test("news categories require a name and support safe partial updates", () => {
  assert.equal(newsCategorySchema.safeParse({ name: "राष्ट्रिय", name_en: "National" }).success, true);
  assert.equal(newsCategorySchema.safeParse({ name: " " }).success, false);
  assert.equal(newsCategorySchema.safeParse({ name: "समाज", sort_order: -1 }).success, false);
  assert.equal(newsCategoryUpdateSchema.safeParse({ is_active: false }).success, true);
  assert.equal(newsCategoryUpdateSchema.safeParse({ unsupported: true }).success, false);
});

test("manual AI drafts require real content", () => {
  assert.equal(manualDraftSchema.safeParse({ content: "short" }).success, false);
  assert.equal(manualDraftSchema.safeParse({ content: "यो एक परीक्षण समाचार सामग्री हो जुन पर्याप्त लामो छ।" }).success, true);
});

test("webhook ingestion requires title or content", () => {
  assert.equal(webhookIngestSchema.safeParse({ content: "A detailed incoming wire story body." }).success, true);
  assert.equal(webhookIngestSchema.safeParse({ url: "https://example.com/story" }).success, false);
});

test("AI analysis fields accept draft edits but reject unsupported review states", () => {
  assert.equal(analysisFieldsSchema.safeParse({
    ai_title: "नयाँ शीर्षक",
    ai_tags: ["राजनीति", "संसद"],
    ai_review_status: "approved",
  }).success, true);
  assert.equal(analysisFieldsSchema.safeParse({ ai_review_status: "accepted" }).success, false);
});

test("converting a draft to scheduled news requires a publication time", () => {
  assert.equal(convertSchema.safeParse({ status: "scheduled" }).success, false);
  assert.equal(convertSchema.safeParse({
    status: "scheduled",
    scheduled_at: "2026-10-05T08:00:00.000Z",
  }).success, true);
  assert.equal(convertSchema.safeParse({ status: "pending" }).success, true);
  assert.equal(convertSchema.safeParse({ status: "pending", content_type: "business" }).success, false);
});

test("pipeline list filters coerce pagination and reject unknown methods", () => {
  const parsed = listQuerySchema.safeParse({ page: "2", limit: "10", ingestMethod: "rss" });
  assert.equal(parsed.success, true);
  assert.equal(parsed.data.page, 2);
  assert.equal(listQuerySchema.safeParse({ ingestMethod: "carrier-pigeon" }).success, false);
});
