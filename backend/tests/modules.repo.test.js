import test from "node:test";
import assert from "node:assert/strict";
import {
  buildPublicFilterOptions,
  deactivateOwnerListing,
  getJob,
  saveJob,
} from "../src/db/modules.repo.js";

test("public filter options group directory, job, and marketplace values", () => {
  const options = buildPublicFilterOptions(
    [
      { option_type: "category", value: "Food" },
      { option_type: "province", value: "Bagmati" },
    ],
    [
      { option_type: "category", value: "Media" },
      { option_type: "location", value: "Kathmandu" },
      { option_type: "experience", value: "1-3 years" },
      { option_type: "employmentType", value: "Full-time" },
    ],
    [
      { option_type: "category", value: "Electronics" },
      { option_type: "location", value: "Pokhara" },
    ],
  );

  assert.deepEqual(options, {
    directoryCategories: ["Food"],
    directoryProvinces: ["Bagmati"],
    jobCategories: ["Media"],
    jobLocations: ["Kathmandu"],
    jobExperienceLevels: ["1-3 years"],
    jobEmploymentTypes: ["Full-time"],
    marketplaceCategories: ["Electronics"],
    marketplaceLocations: ["Pokhara"],
  });
});

test("job details and saved jobs exclude jobs past their closing date", async () => {
  const statements = [];
  const db = {
    async query(text) {
      statements.push(text);
      return { rows: [] };
    },
  };
  await getJob("job-id", { db });
  await saveJob("user-id", "job-id", { db });

  assert.equal(statements.length, 2);
  for (const statement of statements) {
    assert.match(statement, /closes_at IS NULL OR closes_at >= CURRENT_DATE/);
  }
});

test("owner deactivation removes a published listing from public status without marking it rejected", async () => {
  let statement;
  await deactivateOwnerListing("owner-id", "listing-id", {
    db: {
      async query(text) {
        statement = text;
        return { rows: [{ id: "listing-id" }] };
      },
    },
  });

  assert.match(statement, /THEN 'pending' ELSE status END/);
  assert.match(statement, /status IN \('published', 'pending'\)/);
  assert.doesNotMatch(statement, /SET status = 'rejected'/);
});
