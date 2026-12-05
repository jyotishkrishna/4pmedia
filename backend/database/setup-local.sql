-- Local development only: creates the role and database used by backend/.env.
-- Safe to re-run. Run as the postgres superuser:
--   psql -U postgres -h localhost -f database/setup-local.sql

SELECT 'CREATE ROLE admin LOGIN'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'admin')\gexec

\password admin

-- "4p_media" must be quoted: unquoted identifiers cannot start with a digit.
SELECT 'CREATE DATABASE "4p_media" OWNER admin'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = '4p_media')\gexec

ALTER DATABASE "4p_media" OWNER TO admin;
