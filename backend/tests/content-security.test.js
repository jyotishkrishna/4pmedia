import test from "node:test";
import assert from "node:assert/strict";
import * as storage from "../src/services/storage/index.js";
import { absolutePathFor } from "../src/services/storage/localDriver.js";
import { serveLocal, storedFileNamePattern } from "../src/controllers/files.controller.js";
import { validateContentPayload } from "../src/validators/content.validators.js";
import { submissionSchemas } from "../src/validators/submission.validators.js";
import { eventSchema } from "../src/validators/analytics.validators.js";

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test("upload module lookup ignores inherited keys like __proto__/constructor", () => {
  for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) {
    assert.throws(() => storage.moduleConfig(name), (error) => error.status === 404, name);
  }
  assert.equal(storage.moduleConfig("news").visibility, "public");
});

test("assertAllowed rejects spoofed content, empty files and per-module oversize", () => {
  const html = Buffer.from("<html><script>alert(1)</script></html>");
  assert.throws(() => storage.assertAllowed("news", { mimetype: "image/png", buffer: html, size: html.length }), { status: 415 });
  assert.throws(() => storage.assertAllowed("news", { mimetype: "text/html", buffer: html, size: html.length }), { status: 415 });
  assert.throws(() => storage.assertAllowed("news", { mimetype: "image/png", buffer: Buffer.alloc(0), size: 0 }), { status: 400 });
  const big = Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)]);
  assert.throws(() => storage.assertAllowed("avatars", { mimetype: "image/png", buffer: big, size: 1 }), { status: 413 });
  assert.doesNotThrow(() => storage.assertAllowed("news", { mimetype: "image/png", buffer: png, size: png.length }));
});

test("module size limits come from config (media allows 25MB, avatars 2MB)", () => {
  assert.equal(storage.maxUploadBytes("media"), 25 * 1024 * 1024);
  assert.equal(storage.maxUploadBytes("avatars"), 2 * 1024 * 1024);
  assert.equal(storage.maxUploadBytes("news"), 10 * 1024 * 1024);
});

test("stored files are served with a type derived only from known extensions", () => {
  assert.equal(storage.mimeForStoredFile("a.png"), "image/png");
  assert.equal(storage.mimeForStoredFile("a.JPEG"), "image/jpeg");
  assert.equal(storage.mimeForStoredFile("a.html"), null);
  assert.equal(storage.mimeForStoredFile("a.svg"), null);
  assert.equal(storage.extensionForMime["image/png"], ".png");
});

test("local storage keys cannot escape the upload root", () => {
  assert.throws(() => absolutePathFor("../../etc/passwd"), { status: 400 });
  assert.throws(() => absolutePathFor("news/../.."), { status: 400 });
  assert.ok(absolutePathFor("news/0b8c6a52-6c55-4b1c-9d57-1c1a7a0f0c11.png").endsWith(".png"));
});

test("local file serving only accepts generated <uuid>.<ext> names", async () => {
  assert.equal(storedFileNamePattern.test("0b8c6a52-6c55-4b1c-9d57-1c1a7a0f0c11.png"), true);
  for (const name of ["..", ".env", "x.png", "0b8c6a52-6c55-4b1c-9d57-1c1a7a0f0c11.png/..", "..%2f"]) {
    assert.equal(storedFileNamePattern.test(name), false, name);
  }
  const res = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await serveLocal({ params: { module: "news", filename: ".." } }, res);
  assert.equal(res.statusCode, 400);
  await serveLocal({ params: { module: "submissions", filename: "0b8c6a52-6c55-4b1c-9d57-1c1a7a0f0c11.pdf" } }, res);
  assert.equal(res.statusCode, 403);
  await serveLocal({ params: { module: "constructor", filename: "0b8c6a52-6c55-4b1c-9d57-1c1a7a0f0c11.html" } }, res);
  assert.equal(res.statusCode, 404);
});

test("URL fields reject javascript:/data: schemes (stored XSS)", () => {
  const article = { title: "Title", body: "Body", category: "News" };
  assert.equal(validateContentPayload("news", { ...article, image_url: "https://example.com/a.png" }).success, true);
  assert.equal(validateContentPayload("news", { ...article, image_url: "javascript:alert(1)" }).success, false);
  assert.equal(validateContentPayload("news", { ...article, video_url: "data:text/html,<script>" }).success, false);
  assert.equal(validateContentPayload("directory", { business_name: "Biz", category: "Food", website: "javascript:alert(1)" }).success, false);
  assert.equal(validateContentPayload("jobs", { title: "Job", company_name: "Co", category: "IT", application_url: "JavaScript:alert(1)" }).success, false);
  const directory = { business_name: "Biz", category: "Food", phone: "+977 9800000000", consent: "true" };
  assert.equal(submissionSchemas.directory.safeParse({ ...directory, website: "https://biz.example" }).success, true);
  assert.equal(submissionSchemas.directory.safeParse({ ...directory, website: "javascript:alert(1)" }).success, false);
});

test("scheduled business articles also require a publication time", () => {
  const article = { title: "Title", body: "Body", category: "Business", status: "scheduled" };
  assert.equal(validateContentPayload("business", article).success, false);
  assert.equal(validateContentPayload("business", { ...article, scheduled_at: "2030-01-01T00:00:00Z" }).success, true);
});

test("analytics events keep only the path, never query strings or fragments", () => {
  const event = { visitor_id: "8f3a0c25-3e78-4ac2-a379-8de5b16a5df0", event_type: "page_view" };
  assert.equal(eventSchema.parse({ ...event, page_path: "/track?email=a@b.c&ref=CON-1#x" }).page_path, "/track");
  assert.equal(eventSchema.parse({ ...event, page_path: "?q=1" }).page_path, "/");
  assert.equal(eventSchema.parse(event).page_path, "/");
});
