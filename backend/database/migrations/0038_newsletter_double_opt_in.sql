-- Newsletter double opt-in. A subscribe request now stores only the SHA-256
-- hash of a one-time confirmation token (never the raw token) with a 48h
-- expiry; the address counts as a recipient only after the emailed link is
-- opened (confirmed_at set). Everyone already on the list is grandfathered in
-- as confirmed.
ALTER TABLE newsletter_subscribers
  ADD COLUMN IF NOT EXISTS confirmation_token_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS confirmation_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

UPDATE newsletter_subscribers
SET confirmed_at = COALESCE(subscribed_at, created_at)
WHERE confirmed_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_subscribers_token
  ON newsletter_subscribers (confirmation_token_hash)
  WHERE confirmation_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_newsletter_subscribers_confirmed
  ON newsletter_subscribers (is_subscribed, confirmed_at, created_at DESC);

-- Public news article pages and search results look up the ingestion a story
-- came from (source name/URL) by article_id.
CREATE INDEX IF NOT EXISTS idx_news_ingestions_article
  ON news_ingestions (article_id)
  WHERE article_id IS NOT NULL;
