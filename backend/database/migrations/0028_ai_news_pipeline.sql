-- 0028_ai_news_pipeline.sql
-- AI News Desk: RSS / API / Webhook collection, duplicate removal, AI analysis
-- (Nepali summary / rewrite, headline, category, tags) and the editorial review
-- queue that feeds approved drafts into the existing `articles` table.
--
-- Pipeline:
--   Sources -> RSS/API/Webhook -> news_ingestions staging -> dedupe -> AI analysis
--           -> Editor review -> articles (draft / pending / published)

-- Tags travel with an article from the AI pipeline and can also be edited by hand.
ALTER TABLE articles
  ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}';

-- Inbound news feeds. `rss` and `api` are polled by the backend; `webhook`
-- sources receive pushes on a secret token instead.
CREATE TABLE news_sources (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  VARCHAR(200) NOT NULL,
  source_type           TEXT NOT NULL CHECK (source_type IN ('rss', 'api', 'webhook')),
  url                   TEXT,
  category_hint         VARCHAR(120),
  language              VARCHAR(20) NOT NULL DEFAULT 'ne',
  fetch_interval_minutes INTEGER NOT NULL DEFAULT 30
                        CHECK (fetch_interval_minutes BETWEEN 5 AND 1440),
  webhook_token         VARCHAR(80) UNIQUE,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  auto_analyze          BOOLEAN NOT NULL DEFAULT TRUE,
  auto_publish          BOOLEAN NOT NULL DEFAULT FALSE,
  last_fetched_at       TIMESTAMPTZ,
  last_status           VARCHAR(300),
  last_error            TEXT,
  created_by            UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (source_type = 'webhook' OR (url IS NOT NULL AND length(trim(url)) > 0))
);

-- Staging rows: one collected item before/after AI analysis. `content_hash`
-- enforces per-item deduplication; `title_hash` lets the collector flag the
-- same story syndicated across different feeds as a duplicate.
CREATE TABLE news_ingestions (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id          UUID REFERENCES news_sources(id) ON DELETE SET NULL,
  source_name        VARCHAR(200),
  source_url         TEXT,
  external_id        VARCHAR(500),
  original_title     TEXT,
  original_content   TEXT,
  original_language  VARCHAR(20),
  image_url          TEXT,
  ingest_method      TEXT NOT NULL DEFAULT 'rss'
                     CHECK (ingest_method IN ('rss', 'api', 'webhook', 'manual')),
  content_hash       CHAR(64) NOT NULL UNIQUE,
  title_hash         CHAR(64),
  status             TEXT NOT NULL DEFAULT 'new'
                     CHECK (status IN ('new', 'analyzing', 'analyzed', 'failed',
                                       'duplicate', 'converted', 'rejected')),
  ai_title           TEXT,
  ai_summary         TEXT,
  ai_body            TEXT,
  ai_category        VARCHAR(120),
  ai_tags            TEXT[] NOT NULL DEFAULT '{}',
  ai_seo_title       VARCHAR(300),
  ai_seo_description TEXT,
  ai_language        VARCHAR(20),
  ai_provider        VARCHAR(60),
  ai_model           VARCHAR(120),
  ai_confidence      NUMERIC(5, 4),
  ai_notes           TEXT,
  ai_review_status   TEXT NOT NULL DEFAULT 'unreviewed'
                     CHECK (ai_review_status IN ('unreviewed', 'approved', 'needs_revision')),
  article_id         UUID REFERENCES articles(id) ON DELETE SET NULL,
  error              TEXT,
  ingested_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  analyzed_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_news_sources_active
  ON news_sources (is_active, source_type);
CREATE INDEX idx_news_ingestions_status_created
  ON news_ingestions (status, created_at DESC);
CREATE INDEX idx_news_ingestions_title_hash
  ON news_ingestions (title_hash)
  WHERE title_hash IS NOT NULL;
CREATE INDEX idx_news_ingestions_source
  ON news_ingestions (source_id, created_at DESC);

CREATE TRIGGER trg_news_sources_updated_at
  BEFORE UPDATE ON news_sources
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_news_ingestions_updated_at
  BEFORE UPDATE ON news_ingestions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Staff in-dashboard notification type for pipeline collection/analysis alerts.
ALTER TABLE notifications
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN (
    'job_application', 'buy_request', 'business_enquiry',
    'contact', 'research', 'status_change',
    'registration', 'listing', 'payment', 'advertising', 'news_pipeline'
  ));

-- `sources.manage` already exists (0002) but was only granted to super admins.
-- Editors and news editors own the pipeline, so grant it to them as well.
INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles CROSS JOIN permissions
WHERE roles.key IN ('super_admin', 'admin', 'editor', 'news_editor')
  AND permissions.key = 'sources.manage'
ON CONFLICT (role_id, permission_id) DO NOTHING;
