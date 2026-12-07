import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { env } from "../src/config/env.js";
import { findFileReferences, storageKeyFromUrl, REFERENCING_TABLES } from "../src/services/fileReferences.service.js";
import { cleanupOrphanedArticleFiles } from "../src/services/scheduledPublishing.service.js";
import { buildSearchQueries } from "../src/search/searchQueries.js";
import { publishedNewsQuery } from "../src/services/search.service.js";
import { getNewsArticle } from "../src/controllers/search.controller.js";
import {
  buildSubmissionListQuery,
  confirmNewsletterSubscription,
  hashNewsletterToken,
  requestNewsletterSubscription,
  updateSubmission,
} from "../src/db/submissions.repo.js";
import { confirmNewsletter, NEWSLETTER_PENDING_RESPONSE } from "../src/controllers/submissions.controller.js";
import { parseEsewaCallbackQuery, paymentStatus } from "../src/controllers/commercial.controller.js";
import { assertS3Configured, publicUrlFor } from "../src/services/storage/s3Driver.js";

const KEY = "news/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";

test("public routes return the SPA and unknown paths return a real 404", async (t) => {
  const server = createApp().listen(0);
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();

  const sectionResponse = await fetch(`http://127.0.0.1:${port}/directory`);
  assert.equal(sectionResponse.status, 200);
  const homepage = await sectionResponse.text();
  assert.match(homepage, /4P Media & Research Center/);
  assert.match(homepage, new RegExp(`data-live-scores-enabled="${env.liveScores.enabled}"`));
  assert.match(homepage, /property="og:title"/);
  assert.match(homepage, /rel="canonical"/);

  const missingResponse = await fetch(`http://127.0.0.1:${port}/doesnotexist`);
  assert.equal(missingResponse.status, 404);
  assert.match(await missingResponse.text(), /Page not found/);

  const faviconResponse = await fetch(`http://127.0.0.1:${port}/favicon.svg`);
  assert.equal(faviconResponse.status, 200);
  const robotsResponse = await fetch(`http://127.0.0.1:${port}/robots.txt`);
  assert.match(await robotsResponse.text(), /Sitemap: https:\/\/4pmedia\.net\/sitemap\.xml/);
  const sitemapResponse = await fetch(`http://127.0.0.1:${port}/sitemap.xml`);
  assert.equal(sitemapResponse.status, 200);
  assert.match(await sitemapResponse.text(), /<urlset/);
});

test("readiness probe checks the database dependency", async (t) => {
  let checked = false;
  const server = createApp({
    databaseHealthCheck: async () => { checked = true; },
  }).listen(0);
  t.after(() => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  }));
  await new Promise((resolve) => server.once("listening", resolve));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/ready`);
  assert.equal(response.status, 200);
  assert.equal(checked, true);
  assert.deepEqual(await response.json(), { status: "ok", service: "4p-backend" });
});

function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    headers: {},
    redirectedTo: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    setHeader(name, value) { this.headers[name] = value; },
    redirect(code, url) { this.statusCode = code; this.redirectedTo = url; return this; },
  };
}

test("storageKeyFromUrl only maps URLs of files this backend stored", () => {
  const base = "https://cdn.example.com/files";
  assert.equal(storageKeyFromUrl(`${base}/${KEY}`, { publicBaseUrls: [base] }), KEY);
  assert.equal(storageKeyFromUrl(`${base}/${KEY}?v=2`, { publicBaseUrls: [base] }), KEY);
  assert.equal(storageKeyFromUrl(`/files/${KEY}`, { publicBaseUrls: [] }), KEY);
  assert.equal(storageKeyFromUrl(`${env.storagePublicBaseUrl}/${KEY}`), KEY);
  // External images and anything not shaped like a generated key are never ours.
  assert.equal(storageKeyFromUrl(`https://news.example.org/${KEY}`, { publicBaseUrls: [base] }), null);
  assert.equal(storageKeyFromUrl(`${base}/news/../../etc/passwd`, { publicBaseUrls: [base] }), null);
  assert.equal(storageKeyFromUrl(`${base}/news/logo.png`, { publicBaseUrls: [base] }), null);
  assert.equal(storageKeyFromUrl("", { publicBaseUrls: [base] }), null);
  assert.equal(storageKeyFromUrl(null), null);
});

test("findFileReferences passes needles as parameters and maps tables to labels", async () => {
  let captured;
  const db = {
    async query(text, values) {
      captured = { text, values };
      return { rows: [{ idx: 0 }, { idx: 2 }] };
    },
  };
  const refs = await findFileReferences({ storageKey: KEY, fileId: "1b4e28ba-2fa1-11d2-883f-0016d3cca427" }, { db });
  assert.deepEqual(refs, [REFERENCING_TABLES[0][1], REFERENCING_TABLES[2][1]]);
  assert.deepEqual(captured.values, [[KEY, "1b4e28ba-2fa1-11d2-883f-0016d3cca427"]]);
  assert.doesNotMatch(captured.text, new RegExp(KEY.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")));
  assert.doesNotMatch(captured.text, /FROM files\b/);
  assert.deepEqual(await findFileReferences({}, { db }), []);
});

test("news retention cleanup removes only unreferenced local uploads and survives errors", async () => {
  const base = env.storagePublicBaseUrl;
  const orphan = KEY;
  const used = "news/7c9e6679-7425-40de-944b-e07fc1f90ae7.png";
  const library = "media/16fd2706-8baf-433b-82eb-8c7fada847da.webp";
  const broken = "news/6ba7b810-9dad-11d1-80b4-00c04fd430c8.jpg";
  const deletedRows = [];
  const removed = [];
  const errors = [];
  const db = {
    async query(text, values) {
      if (text.startsWith("SELECT id, module FROM files")) {
        if (values[0] === library) return { rows: [{ id: "f-lib", module: "media" }] };
        if (values[0] === orphan) return { rows: [{ id: "f-orphan", module: "news" }] };
        if (values[0] === broken) throw new Error("db down");
        return { rows: [] };
      }
      if (text.startsWith("DELETE FROM files")) {
        deletedRows.push(values[0]);
        return { rowCount: 1 };
      }
      throw new Error(`unexpected query ${text}`);
    },
  };
  const count = await cleanupOrphanedArticleFiles([
    `${base}/${orphan}`,
    `${base}/${orphan}`,
    `${base}/${used}`,
    `${base}/${library}`,
    `${base}/${broken}`,
    "https://external.example.com/photo.jpg",
    null,
  ], {
    db,
    removeFile: async (key) => { removed.push(key); },
    findReferences: async ({ storageKey }) => (storageKey === used ? ["an ad campaign"] : []),
    log: { error: (...args) => errors.push(args) },
  });
  assert.equal(count, 1);
  assert.deepEqual(removed, [orphan]);
  assert.deepEqual(deletedRows, [orphan]);
  assert.equal(errors.length, 1);
});

test("public search results omit news source metadata", () => {
  const all = buildSearchQueries({ type: "all", q: "", page: 1, limit: 12 });
  assert.doesNotMatch(all.results.text, /\bsource_(?:name|url)\b/i);
  assert.doesNotMatch(all.count.text, /\bsource_(?:name|url)\b/i);
  const news = buildSearchQueries({ type: "news", q: "", page: 1, limit: 12 });
  assert.doesNotMatch(news.results.text, /\bsource_(?:name|url)\b/i);
  assert.doesNotMatch(news.results.text, /news_ingestions/i);
  assert.match(news.count.text, /public_search_text AS search_text/);
  const searchedNews = buildSearchQueries({ type: "news", q: "बाढी", page: 1, limit: 12 });
  assert.match(searchedNews.results.text, /search_text ILIKE/);
});

test("single news article only serves published, already-public news", async () => {
  assert.doesNotMatch(publishedNewsQuery, /\bsource_(?:name|url)\b/i);
  assert.doesNotMatch(publishedNewsQuery, /news_ingestions/i);
  assert.match(publishedNewsQuery, /articles\.content_type = 'news'/);
  assert.match(publishedNewsQuery, /articles\.status = 'published'/);
  assert.match(publishedNewsQuery, /published_at <= now\(\)/);
  assert.match(publishedNewsQuery, /\$1/);
  const res = mockRes();
  let nextCalled = false;
  await getNewsArticle({ params: { id: "not-a-uuid" } }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 404);
  assert.ok(res.body.error);
  assert.equal(nextCalled, false);
});

test("newsletter double opt-in stores only a token hash and lists only confirmed recipients as active", async () => {
  let captured;
  const db = { async query(text, values) { captured = { text, values }; return { rows: [{ id: "s1" }] }; } };
  const result = await requestNewsletterSubscription({ name: "Ram", email: "ram@example.com" }, { db });
  assert.ok(result.token.length >= 32);
  assert.ok(!captured.values.includes(result.token));
  assert.ok(captured.values.includes(hashNewsletterToken(result.token)));
  assert.match(hashNewsletterToken("abc"), /^[0-9a-f]{64}$/);
  assert.match(captured.text, /WHERE NOT \(newsletter_subscribers\.is_subscribed AND newsletter_subscribers\.confirmed_at IS NOT NULL\)/);

  const confirmedDb = { async query() { return { rows: [] }; } };
  assert.deepEqual(await requestNewsletterSubscription({ email: "ram@example.com" }, { db: confirmedDb }), { alreadyConfirmed: true });

  let called = false;
  const spy = { async query() { called = true; return { rows: [] }; } };
  assert.equal(await confirmNewsletterSubscription("short", { db: spy }), null);
  assert.equal(await confirmNewsletterSubscription(undefined, { db: spy }), null);
  assert.equal(called, false);

  const active = buildSubmissionListQuery("newsletter", { status: "active", page: 1, limit: 25 });
  assert.match(active.count.text, /confirmed_at IS NOT NULL/);
  assert.doesNotMatch(active.items.text, /confirmation_token_hash|newsletter_subscribers\.\*/);
  const pending = buildSubmissionListQuery("newsletter", { status: "pending", page: 1, limit: 25 });
  assert.match(pending.count.text, /confirmed_at IS NULL/);
  assert.equal(NEWSLETTER_PENDING_RESPONSE.status, "pending_confirmation");
});

test("unsubscribing a newsletter address revokes any pending confirmation token", async () => {
  let captured;
  await updateSubmission("newsletter", "subscriber-id", { is_subscribed: false }, {
    db: {
      async query(text, values) {
        captured = { text, values };
        return { rows: [{ id: "subscriber-id", is_subscribed: false }] };
      },
    },
  });

  assert.match(captured.text, /confirmation_token_hash = \$\d+/);
  assert.match(captured.text, /confirmation_expires_at = \$\d+/);
  assert.ok(captured.values.includes(null));

  let confirmationSql;
  await confirmNewsletterSubscription("A".repeat(43), {
    db: {
      async query(text) {
        confirmationSql = text;
        return { rows: [] };
      },
    },
  });
  assert.match(confirmationSql, /is_subscribed = TRUE AND confirmed_at IS NULL/);
});

test("newsletter confirm link with a bad token redirects to the invalid page", async () => {
  const res = mockRes();
  await confirmNewsletter({ query: { token: "../bad" } }, res);
  assert.equal(res.statusCode, 302);
  const target = new URL(res.redirectedTo);
  assert.equal(target.pathname, "/");
  assert.equal(target.searchParams.get("newsletter"), "invalid");
});

test("eSewa callback query parsing recovers ref and data glued by the gateway", () => {
  const data = Buffer.from(JSON.stringify({ transaction_uuid: "4P-x" })).toString("base64");
  assert.deepEqual(parseEsewaCallbackQuery({ ref: `4P-abc?data=${data}` }), { ref: "4P-abc", failed: false, data });
  assert.deepEqual(parseEsewaCallbackQuery({ ref: "4P-abc", result: `failed?data=${data}` }), { ref: "4P-abc", failed: true, data });
  assert.deepEqual(parseEsewaCallbackQuery({ ref: "4P-abc", data }), { ref: "4P-abc", failed: false, data });
  assert.equal(parseEsewaCallbackQuery({ ref: "<script>" }).ref, "");
  assert.equal(parseEsewaCallbackQuery({}).ref, "");
});

test("public payment status rejects malformed references before touching the database", async () => {
  const res = mockRes();
  let nextCalled = false;
  await paymentStatus({ params: { ref: "bad ref with spaces" } }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 404);
  assert.equal(nextCalled, false);
});

test("S3 driver reports missing configuration clearly", () => {
  assert.throws(() => assertS3Configured({}), /S3_BUCKET/);
  assert.throws(
    () => assertS3Configured({ bucket: "b", region: "r", publicBaseUrl: "https://cdn", accessKeyId: "k" }),
    /together/,
  );
  assert.doesNotThrow(() => assertS3Configured({ bucket: "b", endpoint: "https://r2", publicBaseUrl: "https://cdn" }));
  assert.equal(publicUrlFor(KEY, "https://cdn.example.com/"), `https://cdn.example.com/${KEY}`);
});
