-- 0004_create_files.sql
-- Metadata for every uploaded file, regardless of storage driver (local disk in dev,
-- S3-compatible in production — see backend/src/services/storage). Module tables added
-- in later phases (news, jobs, buysell, directory, ads) reference files.id instead of
-- storing raw URLs, so swapping storage backends never requires touching module rows.

CREATE TYPE storage_driver AS ENUM ('local', 's3');

CREATE TABLE files (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  module        VARCHAR(30) NOT NULL,   -- 'news' | 'jobs' | 'buysell' | 'directory' | 'ads' | 'avatars' | 'submissions'
  driver        storage_driver NOT NULL,
  storage_key   TEXT NOT NULL,          -- relative path (local) or S3 object key
  public_url    TEXT,                   -- null for private files (e.g. submission attachments)
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT files_size_positive CHECK (size_bytes > 0)
);

CREATE INDEX idx_files_module ON files (module);
CREATE INDEX idx_files_uploaded_by ON files (uploaded_by);
