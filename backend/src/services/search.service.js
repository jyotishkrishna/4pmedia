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

/**
 * One public news story by id. Only published news whose publication time has
 * been reached is returned; drafts, scheduled, rejected and business articles
 * resolve to null so the controller answers 404 without revealing they exist.
 */
export const publishedNewsQuery = `
  SELECT articles.id, articles.title, articles.summary, articles.body, articles.category,
         articles.image_url,
         COALESCE(NULLIF(ingestion.source_name, ''), articles.source) AS source_name,
         CASE WHEN ingestion.source_url ~* '^https?://' THEN ingestion.source_url END AS source_url,
         articles.published_at
  FROM articles
  LEFT JOIN LATERAL (
    SELECT news_ingestions.source_name, news_ingestions.source_url
    FROM news_ingestions
    WHERE news_ingestions.article_id = articles.id
    ORDER BY news_ingestions.created_at DESC
    LIMIT 1
  ) AS ingestion ON TRUE
  WHERE articles.id = $1
    AND articles.content_type = 'news'
    AND articles.status = 'published'
    AND (articles.published_at IS NULL OR articles.published_at <= now())
    AND (articles.scheduled_at IS NULL OR articles.scheduled_at <= now())`;

export async function getPublishedNews(id) {
  const { rows } = await query(publishedNewsQuery, [id]);
  return rows[0] || null;
}
