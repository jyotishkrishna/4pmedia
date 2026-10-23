CREATE TABLE research_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           VARCHAR(200) NOT NULL,
  organization   VARCHAR(240),
  email          CITEXT NOT NULL,
  phone          VARCHAR(20) NOT NULL,
  research_type  VARCHAR(100) NOT NULL,
  target_audience TEXT,
  geography      VARCHAR(200),
  sample_size    INTEGER,
  deadline       DATE,
  budget_range   VARCHAR(100),
  description    TEXT,
  status         TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'in_progress', 'completed', 'rejected')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (sample_size IS NULL OR sample_size > 0)
);

CREATE TABLE contact_messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name         VARCHAR(200) NOT NULL,
  organization VARCHAR(240),
  phone        VARCHAR(20) NOT NULL,
  email        CITEXT NOT NULL,
  subject      VARCHAR(100) NOT NULL,
  message      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'in_progress', 'resolved', 'rejected')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE newsletter_subscribers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name           VARCHAR(200),
  email          CITEXT UNIQUE NOT NULL,
  is_subscribed  BOOLEAN NOT NULL DEFAULT TRUE,
  subscribed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  unsubscribed_at TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_research_requests_status_created
  ON research_requests (status, created_at DESC);
CREATE INDEX idx_contact_messages_status_created
  ON contact_messages (status, created_at DESC);
CREATE INDEX idx_newsletter_subscribers_active
  ON newsletter_subscribers (is_subscribed, created_at DESC);

CREATE TRIGGER trg_research_requests_updated_at
  BEFORE UPDATE ON research_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_contact_messages_updated_at
  BEFORE UPDATE ON contact_messages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_newsletter_subscribers_updated_at
  BEFORE UPDATE ON newsletter_subscribers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (key, label) VALUES
  ('research.manage', 'Manage research requests'),
  ('leads.manage', 'Manage contact messages and leads'),
  ('newsletter.manage', 'Manage newsletter subscribers');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'super_admin'), id
FROM permissions
WHERE key IN ('research.manage', 'leads.manage', 'newsletter.manage');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'research_editor'), id
FROM permissions
WHERE key = 'research.manage';

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key IN ('editor', 'directory_manager', 'jobs_manager')
  AND permissions.key = 'leads.manage';
