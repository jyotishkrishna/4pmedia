import test from "node:test";
import assert from "node:assert/strict";
import { publishScheduledArticles } from "../src/services/scheduledPublishing.service.js";

test("scheduled publishing requires active categories for news articles", async () => {
  let statement;
  const count = await publishScheduledArticles({
    db: {
      async query(text) {
        statement = text;
        return { rowCount: 0 };
      },
    },
  });

  assert.equal(count, 0);
  assert.match(statement, /articles\.content_type <> 'news'/);
  assert.match(statement, /category\.is_active = TRUE/);
});
