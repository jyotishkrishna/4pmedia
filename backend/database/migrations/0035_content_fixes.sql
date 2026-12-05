-- 0035_content_fixes.sql
-- Indexes backing the staff content/media list endpoints, which filter by
-- status (and article content_type) and page by created_at DESC. Without them
-- every admin list/overview count is a sequential scan + sort.

CREATE INDEX IF NOT EXISTS idx_articles_type_status_created
  ON articles (content_type, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_directory_listings_status_created
  ON directory_listings (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_job_posts_status_created
  ON job_posts (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_marketplace_listings_status_created
  ON marketplace_listings (status, created_at DESC);

-- Admin directory list resolves each listing's latest payment with
-- LATERAL (... WHERE directory_listing_id = ? ORDER BY created_at DESC LIMIT 1).
CREATE INDEX IF NOT EXISTS idx_payment_transactions_listing_created
  ON payment_transactions (directory_listing_id, created_at DESC);

-- Media library: newest-first paging, optionally filtered by module.
CREATE INDEX IF NOT EXISTS idx_files_module_created
  ON files (module, created_at DESC);
