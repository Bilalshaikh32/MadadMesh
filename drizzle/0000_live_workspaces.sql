CREATE TABLE IF NOT EXISTS live_workspaces (
  id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 0),
  data TEXT NOT NULL CHECK (json_valid(data)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS live_smoke_checks (
  id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL
);
