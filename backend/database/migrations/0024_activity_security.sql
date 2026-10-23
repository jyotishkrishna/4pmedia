CREATE TABLE activity_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_name  VARCHAR(200),
  action      VARCHAR(80) NOT NULL,
  entity_type VARCHAR(60),
  entity_id   UUID,
  summary     TEXT,
  details     JSONB,
  ip_address  INET,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_activity_log_actor_created
  ON activity_log (actor_id, created_at DESC);
CREATE INDEX idx_activity_log_action_created
  ON activity_log (action, created_at DESC);
CREATE INDEX idx_activity_log_entity
  ON activity_log (entity_type, entity_id, created_at DESC);
CREATE INDEX idx_activity_log_created
  ON activity_log (created_at DESC);

CREATE TABLE login_history (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  email       CITEXT,
  status      TEXT NOT NULL CHECK (status IN ('success', 'failed')),
  failure_reason VARCHAR(200),
  ip_address  INET,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_login_history_user_created
  ON login_history (user_id, created_at DESC);
CREATE INDEX idx_login_history_status_created
  ON login_history (status, created_at DESC);
CREATE INDEX idx_login_history_created
  ON login_history (created_at DESC);

INSERT INTO permissions (key, label) VALUES
  ('security.manage', 'View activity log, login history, sessions and backups');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles CROSS JOIN permissions
WHERE roles.key IN ('super_admin', 'admin')
  AND permissions.key = 'security.manage'
ON CONFLICT (role_id, permission_id) DO NOTHING;
