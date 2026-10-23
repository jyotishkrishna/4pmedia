ALTER TABLE ad_campaigns
  DROP CONSTRAINT ad_campaigns_ad_space_check;

UPDATE ad_campaigns
SET ad_space = CASE ad_space
  WHEN 'homepage_leaderboard' THEN 'homepage_main_banner'
  WHEN 'homepage_sidebar' THEN 'sidebar_standard_banner'
  WHEN 'article_inline' THEN 'in_content_ad'
  WHEN 'footer' THEN 'sticky_floating_ad'
  ELSE 'homepage_standard_banner'
END;

ALTER TABLE ad_campaigns
  ADD CONSTRAINT ad_campaigns_ad_space_check CHECK (ad_space IN (
    'top_header_banner', 'homepage_main_banner', 'homepage_standard_banner',
    'sidebar_premium_banner', 'sidebar_standard_banner', 'news_article_banner',
    'in_content_ad', 'sticky_floating_ad', 'popup_ad',
    'full_screen_interstitial', 'native_in_feed',
    'sponsored_business_article', 'featured_business_ad', 'category_sponsorship'
  )),
  DROP CONSTRAINT ad_campaigns_status_check,
  ADD CONSTRAINT ad_campaigns_status_check CHECK (status IN ('pending', 'active', 'inactive', 'rejected', 'expired')),
  ADD COLUMN advertiser_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN creative_type TEXT NOT NULL DEFAULT 'image'
    CHECK (creative_type IN ('image', 'gif', 'html5')),
  ADD COLUMN creative_url TEXT,
  ADD COLUMN cta_label VARCHAR(60),
  ADD COLUMN category VARCHAR(120),
  ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN payment_id UUID REFERENCES payment_transactions(id) ON DELETE SET NULL,
  ADD COLUMN quoted_amount NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (quoted_amount >= 0);

UPDATE ad_campaigns
SET approval_status = CASE
  WHEN status = 'rejected' THEN 'rejected'
  WHEN status = 'pending' THEN 'pending'
  ELSE 'approved'
END;

CREATE INDEX idx_ad_campaigns_advertiser_created
  ON ad_campaigns (advertiser_user_id, created_at DESC);
CREATE INDEX idx_ad_campaigns_placement_dates
  ON ad_campaigns (ad_space, start_date, end_date);

CREATE TABLE ad_spaces (
  placement_key TEXT PRIMARY KEY CHECK (placement_key IN (
    'top_header_banner', 'homepage_main_banner', 'homepage_standard_banner',
    'sidebar_premium_banner', 'sidebar_standard_banner', 'news_article_banner',
    'in_content_ad', 'sticky_floating_ad', 'popup_ad',
    'full_screen_interstitial', 'native_in_feed',
    'sponsored_business_article', 'featured_business_ad', 'category_sponsorship'
  )),
  label VARCHAR(120) NOT NULL,
  width_px SMALLINT,
  height_px SMALLINT,
  responsive BOOLEAN NOT NULL DEFAULT FALSE,
  daily_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (daily_price >= 0),
  cooldown_hours SMALLINT NOT NULL DEFAULT 0 CHECK (cooldown_hours BETWEEN 0 AND 8760),
  exclusive_booking BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO ad_spaces (placement_key, label, width_px, height_px, responsive) VALUES
  ('top_header_banner', 'Top Header Banner', 1200, 100, FALSE),
  ('homepage_main_banner', 'Homepage Main Banner', 970, 250, FALSE),
  ('homepage_standard_banner', 'Homepage Standard Banner', 970, 90, FALSE),
  ('sidebar_premium_banner', 'Sidebar Premium Banner', 300, 600, FALSE),
  ('sidebar_standard_banner', 'Sidebar Standard Banner', 300, 250, FALSE),
  ('news_article_banner', 'News Article Banner', 728, 90, FALSE),
  ('in_content_ad', 'In-Content / Mid-Article Ad', NULL, NULL, TRUE),
  ('sticky_floating_ad', 'Sticky / Floating Advertisement', NULL, NULL, TRUE),
  ('popup_ad', 'Popup Advertisement', NULL, NULL, TRUE),
  ('full_screen_interstitial', 'Full-Screen Interstitial Ad', NULL, NULL, TRUE),
  ('native_in_feed', 'Native / In-Feed Advertisement', NULL, NULL, TRUE),
  ('sponsored_business_article', 'Sponsored Business Article', NULL, NULL, TRUE),
  ('featured_business_ad', 'Featured Business Advertisement', NULL, NULL, TRUE),
  ('category_sponsorship', 'Category Sponsorship', NULL, NULL, TRUE);

UPDATE ad_spaces SET cooldown_hours = 168 WHERE placement_key = 'popup_ad';
UPDATE ad_spaces SET cooldown_hours = 24 WHERE placement_key = 'full_screen_interstitial';
UPDATE ad_spaces SET exclusive_booking = FALSE
WHERE placement_key IN (
  'in_content_ad', 'sticky_floating_ad', 'popup_ad',
  'full_screen_interstitial', 'native_in_feed', 'featured_business_ad'
);

CREATE TRIGGER trg_ad_spaces_updated_at
  BEFORE UPDATE ON ad_spaces
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE ad_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES ad_campaigns(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('impression', 'click')),
  placement_key TEXT NOT NULL REFERENCES ad_spaces(placement_key),
  page_path VARCHAR(300) NOT NULL DEFAULT '/',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ad_events_campaign_created
  ON ad_events (campaign_id, created_at DESC);
CREATE INDEX idx_ad_events_placement_created
  ON ad_events (placement_key, created_at DESC);

INSERT INTO permissions (key, label) VALUES
  ('ads.manage', 'Create and manage advertising campaigns, placements and pricing'),
  ('ads.view', 'View advertising campaigns and reports')
ON CONFLICT (key) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles CROSS JOIN permissions
WHERE roles.key IN ('super_admin', 'admin', 'advertising_manager')
  AND permissions.key IN ('ads.manage', 'ads.view')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles CROSS JOIN permissions
WHERE roles.key = 'finance_admin' AND permissions.key = 'ads.view'
ON CONFLICT (role_id, permission_id) DO NOTHING;
