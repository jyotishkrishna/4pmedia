-- Unified Applications & Enquiries: job applications, buy requests,
-- status + reference tracking for every enquiry type, and staff notifications.

CREATE TABLE job_applications (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code    VARCHAR(20) NOT NULL UNIQUE,
  job_id            UUID REFERENCES job_posts(id) ON DELETE SET NULL,
  job_title         VARCHAR(240) NOT NULL,
  company_name      VARCHAR(240) NOT NULL,
  name              VARCHAR(200) NOT NULL,
  email             CITEXT NOT NULL,
  phone             VARCHAR(30) NOT NULL,
  cover_letter      TEXT,
  experience_level  VARCHAR(60),
  education         VARCHAR(200),
  cv_file_id        UUID REFERENCES files(id) ON DELETE SET NULL,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'in_progress', 'resolved', 'rejected')),
  assigned_staff_id UUID REFERENCES users(id) ON DELETE SET NULL,
  follow_up_at      DATE,
  internal_notes    TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE buy_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code    VARCHAR(20) NOT NULL UNIQUE,
  listing_id        UUID REFERENCES marketplace_listings(id) ON DELETE SET NULL,
  listing_title     VARCHAR(240) NOT NULL,
  name              VARCHAR(200) NOT NULL,
  email             CITEXT NOT NULL,
  phone             VARCHAR(30) NOT NULL,
  quantity          INTEGER CHECK (quantity IS NULL OR quantity > 0),
  message           TEXT,
  status            TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'in_progress', 'resolved', 'rejected')),
  assigned_staff_id UUID REFERENCES users(id) ON DELETE SET NULL,
  follow_up_at      DATE,
  internal_notes    TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Business enquiries finally get status, reference codes and follow-up fields.
ALTER TABLE directory_enquiries
  ADD COLUMN status            TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'resolved', 'rejected')),
  ADD COLUMN reference_code    VARCHAR(20),
  ADD COLUMN assigned_staff_id UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN follow_up_at      DATE,
  ADD COLUMN internal_notes    TEXT,
  ADD COLUMN updated_at        TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE directory_enquiries
SET reference_code = 'DIR-' || upper(substr(md5(random()::text || id::text), 1, 8));
ALTER TABLE directory_enquiries ALTER COLUMN reference_code SET NOT NULL;
ALTER TABLE directory_enquiries ADD CONSTRAINT directory_enquiries_reference_code_key UNIQUE (reference_code);

-- Existing contact / research requests become trackable by reference code.
ALTER TABLE contact_messages ADD COLUMN reference_code VARCHAR(20);
UPDATE contact_messages
SET reference_code = 'CON-' || upper(substr(md5(random()::text || id::text), 1, 8));
ALTER TABLE contact_messages ALTER COLUMN reference_code SET NOT NULL;
ALTER TABLE contact_messages ADD CONSTRAINT contact_messages_reference_code_key UNIQUE (reference_code);

ALTER TABLE research_requests ADD COLUMN reference_code VARCHAR(20);
UPDATE research_requests
SET reference_code = 'RES-' || upper(substr(md5(random()::text || id::text), 1, 8));
ALTER TABLE research_requests ALTER COLUMN reference_code SET NOT NULL;
ALTER TABLE research_requests ADD CONSTRAINT research_requests_reference_code_key UNIQUE (reference_code);

CREATE INDEX idx_job_applications_status_created
  ON job_applications (status, created_at DESC);
CREATE INDEX idx_job_applications_assignee_follow_up
  ON job_applications (assigned_staff_id, follow_up_at)
  WHERE assigned_staff_id IS NOT NULL OR follow_up_at IS NOT NULL;
CREATE INDEX idx_buy_requests_status_created
  ON buy_requests (status, created_at DESC);
CREATE INDEX idx_buy_requests_assignee_follow_up
  ON buy_requests (assigned_staff_id, follow_up_at)
  WHERE assigned_staff_id IS NOT NULL OR follow_up_at IS NOT NULL;
CREATE INDEX idx_directory_enquiries_status_created
  ON directory_enquiries (status, created_at DESC);

CREATE TRIGGER trg_job_applications_updated_at
  BEFORE UPDATE ON job_applications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_buy_requests_updated_at
  BEFORE UPDATE ON buy_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_directory_enquiries_updated_at
  BEFORE UPDATE ON directory_enquiries
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE notifications (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type           TEXT NOT NULL
                 CHECK (type IN ('job_application', 'buy_request', 'business_enquiry',
                                 'contact', 'research', 'status_change')),
  title          VARCHAR(240) NOT NULL,
  body           TEXT,
  entity_type    VARCHAR(40),
  entity_id      UUID,
  reference_code VARCHAR(20),
  permission     VARCHAR(80),
  read_at        TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_created ON notifications (created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications (created_at DESC) WHERE read_at IS NULL;
CREATE INDEX idx_notifications_permission ON notifications (permission) WHERE permission IS NOT NULL;
