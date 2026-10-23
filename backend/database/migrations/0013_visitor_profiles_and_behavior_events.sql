ALTER TABLE analytics_events
  DROP CONSTRAINT analytics_events_event_type_check;

ALTER TABLE analytics_events
  ADD CONSTRAINT analytics_events_event_type_check
  CHECK (event_type IN (
    'page_view', 'click', 'scroll_50', 'link_click', 'news_click', 'business_profile_view',
    'job_application_click', 'buysell_enquiry_click', 'contact_call_click',
    'contact_whatsapp_click', 'website_click', 'ad_impression', 'ad_click',
    'premium_conversion'
  ));

CREATE TABLE visitor_profiles (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id                 UUID,
  name                       VARCHAR(200) NOT NULL,
  email                      CITEXT NOT NULL,
  phone                      VARCHAR(20) NOT NULL,
  interest                   TEXT NOT NULL
                             CHECK (interest IN ('news', 'business', 'research', 'jobs', 'marketplace', 'digital_media', 'other')),
  behavior_tracking_consent  BOOLEAN NOT NULL DEFAULT FALSE,
  consented_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (NOT behavior_tracking_consent OR visitor_id IS NOT NULL)
);

CREATE UNIQUE INDEX idx_visitor_profiles_visitor_id
  ON visitor_profiles (visitor_id)
  WHERE visitor_id IS NOT NULL;
CREATE INDEX idx_visitor_profiles_created
  ON visitor_profiles (created_at DESC);

CREATE TRIGGER trg_visitor_profiles_updated_at
  BEFORE UPDATE ON visitor_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
