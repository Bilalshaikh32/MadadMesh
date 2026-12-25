-- Additive account verification/recovery migration. Existing identities stay intact.
ALTER TABLE app_accounts ADD COLUMN verified_at INTEGER;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS app_auth_tokens (
 token_hash TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES app_accounts(id) ON DELETE CASCADE,
 purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
 expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS app_auth_tokens_expiry ON app_auth_tokens(expires_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS app_auth_tokens_account ON app_auth_tokens(account_id,purpose);
