-- 0036_commercial_fixes.sql
-- Indexes for hot commercial lookups that were sequential scans.

-- Ad click de-duplication: "has this browser clicked this campaign in the last
-- 30 minutes?" runs on every /ads/click redirect.
CREATE INDEX IF NOT EXISTS idx_ad_events_click_visitor
  ON ad_events (campaign_id, visitor_key, created_at DESC)
  WHERE event_type = 'click' AND visitor_key IS NOT NULL;

-- Payment settlement / checkout resolve the campaign by its payment
-- (activateAdCampaign, the admin ads list payment_status sub-select).
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_payment
  ON ad_campaigns (payment_id)
  WHERE payment_id IS NOT NULL;

-- Ad serving runs on every page view: only live, approved campaigns of one
-- placement are candidates.
CREATE INDEX IF NOT EXISTS idx_ad_campaigns_serving
  ON ad_campaigns (ad_space, impressions)
  WHERE status = 'active' AND approval_status = 'approved';

-- Premium activation / cancellation and the expiry sweep find the listing
-- payment of a subscription.
CREATE INDEX IF NOT EXISTS idx_payment_transactions_subscription
  ON payment_transactions (subscription_id, created_at)
  WHERE subscription_id IS NOT NULL;

-- Registration notifications carry the new user's email/phone; restrict the
-- ones created before this release to user administrators as well.
UPDATE notifications SET permission = 'users.manage'
WHERE type = 'registration' AND permission IS NULL;
