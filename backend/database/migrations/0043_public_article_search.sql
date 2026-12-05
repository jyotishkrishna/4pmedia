-- Public news and business cards show only title, summary and category.
-- Search those same fields while retaining trigram-index support.
ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS public_search_text text GENERATED ALWAYS AS (
    coalesce(title::text, '') || ' ' ||
    coalesce(summary::text, '') || ' ' ||
    coalesce(category::text, '')
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_articles_public_search_trgm
  ON articles USING gin (public_search_text gin_trgm_ops);

ANALYZE articles;
