ALTER TABLE contact_messages
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone DROP NOT NULL,
  ADD CONSTRAINT contact_messages_email_or_phone_present
    CHECK (NULLIF(BTRIM(email::text), '') IS NOT NULL OR NULLIF(BTRIM(phone), '') IS NOT NULL);

ALTER TABLE research_requests
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone DROP NOT NULL,
  ADD CONSTRAINT research_requests_email_or_phone_present
    CHECK (NULLIF(BTRIM(email::text), '') IS NOT NULL OR NULLIF(BTRIM(phone), '') IS NOT NULL);

ALTER TABLE directory_enquiries
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone DROP NOT NULL,
  ADD CONSTRAINT directory_enquiries_email_or_phone_present
    CHECK (NULLIF(BTRIM(email::text), '') IS NOT NULL OR NULLIF(BTRIM(phone), '') IS NOT NULL);

ALTER TABLE job_applications
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone DROP NOT NULL,
  ADD CONSTRAINT job_applications_email_or_phone_present
    CHECK (NULLIF(BTRIM(email::text), '') IS NOT NULL OR NULLIF(BTRIM(phone), '') IS NOT NULL);

ALTER TABLE buy_requests
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone DROP NOT NULL,
  ADD CONSTRAINT buy_requests_email_or_phone_present
    CHECK (NULLIF(BTRIM(email::text), '') IS NOT NULL OR NULLIF(BTRIM(phone), '') IS NOT NULL);

ALTER TABLE visitor_profiles
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone DROP NOT NULL,
  ADD CONSTRAINT visitor_profiles_email_or_phone_present
    CHECK (NULLIF(BTRIM(email::text), '') IS NOT NULL OR NULLIF(BTRIM(phone), '') IS NOT NULL);
