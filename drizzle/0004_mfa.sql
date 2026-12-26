CREATE TABLE IF NOT EXISTS app_mfa_factors (
 account_id TEXT PRIMARY KEY REFERENCES app_accounts(id) ON DELETE CASCADE,
 factor_version TEXT NOT NULL,
 encrypted_secret TEXT NOT NULL,
 last_step INTEGER NOT NULL,
 last_attempt TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_mfa_pending (
 account_id TEXT PRIMARY KEY REFERENCES app_accounts(id) ON DELETE CASCADE,
 session_hash TEXT NOT NULL REFERENCES app_sessions(token_hash) ON DELETE CASCADE,
 encrypted_secret TEXT NOT NULL,
 old_version TEXT NOT NULL,
 enrollment_id TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_mfa_proofs (
 session_hash TEXT PRIMARY KEY REFERENCES app_sessions(token_hash) ON DELETE CASCADE,
 account_id TEXT NOT NULL REFERENCES app_accounts(id) ON DELETE CASCADE,
 factor_version TEXT NOT NULL,
 verified_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_mfa_recovery (
 account_id TEXT NOT NULL REFERENCES app_accounts(id) ON DELETE CASCADE,
 code_hash TEXT NOT NULL,
 used_attempt TEXT,
 PRIMARY KEY (account_id,code_hash)
);
