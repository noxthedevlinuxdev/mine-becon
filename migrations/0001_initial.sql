CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  picture TEXT,
  created_at TEXT NOT NULL,
  last_login_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS community_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  address_key TEXT NOT NULL,
  edition TEXT NOT NULL DEFAULT 'JAVA',
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'rejected')),
  submitted_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submitter_email TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_community_servers_address_key ON community_servers(address_key);
CREATE INDEX IF NOT EXISTS idx_community_servers_status ON community_servers(status);
CREATE INDEX IF NOT EXISTS idx_community_servers_submitter ON community_servers(submitted_by);

CREATE TABLE IF NOT EXISTS submission_limits (
  key TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (key, day)
);
CREATE INDEX IF NOT EXISTS idx_submission_limits_expiry ON submission_limits(expires_at);

CREATE TABLE IF NOT EXISTS player_snapshots (
  server_key TEXT NOT NULL,
  day TEXT NOT NULL,
  address TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  online INTEGER NOT NULL DEFAULT 0,
  players INTEGER,
  max_players INTEGER,
  source TEXT,
  PRIMARY KEY (server_key, day)
);
CREATE INDEX IF NOT EXISTS idx_player_snapshots_day ON player_snapshots(day);
