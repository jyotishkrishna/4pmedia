import test from "node:test";
import assert from "node:assert/strict";
import { claimNextNewIngestion } from "../src/db/newsPipeline.repo.js";

test("background ingestion claims only sources that permit automatic analysis", async () => {
  let captured;
  await claimNextNewIngestion({
    db: {
      async query(text, values) {
        captured = { text, values };
        return { rows: [] };
      },
    },
  });

  assert.match(captured.text, /news_source\.auto_analyze = TRUE/);
  assert.match(captured.text, /FOR UPDATE OF ingestion SKIP LOCKED/);
  assert.deepEqual(captured.values, undefined);
});
