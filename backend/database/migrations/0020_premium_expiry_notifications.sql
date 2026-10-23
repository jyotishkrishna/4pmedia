CREATE TABLE premium_expiry_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES directory_listings(id) ON DELETE CASCADE,
  subscription_id UUID REFERENCES premium_subscriptions(id) ON DELETE SET NULL,
  notification_type TEXT NOT NULL
    CHECK (notification_type IN ('30_day', '7_day', '1_day', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  recipient_email CITEXT,
  recipient_name VARCHAR(200) NOT NULL,
  email_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (email_status IN ('pending', 'sending', 'sent', 'failed', 'unavailable', 'cancelled')),
  email_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (email_attempts >= 0),
  email_error TEXT,
  email_sent_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (listing_id, notification_type, expires_at)
);

CREATE INDEX idx_premium_expiry_notifications_queue
  ON premium_expiry_notifications (email_status, next_attempt_at, created_at);
CREATE INDEX idx_premium_expiry_notifications_listing
  ON premium_expiry_notifications (listing_id, expires_at DESC);

CREATE TRIGGER trg_premium_expiry_notifications_updated_at
  BEFORE UPDATE ON premium_expiry_notifications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
