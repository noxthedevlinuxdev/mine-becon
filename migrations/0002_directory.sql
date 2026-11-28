CREATE TABLE IF NOT EXISTS directory_servers (
  id TEXT PRIMARY KEY,
  address TEXT NOT NULL UNIQUE,
  address_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  edition TEXT NOT NULL DEFAULT 'JAVA',
  description TEXT,
  version TEXT,
  version_family TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  icon_url TEXT,
  slug TEXT,
  status TEXT NOT NULL DEFAULT 'OFFLINE',
  current_players INTEGER,
  max_players INTEGER,
  uptime_percent_30d REAL,
  monthly_votes INTEGER,
  source TEXT NOT NULL DEFAULT 'MinecraftServer.ID',
  synced_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_directory_servers_status ON directory_servers(status);
CREATE INDEX IF NOT EXISTS idx_directory_servers_players ON directory_servers(current_players);
