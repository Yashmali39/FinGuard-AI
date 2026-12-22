-- Phase 3: ML Architecture, FastAPI Migration, and Hybrid Risk Policy Engine

-- 1. Create RiskClassification enum (LOW_RISK, SUSPECTED)
CREATE TYPE "RiskClassification" AS ENUM ('LOW_RISK', 'SUSPECTED');

-- 2. Create versioned RiskPolicy table with database-enforced validation constraints
CREATE TABLE "RiskPolicy" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Default Sandbox Policy',
    "suspicionThreshold" INTEGER NOT NULL,
    "scoreBasedDeclineEnabled" BOOLEAN NOT NULL DEFAULT false,
    "declineThreshold" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "isSystemInit" BOOLEAN NOT NULL DEFAULT false,
    "changeReason" TEXT NOT NULL,
    "restoredFromPolicyId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),

    CONSTRAINT "RiskPolicy_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RiskPolicy_suspicionThreshold_check" CHECK ("suspicionThreshold" >= 1 AND "suspicionThreshold" <= 100),
    CONSTRAINT "RiskPolicy_declineThreshold_check" CHECK (
        ("scoreBasedDeclineEnabled" = false AND ("declineThreshold" IS NULL OR ("declineThreshold" > "suspicionThreshold" AND "declineThreshold" <= 100)))
        OR
        ("scoreBasedDeclineEnabled" = true AND "declineThreshold" IS NOT NULL AND "declineThreshold" > "suspicionThreshold" AND "declineThreshold" <= 100)
    ),
    CONSTRAINT "RiskPolicy_changeReason_check" CHECK (length(btrim("changeReason")) >= 3),
    CONSTRAINT "RiskPolicy_actor_check" CHECK ("isSystemInit" = true OR "createdById" IS NOT NULL)
);

-- 3. Create singleton active-policy reference table ensuring one active policy persists after initialization
CREATE TABLE "RiskPolicyState" (
    "id" TEXT NOT NULL,
    "singletonKey" TEXT NOT NULL DEFAULT 'DEFAULT',
    "activePolicyId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RiskPolicyState_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "RiskPolicyState_singletonKey_check" CHECK ("singletonKey" = 'DEFAULT')
);

CREATE UNIQUE INDEX "RiskPolicy_version_key" ON "RiskPolicy"("version");
CREATE INDEX "RiskPolicy_isActive_idx" ON "RiskPolicy"("isActive");
CREATE INDEX "RiskPolicy_createdAt_idx" ON "RiskPolicy"("createdAt");
CREATE UNIQUE INDEX "RiskPolicy_single_active_key" ON "RiskPolicy"("isActive") WHERE "isActive" = true;

CREATE UNIQUE INDEX "RiskPolicyState_singletonKey_key" ON "RiskPolicyState"("singletonKey");
CREATE UNIQUE INDEX "RiskPolicyState_activePolicyId_key" ON "RiskPolicyState"("activePolicyId");

ALTER TABLE "RiskPolicy"
    ADD CONSTRAINT "RiskPolicy_restoredFromPolicyId_fkey"
    FOREIGN KEY ("restoredFromPolicyId") REFERENCES "RiskPolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RiskPolicy"
    ADD CONSTRAINT "RiskPolicy_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RiskPolicyState"
    ADD CONSTRAINT "RiskPolicyState_activePolicyId_fkey"
    FOREIGN KEY ("activePolicyId") REFERENCES "RiskPolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. Database triggers preserving immutable policy history and preventing accidental active-state deletion
CREATE OR REPLACE FUNCTION prevent_risk_policy_mutation() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Historical RiskPolicy records are immutable and cannot be deleted.';
    END IF;

    IF NEW."version" IS DISTINCT FROM OLD."version"
       OR NEW."name" IS DISTINCT FROM OLD."name"
       OR NEW."suspicionThreshold" IS DISTINCT FROM OLD."suspicionThreshold"
       OR NEW."scoreBasedDeclineEnabled" IS DISTINCT FROM OLD."scoreBasedDeclineEnabled"
       OR NEW."declineThreshold" IS DISTINCT FROM OLD."declineThreshold"
       OR NEW."isSystemInit" IS DISTINCT FROM OLD."isSystemInit"
       OR NEW."changeReason" IS DISTINCT FROM OLD."changeReason"
       OR NEW."restoredFromPolicyId" IS DISTINCT FROM OLD."restoredFromPolicyId"
       OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
        RAISE EXCEPTION 'Historical RiskPolicy version configuration is immutable; create a new version instead.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiskPolicy_immutability_trigger"
    BEFORE UPDATE OR DELETE ON "RiskPolicy"
    FOR EACH ROW
    EXECUTE FUNCTION prevent_risk_policy_mutation();

CREATE OR REPLACE FUNCTION prevent_risk_policy_state_delete() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Active RiskPolicyState singleton cannot be deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "RiskPolicyState_no_delete_trigger"
    BEFORE DELETE ON "RiskPolicyState"
    FOR EACH ROW
    EXECUTE FUNCTION prevent_risk_policy_state_delete();

-- 5. Seed Initial Sandbox Verification-First Policy (v1) cleanly
INSERT INTO "RiskPolicy" (
    "id",
    "version",
    "name",
    "suspicionThreshold",
    "scoreBasedDeclineEnabled",
    "declineThreshold",
    "isActive",
    "isSystemInit",
    "changeReason",
    "createdById",
    "createdAt",
    "activatedAt"
) VALUES (
    'pol_phase3_default_v1',
    1,
    'Default Sandbox Verification-First Policy',
    31,
    false,
    71,
    true,
    true,
    'Initial Phase 3 sandbox verification-first policy (scoreBasedDeclineEnabled=false)',
    NULL,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
);

INSERT INTO "RiskPolicyState" (
    "id",
    "singletonKey",
    "activePolicyId",
    "updatedAt"
) VALUES (
    'pol_state_default',
    'DEFAULT',
    'pol_phase3_default_v1',
    CURRENT_TIMESTAMP
);

-- 6. Extend RiskAssessment with additive nullable Phase 3 metadata (no fabricated legacy metadata)
ALTER TABLE "RiskAssessment"
    ADD COLUMN "riskClassification" "RiskClassification",
    ADD COLUMN "modelName" TEXT,
    ADD COLUMN "featureSchemaVersion" TEXT,
    ADD COLUMN "policyId" TEXT,
    ADD COLUMN "policyVersion" INTEGER,
    ADD COLUMN "explanationStatus" TEXT,
    ADD COLUMN "mlExplanations" JSONB;

ALTER TABLE "RiskAssessment"
    ADD CONSTRAINT "RiskAssessment_policyId_fkey"
    FOREIGN KEY ("policyId") REFERENCES "RiskPolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "RiskAssessment_riskClassification_idx" ON "RiskAssessment"("riskClassification");
CREATE INDEX "RiskAssessment_modelVersion_policyVersion_idx" ON "RiskAssessment"("modelVersion", "policyVersion");
