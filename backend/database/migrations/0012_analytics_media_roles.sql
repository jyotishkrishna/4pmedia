CREATE TABLE analytics_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_id  UUID NOT NULL,
  event_type  TEXT NOT NULL CHECK (event_type IN (
    'page_view', 'link_click', 'news_click', 'business_profile_view',
    'job_application_click', 'buysell_enquiry_click', 'contact_call_click',
    'contact_whatsapp_click', 'website_click', 'ad_impression', 'ad_click',
    'premium_conversion'
  )),
  target_type TEXT NOT NULL DEFAULT 'other'
              CHECK (target_type IN ('news', 'business', 'job', 'marketplace', 'ad', 'premium', 'contact', 'website', 'other')),
  target_id   UUID,
  page_path   VARCHAR(300) NOT NULL DEFAULT '/',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_analytics_events_created_type
  ON analytics_events (created_at DESC, event_type);
CREATE INDEX idx_analytics_events_visitor_created
  ON analytics_events (visitor_id, created_at DESC);
CREATE INDEX idx_analytics_events_target
  ON analytics_events (target_type, target_id, created_at DESC);

INSERT INTO permissions (key, label) VALUES
  ('analytics.view', 'View analytics and download reports'),
  ('media.manage', 'Search, replace and delete media files'),
  ('premium.view', 'View premium subscriptions and expiry status');

INSERT INTO roles (key, label, description) VALUES
  ('admin', 'Admin', 'Manage platform modules without staff-role administration'),
  ('news_editor', 'News Editor', 'Create, review and publish news'),
  ('business_moderator', 'Business Moderator', 'Moderate business directory listings'),
  ('jobs_moderator', 'Jobs Moderator', 'Moderate job vacancies'),
  ('finance_admin', 'Finance/Admin', 'Manage payment records and premium subscriptions');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'super_admin'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'admin'
  AND permissions.key NOT IN ('users.manage', 'settings.manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'news_editor'
  AND permissions.key IN ('news.edit', 'news.review', 'news.publish');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'business_moderator'
  AND permissions.key IN ('directory.moderate', 'leads.manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'jobs_moderator'
  AND permissions.key IN ('jobs.moderate', 'leads.manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'finance_admin'
  AND permissions.key IN ('payments.view', 'payments.manage', 'premium.view', 'premium.manage', 'analytics.view');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'advertising_manager'
  AND permissions.key IN ('analytics.view', 'media.manage');
