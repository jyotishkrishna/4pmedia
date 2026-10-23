CREATE TABLE premium_subscriptions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_type     TEXT NOT NULL CHECK (customer_type IN ('business', 'employer', 'listing', 'other')),
  customer_name     VARCHAR(200) NOT NULL,
  customer_email    CITEXT,
  plan_name         VARCHAR(120) NOT NULL,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'active', 'expired', 'cancelled')),
  starts_at         TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ,
  renewal_period    TEXT NOT NULL DEFAULT 'monthly'
                    CHECK (renewal_period IN ('monthly', 'quarterly', 'yearly', 'custom')),
  auto_renew        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR starts_at IS NULL OR expires_at > starts_at)
);

CREATE TABLE payment_transactions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_ref       VARCHAR(100) UNIQUE NOT NULL,
  transaction_type TEXT NOT NULL DEFAULT 'payment'
                    CHECK (transaction_type IN ('payment', 'renewal', 'refund')),
  customer_name     VARCHAR(200) NOT NULL,
  customer_email    CITEXT,
  purpose           TEXT NOT NULL DEFAULT 'other'
                    CHECK (purpose IN ('premium', 'advertising', 'business', 'jobs', 'other')),
  subscription_id   UUID REFERENCES premium_subscriptions(id) ON DELETE SET NULL,
  amount            NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  currency          VARCHAR(3) NOT NULL DEFAULT 'NPR',
  gateway           TEXT NOT NULL DEFAULT 'manual'
                    CHECK (gateway IN ('manual', 'esewa', 'khalti', 'stripe', 'other')),
  gateway_reference TEXT UNIQUE,
  gateway_response  JSONB,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'success', 'failed', 'refunded')),
  invoice_number    VARCHAR(100) UNIQUE,
  refund_of         UUID REFERENCES payment_transactions(id) ON DELETE SET NULL,
  notes             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((transaction_type = 'refund' AND refund_of IS NOT NULL)
      OR (transaction_type <> 'refund' AND refund_of IS NULL))
);

CREATE TABLE payment_gateway_settings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider    TEXT NOT NULL UNIQUE
              CHECK (provider IN ('esewa', 'khalti', 'stripe', 'other')),
  environment TEXT NOT NULL DEFAULT 'test'
              CHECK (environment IN ('test', 'live')),
  public_key  TEXT,
  is_enabled  BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ad_campaigns (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             VARCHAR(240) NOT NULL,
  advertiser_name   VARCHAR(200) NOT NULL,
  advertiser_email  CITEXT,
  advertiser_phone  VARCHAR(30),
  ad_space          TEXT NOT NULL
                    CHECK (ad_space IN ('homepage_leaderboard', 'homepage_sidebar', 'article_inline', 'footer', 'other')),
  banner_url        TEXT,
  banner_file_id    UUID REFERENCES files(id) ON DELETE SET NULL,
  sponsored_content TEXT,
  sponsored_url     TEXT,
  start_date        DATE NOT NULL,
  end_date          DATE NOT NULL,
  status            TEXT NOT NULL DEFAULT 'inactive'
                    CHECK (status IN ('pending', 'active', 'inactive', 'rejected')),
  target_device     TEXT NOT NULL DEFAULT 'all'
                    CHECK (target_device IN ('all', 'desktop', 'mobile')),
  impressions       BIGINT NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  clicks            BIGINT NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX idx_premium_subscriptions_status_expiry
  ON premium_subscriptions (status, expires_at);
CREATE INDEX idx_payment_transactions_status_created
  ON payment_transactions (status, created_at DESC);
CREATE INDEX idx_ad_campaigns_status_dates
  ON ad_campaigns (status, start_date, end_date);

CREATE TRIGGER trg_premium_subscriptions_updated_at
  BEFORE UPDATE ON premium_subscriptions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payment_transactions_updated_at
  BEFORE UPDATE ON payment_transactions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payment_gateway_settings_updated_at
  BEFORE UPDATE ON payment_gateway_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_ad_campaigns_updated_at
  BEFORE UPDATE ON ad_campaigns
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (key, label) VALUES
  ('payments.manage', 'Create and manage payment records, refunds and receipts'),
  ('premium.manage', 'Manage premium subscriptions and renewals');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'super_admin'), id
FROM permissions
WHERE key IN ('payments.manage', 'premium.manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'advertising_manager'), id
FROM permissions
WHERE key = 'payments.manage';

INSERT INTO payment_gateway_settings (provider, environment, is_enabled)
VALUES ('esewa', 'test', FALSE), ('khalti', 'test', FALSE), ('stripe', 'test', FALSE);
