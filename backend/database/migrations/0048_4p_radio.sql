-- 4P Radio: the site's own continuous station.
--
-- Staff upload songs into one playlist, tagged as bhajan, Nepali or Hindi.
-- The server keeps a single "on air" row, so every listener hears the same
-- song at the same moment, as on a real radio. During the bhajan hours
-- (default 05:00-08:00 Nepal time) only bhajans play; the rest of the day is a
-- Nepali/Hindi mix weighted towards Nepali songs.

INSERT INTO permissions (key, label)
VALUES ('radio.manage', 'Manage the 4P Radio playlist and schedule');

INSERT INTO role_permissions (role_id, permission_id)
SELECT roles.id, permissions.id
FROM roles
CROSS JOIN permissions
WHERE roles.key = 'super_admin'
  AND permissions.key = 'radio.manage';

CREATE TABLE radio_tracks (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title             VARCHAR(200) NOT NULL,
  artist            VARCHAR(200),
  kind              VARCHAR(20) NOT NULL CHECK (kind IN ('bhajan', 'nepali', 'hindi')),
  file_id           UUID NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
  -- Measured from the audio file in the admin browser before upload; the
  -- scheduler uses it to know when the song ends.
  duration_seconds  INTEGER NOT NULL CHECK (duration_seconds BETWEEN 5 AND 7200),
  is_active         BOOLEAN NOT NULL DEFAULT true,
  play_count        INTEGER NOT NULL DEFAULT 0,
  last_played_at    TIMESTAMPTZ,
  created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_radio_tracks_active_kind ON radio_tracks (kind) WHERE is_active;

-- One row: station switch, bhajan hours (Nepal time) and the Nepali share of
-- the daytime mix (the rest is Hindi).
CREATE TABLE radio_settings (
  id            SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled    BOOLEAN NOT NULL DEFAULT true,
  bhajan_start  TIME NOT NULL DEFAULT '05:00',
  bhajan_end    TIME NOT NULL DEFAULT '08:00',
  nepali_share  SMALLINT NOT NULL DEFAULT 70 CHECK (nepali_share BETWEEN 0 AND 100),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO radio_settings (id) VALUES (1);

-- One row: what is on air now. A new play_id is issued for every song so
-- listeners can tell a new song from the one they are already playing.
CREATE TABLE radio_on_air (
  id                SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  play_id           UUID,
  track_id          UUID REFERENCES radio_tracks(id) ON DELETE SET NULL,
  started_at        TIMESTAMPTZ,
  slot              VARCHAR(10) CHECK (slot IN ('bhajan', 'mix')),
  recent_track_ids  UUID[] NOT NULL DEFAULT '{}'
);
INSERT INTO radio_on_air (id) VALUES (1);
