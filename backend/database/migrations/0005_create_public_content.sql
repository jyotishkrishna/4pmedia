-- Public content is searchable only after editorial/moderation approval.
CREATE TABLE articles (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_type TEXT NOT NULL CHECK (content_type IN ('news', 'business')),
  title        VARCHAR(300) NOT NULL,
  summary      TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL,
  category     VARCHAR(120) NOT NULL,
  author       VARCHAR(200),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('draft', 'pending', 'published', 'rejected')),
  published_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_articles_public_search ON articles (content_type, published_at DESC)
  WHERE status = 'published';

CREATE TABLE directory_listings (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name VARCHAR(240) NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  category     VARCHAR(120) NOT NULL,
  city         VARCHAR(120),
  province     VARCHAR(120),
  phone        VARCHAR(30),
  website      TEXT,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'published', 'rejected')),
  published_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_directory_public_category ON directory_listings (category, published_at DESC)
  WHERE status = 'published';

CREATE TABLE job_posts (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title            VARCHAR(240) NOT NULL,
  company_name     VARCHAR(240) NOT NULL,
  description      TEXT NOT NULL DEFAULT '',
  requirements     TEXT NOT NULL DEFAULT '',
  category         VARCHAR(120) NOT NULL,
  location         VARCHAR(160),
  employment_type  VARCHAR(60),
  experience_level VARCHAR(60),
  salary_min       NUMERIC(12, 2),
  salary_max       NUMERIC(12, 2),
  application_url  TEXT,
  closes_at        DATE,
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'published', 'rejected', 'closed')),
  published_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (salary_min IS NULL OR salary_min >= 0),
  CHECK (salary_max IS NULL OR salary_max >= 0),
  CHECK (salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max)
);
CREATE INDEX idx_job_posts_public_category ON job_posts (category, published_at DESC)
  WHERE status = 'published';

CREATE TABLE marketplace_listings (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title        VARCHAR(240) NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  category     VARCHAR(120) NOT NULL,
  condition    VARCHAR(80),
  price        NUMERIC(12, 2),
  location     VARCHAR(160),
  seller_name  VARCHAR(200) NOT NULL,
  seller_phone VARCHAR(30),
  expires_at   DATE,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'published', 'rejected', 'sold')),
  published_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (price IS NULL OR price >= 0)
);
CREATE INDEX idx_marketplace_public_category ON marketplace_listings (category, published_at DESC)
  WHERE status = 'published';

CREATE TRIGGER trg_articles_updated_at
  BEFORE UPDATE ON articles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_directory_listings_updated_at
  BEFORE UPDATE ON directory_listings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_job_posts_updated_at
  BEFORE UPDATE ON job_posts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_marketplace_listings_updated_at
  BEFORE UPDATE ON marketplace_listings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
