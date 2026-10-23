-- 0002_create_roles_permissions.sql
-- Staff roles per the approved plan (§5-6 of 4P_UNIFIED_SYSTEM_PLAN.md):
-- super_admin, editor, research_editor, directory_manager, jobs_manager, advertising_manager.
-- Business/public accounts don't use this table — their access is scoped to their
-- own records (see later module migrations), not role permissions.

CREATE TABLE roles (
  id            SMALLSERIAL PRIMARY KEY,
  key           VARCHAR(40) UNIQUE NOT NULL,   -- e.g. 'super_admin'
  label         VARCHAR(100) NOT NULL,         -- e.g. 'Super Admin'
  description   TEXT
);

CREATE TABLE permissions (
  id      SMALLSERIAL PRIMARY KEY,
  key     VARCHAR(60) UNIQUE NOT NULL,          -- e.g. 'news.review'
  label   VARCHAR(150) NOT NULL
);

CREATE TABLE role_permissions (
  role_id       SMALLINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id SMALLINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- A staff user can hold more than one role (e.g. Editor who is also Research Editor).
CREATE TABLE user_roles (
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id  SMALLINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

INSERT INTO roles (key, label, description) VALUES
  ('super_admin',         'Super Admin',         'Full access to every module and setting'),
  ('editor',              'Editor',              'News, AI News Desk review queue, Business Stories'),
  ('research_editor',     'Research Editor',     'Research module and research leads'),
  ('directory_manager',   'Directory Manager',   'Business Directory approvals and verification'),
  ('jobs_manager',        'Jobs Manager',        'Job/vacancy approvals and employer accounts'),
  ('advertising_manager', 'Advertising Manager', 'Ad campaign approvals, rate card, ad analytics');

INSERT INTO permissions (key, label) VALUES
  ('news.edit',         'Create/edit news articles'),
  ('news.review',       'Approve/reject AI drafts in the Editor Review Queue'),
  ('news.publish',      'Publish/unpublish news articles'),
  ('sources.manage',    'Manage News Pipeline sources'),
  ('directory.moderate','Approve/reject Business Directory listings'),
  ('jobs.moderate',     'Approve/reject job vacancies'),
  ('buysell.moderate',  'Approve/reject Buy & Sell listings, act on reports'),
  ('ads.manage',        'Create/approve/manage advertising campaigns'),
  ('payments.view',     'View transactions and payment status'),
  ('users.manage',      'Manage staff users and role assignments'),
  ('settings.manage',   'Manage site-wide settings');

-- Super Admin gets every permission.
INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'super_admin'), id FROM permissions;

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'editor'), id FROM permissions
WHERE key IN ('news.edit', 'news.review', 'news.publish');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'research_editor'), id FROM permissions
WHERE key IN ('news.edit'); -- research content reuses the news.edit gate for now

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'directory_manager'), id FROM permissions
WHERE key IN ('directory.moderate');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'jobs_manager'), id FROM permissions
WHERE key IN ('jobs.moderate');

INSERT INTO role_permissions (role_id, permission_id)
SELECT (SELECT id FROM roles WHERE key = 'advertising_manager'), id FROM permissions
WHERE key IN ('ads.manage', 'payments.view');
