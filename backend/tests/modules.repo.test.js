import test from "node:test";
import assert from "node:assert/strict";
import { buildPublicFilterOptions } from "../src/db/modules.repo.js";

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
