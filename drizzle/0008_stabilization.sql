-- Additive operational fencing and fair candidate selection. Existing IDs,
-- business revisions, records and current storage modes are unchanged.
ALTER TABLE workspace_migration_v2 ADD COLUMN recovery_freeze_id TEXT;
--> statement-breakpoint
ALTER TABLE workspaces_v2 ADD COLUMN maintenance_checked_at TEXT;
