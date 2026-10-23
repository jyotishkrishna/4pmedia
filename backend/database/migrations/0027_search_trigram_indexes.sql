-- 0027_search_trigram_indexes.sql
-- The public search filters with a case-insensitive substring match on a
-- concatenated "search_text" per resource. That predicate (previously
-- strpos(lower(...), lower(...))) could not use any index, so every search was
-- a sequential scan + a second full scan for COUNT(*). At scale this is the
-- first thing to fall over.
--
-- Fix: materialise the concatenated text as a STORED generated column and add a
-- pg_trgm GIN index so `search_text ILIKE '%term%'` becomes an index scan.
-- Note: concat_ws() is STABLE, not IMMUTABLE, so it cannot back a generated
-- column; plain `||` with coalesce()/::text is immutable and gives identical
-- text (concat_ws only differs by skipping NULLs, which coalesce(...) covers).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS (
    coalesce(title::text, '') || ' ' || coalesce(summary::text, '') || ' ' ||
    coalesce(body::text, '') || ' ' || coalesce(category::text, '') || ' ' ||
    coalesce(author::text, '')
  ) STORED;

ALTER TABLE directory_listings
  ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS (
    coalesce(business_name::text, '') || ' ' || coalesce(description::text, '') || ' ' ||
    coalesce(category::text, '') || ' ' || coalesce(city::text, '') || ' ' ||
    coalesce(province::text, '')
  ) STORED;

ALTER TABLE job_posts
  ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS (
    coalesce(title::text, '') || ' ' || coalesce(description::text, '') || ' ' ||
    coalesce(requirements::text, '') || ' ' || coalesce(education::text, '') || ' ' ||
    coalesce(salary_text::text, '') || ' ' || coalesce(category::text, '') || ' ' ||
    coalesce(location::text, '') || ' ' || coalesce(company_name::text, '') || ' ' ||
    coalesce(employment_type::text, '') || ' ' || coalesce(experience_level::text, '')
  ) STORED;

ALTER TABLE marketplace_listings
  ADD COLUMN IF NOT EXISTS search_text text GENERATED ALWAYS AS (
    coalesce(title::text, '') || ' ' || coalesce(description::text, '') || ' ' ||
    coalesce(category::text, '') || ' ' || coalesce(location::text, '') || ' ' ||
    coalesce(seller_name::text, '')
  ) STORED;

CREATE INDEX IF NOT EXISTS idx_articles_search_trgm ON articles USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_directory_listings_search_trgm ON directory_listings USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_job_posts_search_trgm ON job_posts USING gin (search_text gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_search_trgm ON marketplace_listings USING gin (search_text gin_trgm_ops);

ANALYZE articles;
ANALYZE directory_listings;
ANALYZE job_posts;
ANALYZE marketplace_listings;
