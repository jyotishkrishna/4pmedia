import { query } from "../config/db.js";

export async function publishScheduledArticles() {
  const result = await query(
    `UPDATE articles
     SET status = 'published',
         published_at = scheduled_at,
         scheduled_at = NULL
     WHERE content_type = 'news'
       AND status = 'scheduled'
       AND scheduled_at <= now()
     RETURNING id`,
  );
  return result.rowCount;
}
