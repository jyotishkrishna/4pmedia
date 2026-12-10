import test from "node:test";
import assert from "node:assert/strict";
import { parseXmlFeed, parseJsonFeed, stripHtml, decodeXml, safeHttpUrl } from "../src/utils/feedParser.js";
import { assertFetchableFeedUrl, isBlockedAddress } from "../src/services/newsCollection.service.js";
import { hasValidImageSignature } from "../src/controllers/commercial.controller.js";
import * as notificationsController from "../src/controllers/notifications.controller.js";
import * as modulesController from "../src/controllers/modules.controller.js";
import { jobUpdateSchema, listingUpdateSchema, companySchema, jobCreateSchema } from "../src/validators/modules.validators.js";
import { manualDraftSchema, sourceSchema, convertSchema } from "../src/validators/newsPipeline.validators.js";
import { adCreateSchema } from "../src/validators/commercial.validators.js";

function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

test("feed parser drops non-http(s) links and images", () => {
  const xml = `<rss><channel><item>
    <title>Story</title>
    <link>javascript:alert(1)</link>
    <description><![CDATA[<img src="data:image/svg+xml,evil"> body]]></description>
    <media:content url="javascript:alert(2)" />
  </item></channel></rss>`;
  const [item] = parseXmlFeed(xml);
  assert.equal(item.url, "");
  assert.equal(item.imageUrl, "");
  const [json] = parseJsonFeed([{ title: "J", url: "javascript:x", image: "file:///etc/passwd" }]);
  assert.equal(json.url, "");
  assert.equal(json.imageUrl, "");
  assert.equal(safeHttpUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
});

test("feed text never keeps script/style code and decodes astral entities", () => {
  assert.equal(stripHtml("<p>Hi</p><script>alert(1)</script><style>p{}</style>"), "Hi");
  assert.equal(decodeXml("&#128512;"), "\u{1F600}");
  assert.equal(decodeXml("&#1114112;"), "�");
});

test("feed parser stays linear on unclosed item tags and honours maxItems", () => {
  const hostile = `<rss>${"<item>".repeat(50000)}</rss>`;
  const started = Date.now();
  assert.deepEqual(parseXmlFeed(hostile), []);
  assert.ok(Date.now() - started < 1000);
  const many = `<rss>${"<item><title>x</title></item>".repeat(100)}</rss>`;
  assert.equal(parseXmlFeed(many, { maxItems: 5 }).length, 5);
});

test("feed fetcher refuses private, reserved and non-http destinations", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0"]) {
    assert.equal(isBlockedAddress(address), true, address);
  }
  assert.equal(isBlockedAddress("93.184.216.34"), false);
  for (const url of ["file:///etc/passwd", "ftp://example.com/feed", "http://127.0.0.1/feed", "http://[::1]/", "http://localhost:4000/", "http://user:pw@example.com/"]) {
    assert.throws(() => assertFetchableFeedUrl(url), url);
  }
  assert.equal(assertFetchableFeedUrl("https://example.com/rss").hostname, "example.com");
});

test("URL fields reject javascript: and other non-web schemes", () => {
  assert.equal(manualDraftSchema.safeParse({ content: "x".repeat(30), image_url: "javascript:alert(1)" }).success, false);
  assert.equal(sourceSchema.safeParse({ name: "Feed", source_type: "rss", url: "file:///etc/passwd" }).success, false);
  assert.equal(convertSchema.safeParse({ image_url: "data:text/html,x" }).success, false);
  assert.equal(companySchema.safeParse({ name: "Acme", website: "javascript:alert(1)" }).success, false);
  assert.equal(jobUpdateSchema.safeParse({ application_url: "javascript:alert(1)" }).success, false);
  const ad = {
    title: "Ad", advertiser_name: "Adv", advertiser_email: "ads@example.com", ad_space: "homepage_main_banner",
    start_date: "2026-12-01", end_date: "2026-12-02", banner_url: "javascript:alert(1)",
  };
  assert.equal(adCreateSchema.safeParse(ad).success, false);
  assert.equal(adCreateSchema.safeParse({ ...ad, banner_url: "https://cdn.example.com/b.png" }).success, true);
});

test("owner job/listing edits accept only whitelisted, validated fields", () => {
  assert.equal(jobUpdateSchema.safeParse({ status: "published" }).success, false);
  assert.equal(jobUpdateSchema.safeParse({ salary_min: 50, salary_max: 10 }).success, false);
  assert.equal(jobUpdateSchema.safeParse({ title: "Updated title" }).success, true);
  assert.equal(listingUpdateSchema.safeParse({ is_featured: true }).success, false);
  assert.equal(listingUpdateSchema.safeParse({ price: -1 }).success, false);
  assert.equal(listingUpdateSchema.safeParse({ whatsapp: "9800000000" }).success, true);
  assert.equal(jobCreateSchema.safeParse({}).success, false);
});

test("image uploads must match a real image signature, not just the declared MIME type", () => {
  const png = { mimetype: "image/png", buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]) };
  assert.equal(hasValidImageSignature(png), true);
  assert.equal(hasValidImageSignature({ mimetype: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") }), false);
  assert.equal(hasValidImageSignature({ mimetype: "image/svg+xml", buffer: Buffer.from("<svg/>") }), false);
  const gif = { mimetype: "image/gif", buffer: Buffer.from("GIF89a....") };
  assert.equal(hasValidImageSignature(gif, new Set(["image/jpeg", "image/png", "image/webp"])), false);
});

test("non-staff accounts cannot read or acknowledge staff notifications", async () => {
  for (const handler of [notificationsController.list, notificationsController.markRead, notificationsController.markAllRead]) {
    const res = mockRes();
    let nextCalled = false;
    await handler({ user: { id: "u1", accountType: "public" }, body: {} }, res, () => { nextCalled = true; });
    assert.equal(res.statusCode, 403);
    assert.equal(nextCalled, false);
  }
});

test("marketplace/job routes reject malformed IDs with 400 before touching the database", async () => {
  const cases = [
    [modulesController.getListing, {}],
    [modulesController.toggleFavorite, { user: { id: "u1" } }],
    [modulesController.createInquiry, { body: {} }],
    [modulesController.createReport, { body: {} }],
    [modulesController.unsaveJob, { user: { id: "u1" } }],
    [modulesController.updateOwnerListing, { user: { id: "u1" }, body: {} }],
  ];
  for (const [handler, extra] of cases) {
    const res = mockRes();
    await handler({ params: { id: "not-a-uuid" }, ...extra }, res, (error) => { throw error; });
    assert.equal(res.statusCode, 400);
  }
});

test("jobs listing validates the salary filters the public search form sends", async () => {
  const res = mockRes();
  await modulesController.listJobs({ query: { minSalary: "-5" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 400);
  const res2 = mockRes();
  await modulesController.listJobs({ query: { salary: "bogus" } }, res2, (error) => { throw error; });
  assert.equal(res2.statusCode, 400);
});
