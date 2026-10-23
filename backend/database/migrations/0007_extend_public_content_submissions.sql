ALTER TABLE job_posts
  ADD COLUMN salary_text VARCHAR(120),
  ADD COLUMN contact_name VARCHAR(200),
  ADD COLUMN contact_email CITEXT,
  ADD COLUMN contact_phone VARCHAR(20),
  ADD COLUMN application_method VARCHAR(200),
  ADD COLUMN education VARCHAR(200),
  ADD COLUMN submission_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN salary_negotiable BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE marketplace_listings
  ADD COLUMN seller_email CITEXT,
  ADD COLUMN whatsapp VARCHAR(30),
  ADD COLUMN submission_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN price_negotiable BOOLEAN NOT NULL DEFAULT FALSE;
