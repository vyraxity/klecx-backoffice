-- CreateEnum
CREATE TYPE "AuditResult" AS ENUM ('ok', 'refused', 'error');

-- CreateEnum
CREATE TYPE "ApprovalKind" AS ENUM ('credit_adjustment', 'ip_reveal');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REFUSED', 'EXPIRED', 'EXECUTED');

-- CreateEnum
CREATE TYPE "OwnershipTransferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELED', 'EXPIRED');

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "step_up_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "built_in" BOOLEAN NOT NULL DEFAULT false,
    "permissions" TEXT[],
    "credit_adjust_limit" INTEGER,
    "credit_adjust_daily_limit" INTEGER,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_roles" (
    "admin_id" TEXT NOT NULL,
    "role_id" TEXT NOT NULL,
    "granted_by_id" TEXT,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_roles_pkey" PRIMARY KEY ("admin_id","role_id")
);

-- CreateTable
CREATE TABLE "admin_audit_log" (
    "id" TEXT NOT NULL,
    "admin_id" TEXT,
    "action" TEXT NOT NULL,
    "permission" TEXT,
    "target_type" TEXT,
    "target_id" TEXT,
    "reason" TEXT,
    "metadata" JSONB,
    "request_id" TEXT,
    "result" "AuditResult" NOT NULL,
    "ip" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" TEXT NOT NULL,
    "kind" "ApprovalKind" NOT NULL,
    "requester_id" TEXT NOT NULL,
    "target_user_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "decider_id" TEXT,
    "decision_note" TEXT,
    "decided_at" TIMESTAMP(3),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "valid_until" TIMESTAMP(3),
    "executed_at" TIMESTAMP(3),
    "executed_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ownership_transfers" (
    "id" TEXT NOT NULL,
    "from_id" TEXT NOT NULL,
    "to_id" TEXT NOT NULL,
    "status" "OwnershipTransferStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ownership_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "roles_key_key" ON "roles"("key");

-- CreateIndex
CREATE INDEX "admin_roles_role_id_idx" ON "admin_roles"("role_id");

-- CreateIndex
CREATE INDEX "admin_audit_log_admin_id_created_at_idx" ON "admin_audit_log"("admin_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_log_target_type_target_id_created_at_idx" ON "admin_audit_log"("target_type", "target_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_log_action_created_at_idx" ON "admin_audit_log"("action", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_log_created_at_idx" ON "admin_audit_log"("created_at");

-- CreateIndex
CREATE INDEX "approval_requests_status_expires_at_idx" ON "approval_requests"("status", "expires_at");

-- CreateIndex
CREATE INDEX "approval_requests_requester_id_created_at_idx" ON "approval_requests"("requester_id", "created_at");

-- CreateIndex
CREATE INDEX "approval_requests_target_user_id_kind_status_idx" ON "approval_requests"("target_user_id", "kind", "status");

-- CreateIndex
CREATE INDEX "ownership_transfers_status_expires_at_idx" ON "ownership_transfers"("status", "expires_at");

-- AddForeignKey
ALTER TABLE "admin_roles" ADD CONSTRAINT "admin_roles_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_roles" ADD CONSTRAINT "admin_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_roles" ADD CONSTRAINT "admin_roles_granted_by_id_fkey" FOREIGN KEY ("granted_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_log" ADD CONSTRAINT "admin_audit_log_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_decider_id_fkey" FOREIGN KEY ("decider_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_executed_by_id_fkey" FOREIGN KEY ("executed_by_id") REFERENCES "admins"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_from_id_fkey" FOREIGN KEY ("from_id") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ownership_transfers" ADD CONSTRAINT "ownership_transfers_to_id_fkey" FOREIGN KEY ("to_id") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── Built-in roles (guide A3) ────────────────────────────────────────────────
-- Their permissions are read from lib/permissions/catalog.ts at runtime;
-- syncBuiltInRoles() (server start) keeps these rows in step for display.
-- Inserted here so the backfill below can assign them.
INSERT INTO "roles" ("id", "key", "name", "description", "built_in", "permissions", "credit_adjust_limit", "credit_adjust_daily_limit", "updated_at") VALUES
  ('owner', 'owner', 'Owner', 'Exactly one. Everything, including transferring ownership. Moves only by ownership transfer.', true, ARRAY['admins.read', 'admins.manage', 'ownership.transfer', 'approvals.decide', 'users.read', 'users.pii', 'users.ip.request', 'users.moderate', 'users.security', 'users.profile', 'users.deletion', 'users.erase', 'exports.manage', 'support.read', 'support.manage', 'collaborators.manage', 'signups.manage', 'billing.read', 'billing.manage', 'credits.read', 'credits.adjust', 'costs.read', 'costs.accounts', 'costs.manage', 'metrics.read', 'alerts.read', 'alerts.manage', 'features.read', 'features.manage', 'jobs.read', 'jobs.run', 'speech.manage', 'settings.manage']::TEXT[], 5000, NULL, now()),
  ('admin', 'admin', 'Admin', 'Stands in for the Owner: everything except transferring ownership, and never on the Owner''s account.', true, ARRAY['admins.read', 'admins.manage', 'approvals.decide', 'users.read', 'users.pii', 'users.ip.request', 'users.moderate', 'users.security', 'users.profile', 'users.deletion', 'users.erase', 'exports.manage', 'support.read', 'support.manage', 'collaborators.manage', 'signups.manage', 'billing.read', 'billing.manage', 'credits.read', 'credits.adjust', 'costs.read', 'costs.accounts', 'costs.manage', 'metrics.read', 'alerts.read', 'alerts.manage', 'features.read', 'features.manage', 'jobs.read', 'jobs.run', 'speech.manage', 'settings.manage']::TEXT[], 5000, NULL, now()),
  ('support', 'support', 'Support', 'Helps people with their accounts, data and support tickets.', true, ARRAY['users.read', 'users.pii', 'users.profile', 'users.security', 'users.deletion', 'exports.manage', 'support.read', 'support.manage', 'collaborators.manage', 'billing.read', 'credits.read', 'credits.adjust', 'features.read']::TEXT[], 500, 2000, now()),
  ('billing', 'billing', 'Billing', 'Subscriptions, payments and credits.', true, ARRAY['users.read', 'users.pii', 'billing.read', 'billing.manage', 'credits.read', 'credits.adjust', 'costs.read', 'costs.accounts', 'support.read']::TEXT[], 5000, NULL, now()),
  ('trust_safety', 'trust_safety', 'Trust & Safety', 'Abuse reports, suspensions and blocked sign-up domains.', true, ARRAY['users.read', 'users.pii', 'users.moderate', 'signups.manage', 'support.read', 'costs.accounts', 'features.read']::TEXT[], NULL, NULL, now()),
  ('operations', 'operations', 'Operations', 'Metrics, alerts, feature switches and background jobs.', true, ARRAY['users.read', 'metrics.read', 'alerts.read', 'alerts.manage', 'features.read', 'features.manage', 'jobs.read', 'jobs.run', 'speech.manage', 'costs.read']::TEXT[], NULL, NULL, now()),
  ('finance', 'finance', 'Finance (read-only)', 'Costs, revenue and billing, read-only except cost entries.', true, ARRAY['costs.read', 'costs.accounts', 'costs.manage', 'metrics.read', 'billing.read']::TEXT[], NULL, NULL, now())
ON CONFLICT ("key") DO NOTHING;

-- ── Backfill: roles of invitations accepted before roles existed (Step 1.2) ──
INSERT INTO "admin_roles" ("admin_id", "role_id", "granted_by_id", "granted_at")
SELECT DISTINCT ON (i."admin_id", r."id") i."admin_id", r."id", i."invited_by_id", i."accepted_at"
  FROM "admin_invitations" i
  JOIN "roles" r ON r."key" = ANY(i."role_keys")
 WHERE i."accepted_at" IS NOT NULL AND i."admin_id" IS NOT NULL
ORDER BY i."admin_id", r."id", i."accepted_at"
ON CONFLICT DO NOTHING;

-- ── Exactly one Owner ────────────────────────────────────────────────────────
-- The app also takes an advisory lock before giving the Owner role; this
-- refuses a second holder whatever writes the row.
CREATE FUNCTION backoffice_single_owner() RETURNS trigger AS $$
BEGIN
  IF NEW."role_id" = 'owner' THEN
    PERFORM pg_advisory_xact_lock(hashtext('backoffice:owner'));
    IF EXISTS (SELECT 1 FROM "admin_roles" WHERE "role_id" = 'owner' AND "admin_id" <> NEW."admin_id") THEN
      RAISE EXCEPTION 'There is already an Owner' USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "admin_roles_single_owner"
  BEFORE INSERT OR UPDATE ON "admin_roles"
  FOR EACH ROW EXECUTE FUNCTION backoffice_single_owner();

-- ── The audit log is append-only ─────────────────────────────────────────────
CREATE FUNCTION backoffice_audit_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_log is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "admin_audit_log_append_only"
  BEFORE UPDATE OR DELETE ON "admin_audit_log"
  FOR EACH ROW EXECUTE FUNCTION backoffice_audit_log_append_only();
