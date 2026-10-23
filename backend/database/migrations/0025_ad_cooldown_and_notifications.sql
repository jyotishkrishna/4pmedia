-- 0025_ad_cooldown_and_notifications.sql
-- Server-side cooldown enforcement for popup / interstitial ads, plus an
-- advertising notification type for staff review alerts.

-- Anonymous, cookie-derived visitor identifier (never a raw IP or user agent).
ALTER TABLE ad_events
  ADD COLUMN IF NOT EXISTS visitor_key VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_ad_events_placement_visitor
  ON ad_events (placement_key, visitor_key, created_at DESC);

-- Staff in-dashboard notification type for new / updated ad campaigns.
ALTER TABLE notifications
  DROP CONSTRAINT notifications_type_check,
  ADD CONSTRAINT notifications_type_check CHECK (type IN (
    'job_application', 'buy_request', 'business_enquiry',
    'contact', 'research', 'status_change',
    'registration', 'listing', 'payment', 'advertising'
  ));
