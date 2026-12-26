CREATE TABLE IF NOT EXISTS app_maintenance_health (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 attempt_id TEXT NOT NULL,
 started_at TEXT NOT NULL,
 completed_at TEXT,
 status TEXT NOT NULL,
 counts TEXT
);
