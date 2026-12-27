-- Phase 2 additive normalized storage. Old workspace rows remain authoritative
-- until an explicitly verified per-workspace cutover. No production migration
-- is run by this source change.
CREATE TABLE IF NOT EXISTS workspaces_v2(
 id TEXT PRIMARY KEY NOT NULL,
 revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0),
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 created_at TEXT NOT NULL,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 registration_open INTEGER GENERATED ALWAYS AS (COALESCE(json_extract(payload,'$.onboarding.registrationOpen'),0)) STORED
);
CREATE TABLE IF NOT EXISTS workspace_migration_v2(
 workspace_id TEXT PRIMARY KEY NOT NULL,
 mode TEXT NOT NULL CHECK(mode IN ('legacy','frozen','normalized','rollback-frozen')),
 source_revision INTEGER,
 verified_at TEXT,
 cutover_at TEXT,
 manifest_hash TEXT
);
CREATE TABLE IF NOT EXISTS transaction_guard_v2(
 id TEXT PRIMARY KEY NOT NULL,
 ok INTEGER NOT NULL CHECK(ok=1)
);
-- Prevent a surviving old Worker from writing to the frozen legacy projection.
CREATE TRIGGER IF NOT EXISTS live_workspaces_v2_update_fence BEFORE UPDATE ON live_workspaces
 WHEN EXISTS(SELECT 1 FROM workspace_migration_v2 f WHERE f.workspace_id=OLD.id AND f.mode<>'legacy')
 BEGIN SELECT RAISE(ABORT,'workspace migration write fence'); END;
CREATE TRIGGER IF NOT EXISTS live_workspaces_v2_delete_fence BEFORE DELETE ON live_workspaces
 WHEN EXISTS(SELECT 1 FROM workspace_migration_v2 f WHERE f.workspace_id=OLD.id AND f.mode<>'legacy')
 BEGIN SELECT RAISE(ABORT,'workspace migration write fence'); END;
CREATE TRIGGER IF NOT EXISTS live_workspaces_v2_insert_fence BEFORE INSERT ON live_workspaces
 WHEN EXISTS(SELECT 1 FROM workspace_migration_v2 f WHERE f.workspace_id=NEW.id AND f.mode<>'legacy')
 BEGIN SELECT RAISE(ABORT,'workspace migration write fence'); END;
CREATE TABLE IF NOT EXISTS workspace_v2_epochs(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 scope TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 PRIMARY KEY(workspace_id,scope)
);

CREATE TABLE IF NOT EXISTS members_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 user_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.userId')) STORED,
 role TEXT GENERATED ALWAYS AS (json_extract(payload,'$.role')) STORED,
 revoked_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.revokedAt')) STORED,
 entity_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.entityId')) STORED,
 PRIMARY KEY(workspace_id,id),
 CHECK(user_id IS NOT NULL AND role IN ('admin','citizen','provider','rider','sponsor','observer'))
);
CREATE TABLE IF NOT EXISTS providers_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 retired_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.retiredAt')) STORED,
 active INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.active')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS riders_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 retired_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.retiredAt')) STORED,
 active INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.active')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS stock_levels_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 provider_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.providerId')) STORED,
 category TEXT GENERATED ALWAYS AS (json_extract(payload,'$.category')) STORED,
 on_hand INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.stock')) STORED,
 confirmed_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.stockUpdatedAt')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,provider_id) REFERENCES providers_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CHECK(on_hand IS NULL OR on_hand>=0)
);
CREATE TABLE IF NOT EXISTS requests_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 requester_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.requesterId')) STORED,
 hub_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.hubId')) STORED,
 category TEXT GENERATED ALWAYS AS (json_extract(payload,'$.category')) STORED,
 quantity INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.quantity')) STORED,
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 created_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.createdAt')) STORED,
 PRIMARY KEY(workspace_id,id),
 CHECK(quantity IS NOT NULL AND quantity>0)
);
CREATE TABLE IF NOT EXISTS allocations_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 request_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.requestId')) STORED,
 provider_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.providerId')) STORED,
 category TEXT GENERATED ALWAYS AS (json_extract(payload,'$.category')) STORED,
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 quantity INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.qty')) STORED,
 respond_by TEXT GENERATED ALWAYS AS (json_extract(payload,'$.respondBy')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,request_id) REFERENCES requests_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(workspace_id,provider_id) REFERENCES providers_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CHECK(quantity IS NOT NULL AND quantity>0)
);
CREATE TABLE IF NOT EXISTS missions_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 request_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.requestId')) STORED,
 rider_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.riderId')) STORED,
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 respond_by TEXT GENERATED ALWAYS AS (json_extract(payload,'$.respondBy')) STORED,
 created_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.createdAt')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,request_id) REFERENCES requests_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(workspace_id,rider_id) REFERENCES riders_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE IF NOT EXISTS mission_allocations_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 mission_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.missionId')) STORED,
 allocation_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.allocationId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,mission_id) REFERENCES missions_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(workspace_id,allocation_id) REFERENCES allocations_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE IF NOT EXISTS receipt_challenges_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 mission_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.missionId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,mission_id) REFERENCES missions_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE IF NOT EXISTS pledges_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 mission_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.missionId')) STORED,
 sponsor_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.sponsorId')) STORED,
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 amount_pkr INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.amountPkr')) STORED,
 created_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.createdAt')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,mission_id) REFERENCES missions_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 CHECK(amount_pkr IS NOT NULL AND amount_pkr>0)
);
CREATE TABLE IF NOT EXISTS hubs_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS pilot_workers_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 member_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.memberId')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS intakes_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 hub_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.hubId')) STORED,
 claim_hash TEXT GENERATED ALWAYS AS (json_extract(payload,'$.claimHash')) STORED,
 request_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.requestId')) STORED,
 submitted_by TEXT GENERATED ALWAYS AS (json_extract(payload,'$.submittedBy')) STORED,
 submission_ref TEXT GENERATED ALWAYS AS (json_extract(payload,'$.submissionReference')) STORED,
 claim_expires_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.claimExpiresAt')) STORED,
 created_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.submittedAt')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS applications_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 user_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.userId')) STORED,
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 created_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.createdAt')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS invites_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 expires_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.expiresAt')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS notification_outbox_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 application_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.applicationId')) STORED,
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 lease_expires_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.leaseExpiresAt')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS donation_intents_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 status TEXT GENERATED ALWAYS AS (json_extract(payload,'$.status')) STORED,
 submission_hash TEXT GENERATED ALWAYS AS (json_extract(payload,'$.submissionHash')) STORED,
 created_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.createdAt')) STORED,
 PRIMARY KEY(workspace_id,id)
);
CREATE TABLE IF NOT EXISTS audit_events_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 occurred_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.time')) STORED,
 action TEXT GENERATED ALWAYS AS (json_extract(payload,'$.action')) STORED,
 PRIMARY KEY(workspace_id,id)
);

CREATE TABLE IF NOT EXISTS mission_tracking_v2(
 workspace_id TEXT NOT NULL,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 expires_at TEXT GENERATED ALWAYS AS (json_extract(payload,'$.expiresAt')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,id) REFERENCES missions_v2(workspace_id,id) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE IF NOT EXISTS command_receipts_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 actor_id TEXT NOT NULL,
 command_id TEXT NOT NULL,
 action TEXT,
 payload_proof TEXT,
 result TEXT CHECK(result IS NULL OR json_valid(result)),
 committed_at TEXT NOT NULL,
 PRIMARY KEY(workspace_id,actor_id,command_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS members_v2_user ON members_v2(workspace_id,user_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS members_v2_entity ON members_v2(workspace_id,entity_id) WHERE entity_id IS NOT NULL AND revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS stock_levels_v2_key ON stock_levels_v2(workspace_id,provider_id,category);
CREATE INDEX IF NOT EXISTS requests_v2_owner ON requests_v2(workspace_id,requester_id,status,category);
CREATE INDEX IF NOT EXISTS requests_v2_history ON requests_v2(workspace_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS allocations_v2_supply ON allocations_v2(workspace_id,provider_id,category,status);
CREATE INDEX IF NOT EXISTS allocations_v2_request ON allocations_v2(workspace_id,request_id,status);
CREATE INDEX IF NOT EXISTS allocations_v2_due ON allocations_v2(status,respond_by);
CREATE UNIQUE INDEX IF NOT EXISTS missions_v2_active_request ON missions_v2(workspace_id,request_id) WHERE status NOT IN ('cancelled','delivered','partially-delivered');
CREATE UNIQUE INDEX IF NOT EXISTS missions_v2_active_rider ON missions_v2(workspace_id,rider_id) WHERE rider_id IS NOT NULL AND status NOT IN ('cancelled','delivered','partially-delivered');
CREATE INDEX IF NOT EXISTS missions_v2_history ON missions_v2(workspace_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS missions_v2_due ON missions_v2(status,respond_by);
CREATE INDEX IF NOT EXISTS pledges_v2_mission ON pledges_v2(workspace_id,mission_id,status);
CREATE INDEX IF NOT EXISTS pledges_v2_sponsor ON pledges_v2(workspace_id,sponsor_id,created_at,id);
CREATE UNIQUE INDEX IF NOT EXISTS intakes_v2_ref ON intakes_v2(workspace_id,submitted_by,submission_ref);
CREATE UNIQUE INDEX IF NOT EXISTS intakes_v2_claim ON intakes_v2(workspace_id,claim_hash) WHERE claim_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS intakes_v2_status ON intakes_v2(workspace_id,status,created_at,id);
CREATE INDEX IF NOT EXISTS applications_v2_user ON applications_v2(workspace_id,user_id,status);
CREATE INDEX IF NOT EXISTS outbox_v2_due ON notification_outbox_v2(status,lease_expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS donations_v2_ref ON donation_intents_v2(workspace_id,submission_hash) WHERE submission_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS donations_v2_retention ON donation_intents_v2(created_at);
CREATE INDEX IF NOT EXISTS tracking_v2_expiry ON mission_tracking_v2(expires_at);
CREATE INDEX IF NOT EXISTS audit_v2_history ON audit_events_v2(workspace_id,occurred_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS provider_verifications_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 provider_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.providerId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,provider_id) REFERENCES providers_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS provider_verifications_v2_parent ON provider_verifications_v2(workspace_id,provider_id);

CREATE TABLE IF NOT EXISTS mission_handoffs_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 mission_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.missionId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,mission_id) REFERENCES missions_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS mission_handoffs_v2_parent ON mission_handoffs_v2(workspace_id,mission_id);

CREATE TABLE IF NOT EXISTS mission_assignments_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 mission_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.missionId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,mission_id) REFERENCES missions_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS mission_assignments_v2_parent ON mission_assignments_v2(workspace_id,mission_id);

CREATE TABLE IF NOT EXISTS mission_incidents_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 mission_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.missionId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,mission_id) REFERENCES missions_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS mission_incidents_v2_parent ON mission_incidents_v2(workspace_id,mission_id);

CREATE TABLE IF NOT EXISTS intake_recoveries_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 intake_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.intakeId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,intake_id) REFERENCES intakes_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS intake_recoveries_v2_parent ON intake_recoveries_v2(workspace_id,intake_id);

CREATE TABLE IF NOT EXISTS donation_purposes_v2(
 workspace_id TEXT NOT NULL REFERENCES workspaces_v2(id) ON DELETE RESTRICT,
 id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0),
 sort_order INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 intent_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.intentId')) STORED,
 PRIMARY KEY(workspace_id,id),
 FOREIGN KEY(workspace_id,intent_id) REFERENCES donation_intents_v2(workspace_id,id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS donation_purposes_v2_parent ON donation_purposes_v2(workspace_id,intent_id);
