ALTER TABLE directory_listings
  ADD COLUMN tagline VARCHAR(240),
  ADD COLUMN registration_number VARCHAR(100),
  ADD COLUMN established_year SMALLINT CHECK (established_year IS NULL OR established_year BETWEEN 1800 AND 2200),
  ADD COLUMN secondary_phone VARCHAR(30),
  ADD COLUMN physical_address TEXT,
  ADD COLUMN working_hours TEXT,
  ADD COLUMN highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN logo_url TEXT,
  ADD COLUMN cover_image_url TEXT,
  ADD COLUMN gallery_images JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN promotional_video_url TEXT,
  ADD COLUMN products_services JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN social_links JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN premium_expires_at TIMESTAMPTZ,
  ADD COLUMN profile_views INTEGER NOT NULL DEFAULT 0 CHECK (profile_views >= 0),
  ADD COLUMN enquiry_count INTEGER NOT NULL DEFAULT 0 CHECK (enquiry_count >= 0);

ALTER TABLE payment_transactions
  ADD COLUMN directory_listing_id UUID REFERENCES directory_listings(id) ON DELETE SET NULL;

CREATE INDEX idx_directory_public_featured
  ON directory_listings (is_featured DESC, published_at DESC)
  WHERE status = 'published';
CREATE INDEX idx_directory_premium_expiry
  ON directory_listings (premium_expires_at)
  WHERE is_featured = TRUE;
CREATE INDEX idx_payment_directory_listing
  ON payment_transactions (directory_listing_id)
  WHERE directory_listing_id IS NOT NULL;

CREATE TABLE directory_enquiries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id  UUID NOT NULL REFERENCES directory_listings(id) ON DELETE CASCADE,
  name        VARCHAR(200) NOT NULL,
  email       CITEXT NOT NULL,
  phone       VARCHAR(30) NOT NULL,
  message     TEXT NOT NULL,
  consent     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_directory_enquiries_listing_created
  ON directory_enquiries (listing_id, created_at DESC);
