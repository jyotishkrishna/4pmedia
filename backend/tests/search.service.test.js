import test from "node:test";
import assert from "node:assert/strict";
import { buildSearchQueries } from "../src/search/searchQueries.js";

const baseFilters = {
  type: "all",
  q: "",
  page: 1,
  limit: 12,
};

test("searches published content while hiding expired directory premium benefits", () => {
  const { count, results } = buildSearchQueries(baseFilters);

  assert.match(count.text, /FROM articles/);
  assert.match(count.text, /FROM directory_listings/);
  assert.match(count.text, /is_featured/);
  assert.match(count.text, /premium_expires_at/);
  assert.match(count.text, /is_premium_listing AND \(premium_expires_at IS NULL OR premium_expires_at > now\(\)\)/);
  assert.doesNotMatch(count.text, /FROM directory_listings\s+WHERE status = 'published'\s+AND premium_expires_at/);
  assert.match(results.text, /profile/);
  assert.match(count.text, /FROM job_posts/);
  assert.match(count.text, /FROM marketplace_listings/);
  assert.equal((count.text.match(/status = 'published'/g) || []).length, 5);
  assert.equal((count.text.match(/\bsearch_text\b/g) || []).length, 5);
  assert.match(count.text, /closes_at IS NULL OR closes_at >= CURRENT_DATE/);
  assert.match(count.text, /expires_at IS NULL OR expires_at >= CURRENT_DATE/);
  assert.deepEqual(results.values, [12, 0]);
});

test("uses parameterized query values for search terms and filters", () => {
  const queries = buildSearchQueries({
    type: "jobs",
    q: "developer' OR TRUE --",
    category: "Technology",
    location: "Kathmandu",
    employmentType: "Full-time",
    experience: "Mid-level",
    minSalary: 20000,
    maxSalary: 60000,
    page: 2,
    limit: 10,
  });

  assert.deepEqual(queries.count.values, [
    "developer' OR TRUE --",
    "Technology",
    "Kathmandu",
    "Full-time",
    "Mid-level",
    20000,
    60000,
  ]);
  assert.match(queries.count.text, /search_text ILIKE/);
  assert.match(queries.count.text, /replace\(replace\(replace\(\$1/);
  assert.match(queries.count.text, /salary_min <= \$7/);
  assert.deepEqual(queries.results.values, [...queries.count.values, 10, 10]);
  assert.match(queries.results.text, /LIMIT \$8 OFFSET \$9/);
});

test("selects only the requested fixed resource query", () => {
  const { count } = buildSearchQueries({
    ...baseFilters,
    type: "directory",
    category: "Hotel",
  });

  assert.match(count.text, /FROM directory_listings/);
  assert.doesNotMatch(count.text, /FROM job_posts|FROM articles|FROM marketplace_listings/);
  assert.deepEqual(count.values, ["Hotel"]);
});

test("public news search returns article images without exposing the author as a source", () => {
  const { count, results } = buildSearchQueries({
    ...baseFilters,
    type: "news",
  });

  assert.match(count.text, /NULL::text AS organization,\s+image_url/);
  assert.doesNotMatch(count.text, /author AS organization/);
  assert.match(results.text, /organization, image_url, price/);
});

test("news category chips include their equivalent editorial categories", () => {
  const { count } = buildSearchQueries({
    ...baseFilters,
    type: "news",
    category: "राजनीति तथा शासन",
  });

  assert.match(count.text, /lower\(category\) = ANY\(\$1\)/);
  assert.deepEqual(count.values, [["राजनीति तथा शासन", "राजनीति", "politics and governance", "politics"]]);
});

test("expired premium directory listings remain searchable as free listings", () => {
  const { count } = buildSearchQueries({
    ...baseFilters,
    type: "directory",
  });

  assert.match(count.text, /FROM directory_listings\s+WHERE status = 'published'/);
  assert.match(count.text, /ELSE '\[\]'::jsonb END/);
  assert.match(count.text, /ELSE '\{\}'::jsonb END/);
  assert.doesNotMatch(count.text, /WHERE status = 'published'\s+AND \(premium_expires_at IS NULL/);
});

test("filters jobs with an explicitly negotiable salary without adding unsafe SQL values", () => {
  const { count } = buildSearchQueries({
    ...baseFilters,
    type: "jobs",
    salary: "negotiable",
  });

  assert.match(count.text, /salary_negotiable = TRUE/);
  assert.deepEqual(count.values, []);
});
