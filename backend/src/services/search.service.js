import { query } from "../config/db.js";
import { buildSearchQueries } from "../search/searchQueries.js";

export async function searchContent(filters) {
  const statements = buildSearchQueries(filters);
  const [countResult, resultsResult] = await Promise.all([
    query(statements.count.text, statements.count.values),
    query(statements.results.text, statements.results.values),
  ]);
  const total = countResult.rows[0].total;

  return {
    items: resultsResult.rows,
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      pages: Math.ceil(total / filters.limit),
    },
  };
}
