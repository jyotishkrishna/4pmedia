-- Enable automatic editorial publication for seeded public RSS sources.
-- Collected items are still AI-rewritten, deduplicated, categorized and source-attributed.
UPDATE news_sources
SET auto_analyze = TRUE,
    auto_publish = TRUE,
    is_active = TRUE
WHERE source_type IN ('rss', 'api')
  AND url IN (
    'https://www.onlinekhabar.com/feed',
    'https://www.ratopati.com/feed',
    'https://nepalnews.com/feed/'
  );

INSERT INTO news_sources
  (name, source_type, url, category_hint, language,
   fetch_interval_minutes, is_active, auto_analyze, auto_publish)
SELECT 'Setopati', 'rss', 'https://www.setopati.com/feed',
       'समाचार', 'ne', 30, TRUE, TRUE, TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM news_sources WHERE url = 'https://www.setopati.com/feed'
);
