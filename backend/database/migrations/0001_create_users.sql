-- 0001_create_users.sql
-- Foundation: one users table shared by public readers, business/seller accounts,
-- and internal staff. account_type + role together drive access (see 0002).

CREATE EXTENSION IF NOT EXISTS pgcrypto; -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;   -- case-insensitive email

CREATE TYPE account_type AS ENUM ('public', 'business', 'staff');

CREATE TABLE users (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_type       account_type NOT NULL DEFAULT 'public',
  email              CITEXT UNIQUE,           -- nullable: phone-only accounts allowed later
  phone              VARCHAR(20) UNIQUE,
  password_hash      TEXT,                    -- null if invited but not yet activated
  full_name          VARCHAR(200) NOT NULL,
  avatar_url         TEXT,
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified_at  TIMESTAMPTZ,
  phone_verified_at  TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT users_email_or_phone_present CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE INDEX idx_users_account_type ON users (account_type);

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
