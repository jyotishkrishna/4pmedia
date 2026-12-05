ALTER TABLE research_requests
  ADD COLUMN follow_up_at DATE;

CREATE TABLE call_center_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_message_id UUID REFERENCES contact_messages(id) ON DELETE CASCADE,
  research_request_id UUID REFERENCES research_requests(id) ON DELETE CASCADE,
  directory_enquiry_id UUID REFERENCES directory_enquiries(id) ON DELETE CASCADE,
  job_application_id UUID REFERENCES job_applications(id) ON DELETE CASCADE,
  buy_request_id UUID REFERENCES buy_requests(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
  outcome TEXT NOT NULL CHECK (outcome IN (
    'answered', 'no_answer', 'voicemail', 'callback_requested',
    'wrong_number', 'not_interested', 'converted'
  )),
  notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 5000),
  follow_up_at DATE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(
    contact_message_id, research_request_id, directory_enquiry_id,
    job_application_id, buy_request_id
  ) = 1)
);

CREATE INDEX idx_call_center_contact_calls
  ON call_center_calls (contact_message_id, created_at DESC)
  WHERE contact_message_id IS NOT NULL;
CREATE INDEX idx_call_center_research_calls
  ON call_center_calls (research_request_id, created_at DESC)
  WHERE research_request_id IS NOT NULL;
CREATE INDEX idx_call_center_business_calls
  ON call_center_calls (directory_enquiry_id, created_at DESC)
  WHERE directory_enquiry_id IS NOT NULL;
CREATE INDEX idx_call_center_job_calls
  ON call_center_calls (job_application_id, created_at DESC)
  WHERE job_application_id IS NOT NULL;
CREATE INDEX idx_call_center_buy_calls
  ON call_center_calls (buy_request_id, created_at DESC)
  WHERE buy_request_id IS NOT NULL;

INSERT INTO permissions (key, label)
VALUES ('call_center.manage', 'Manage superadmin call center');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'super_admin'
  AND permissions.key = 'call_center.manage';
