-- Seed public Nepali RSS sources for the AI News Desk.
-- Collection and AI analysis run automatically; auto-publish remains disabled so
-- editors retain final approval over every public article.

INSERT INTO news_sources
  (name, source_type, url, category_hint, language,
   fetch_interval_minutes, is_active, auto_analyze, auto_publish)
SELECT 'OnlineKhabar', 'rss', 'https://www.onlinekhabar.com/feed',
       'समाचार', 'ne', 30, TRUE, TRUE, FALSE
WHERE NOT EXISTS (
  SELECT 1 FROM news_sources WHERE url = 'https://www.onlinekhabar.com/feed'
);

INSERT INTO news_sources
  (name, source_type, url, category_hint, language,
   fetch_interval_minutes, is_active, auto_analyze, auto_publish)
SELECT 'Ratopati', 'rss', 'https://www.ratopati.com/feed',
       'समाचार', 'ne', 30, TRUE, TRUE, FALSE
WHERE NOT EXISTS (
  SELECT 1 FROM news_sources WHERE url = 'https://www.ratopati.com/feed'
);

INSERT INTO news_sources
  (name, source_type, url, category_hint, language,
   fetch_interval_minutes, is_active, auto_analyze, auto_publish)
SELECT 'Nepal News', 'rss', 'https://nepalnews.com/feed/',
       'समाचार', 'ne', 30, TRUE, TRUE, FALSE
WHERE NOT EXISTS (
  SELECT 1 FROM news_sources WHERE url = 'https://nepalnews.com/feed/'
);
