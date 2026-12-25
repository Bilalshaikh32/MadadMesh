CREATE TABLE IF NOT EXISTS app_admin_setup_claim (
 slot INTEGER PRIMARY KEY CHECK(slot=1),
 account_id TEXT NOT NULL,
 claimed_at TEXT NOT NULL
);
