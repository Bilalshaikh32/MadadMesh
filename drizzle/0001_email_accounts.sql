CREATE TABLE IF NOT EXISTS app_accounts (
 id TEXT PRIMARY KEY NOT NULL,
 email TEXT UNIQUE NOT NULL,
 password_hash TEXT NOT NULL,
 salt TEXT NOT NULL,
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_sessions (
 token_hash TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES app_accounts(id) ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS app_sessions_expiry ON app_sessions(expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_auth_limits (
 key TEXT PRIMARY KEY NOT NULL,
 bucket INTEGER NOT NULL,
 count INTEGER NOT NULL
);
