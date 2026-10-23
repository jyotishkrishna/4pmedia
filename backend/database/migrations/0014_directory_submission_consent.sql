ALTER TABLE directory_listings
  ADD COLUMN submission_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN email CITEXT;
