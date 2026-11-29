-- Run the active RSS/API sources once every hour.
UPDATE news_sources
SET fetch_interval_minutes = 60,
    is_active = TRUE,
    auto_analyze = TRUE,
    auto_publish = TRUE
WHERE source_type IN ('rss', 'api')
  AND url IN (
    'https://www.onlinekhabar.com/feed',
    'https://www.ratopati.com/feed',
    'https://nepalnews.com/feed/',
    'https://www.setopati.com/feed'
  );
