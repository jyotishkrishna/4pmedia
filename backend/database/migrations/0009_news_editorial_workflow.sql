ALTER TABLE articles
  DROP CONSTRAINT articles_status_check,
  ADD CONSTRAINT articles_status_check
    CHECK (status IN ('draft', 'pending', 'published', 'rejected', 'scheduled')),
  ADD COLUMN source VARCHAR(300),
  ADD COLUMN image_url TEXT,
  ADD COLUMN video_url TEXT,
  ADD COLUMN seo_title VARCHAR(300),
  ADD COLUMN seo_description TEXT,
  ADD COLUMN is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN is_breaking BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN editorial_track TEXT NOT NULL DEFAULT 'latest'
    CHECK (editorial_track IN ('latest', 'popular', 'trending')),
  ADD COLUMN scheduled_at TIMESTAMPTZ,
  ADD COLUMN ai_generated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN ai_review_status TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (ai_review_status IN ('unreviewed', 'approved', 'needs_revision'));

CREATE INDEX idx_articles_scheduled
  ON articles (scheduled_at)
  WHERE status = 'scheduled';
