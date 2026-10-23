import test from "node:test";
import assert from "node:assert/strict";
import { __test__, offlineAnalyze, AI_CATEGORIES } from "../src/services/ai.service.js";

const { guessCategory, parseJsonObject, normalizeAnalysis } = __test__;

test("offline analyzer produces a usable Nepali draft without any provider", () => {
  const result = offlineAnalyze({
    title: "निर्वाचन आयोगले मतदाता नामावली सार्वजनिक गर्‍यो",
    content: "निर्वाचन आयोगले आज मतदाता नामावली सार्वजनिक गरेको छ। नामावलीमा सुधारका लागि आवेदन दिन सकिनेछ।",
    categoryHint: null,
  });
  assert.equal(result.provider, "offline");
  assert.equal(result.category, "राजनीति");
  assert.ok(result.summary.length > 0);
  assert.ok(result.body.length > 0);
  assert.ok(result.tags.length >= 1);
  assert.ok(result.confidence > 0);
});

test("category guessing recognizes English and Nepali keyword sets", () => {
  assert.equal(guessCategory("Parliament and the government prepared for the election"), "राजनीति");
  assert.equal(guessCategory("The cricket match ended in a thrilling tournament final"), "खेलकुद");
  assert.equal(guessCategory("अस्पतालमा नयाँ खोप उपचार सेवा सुरु"), "स्वास्थ्य");
  assert.equal(guessCategory("random text with no signal"), null);
});

test("JSON extraction tolerates code fences and surrounding prose", () => {
  const parsed = parseJsonObject("Here you go:\n```json\n{\"title\":\"x\",\"confidence\":0.8}\n```");
  assert.equal(parsed.title, "x");
  assert.equal(parseJsonObject("not json at all"), null);
});

test("normalized analysis clamps confidence and keeps a valid category", () => {
  const fallback = {
    title: "fallback",
    summary: "s",
    body: "b",
    category: "समाज",
    tags: ["a"],
    language: "ne",
    seoTitle: "t",
    seoDescription: "d",
    confidence: 0.4,
    notes: "",
  };
  const normalized = normalizeAnalysis({ category: "unknown", confidence: 5, tags: [] }, fallback);
  assert.equal(normalized.category, "समाज");
  assert.equal(normalized.confidence, 1);
  assert.deepEqual(normalized.tags, ["a"]);
  assert.ok(AI_CATEGORIES.includes(normalized.category));
});
