-- P2-F10: Allow nullable confidence for deterministic fallback rules (no fabricated uncalibrated confidence)
ALTER TABLE "RiskAssessment"
ALTER COLUMN "confidence" DROP NOT NULL;

-- P2-F04 & P2-F11: Add concurrent velocity tracking fields and service-scoped idempotency namespace
ALTER TABLE "IdempotencyRecord"
ADD COLUMN "senderToken" TEXT,
ADD COLUMN "amount" DECIMAL(65,30),
ADD COLUMN "occurredAt" TIMESTAMP(3);

-- Safely normalize any existing Phase 2 IdempotencyRecord namespaces before applying new composite unique key
UPDATE "IdempotencyRecord"
SET "namespace" = 'SANDBOX:EXTERNAL_SCREENING'
WHERE "namespace" = 'EXTERNAL_SCREENING';

UPDATE "IdempotencyRecord"
SET "namespace" = 'SANDBOX:PLAYGROUND_SCREENING'
WHERE "namespace" = 'SANDBOX_SCREENING';

-- Drop legacy global idempotency unique index and replace with service + operation scoped unique index
DROP INDEX "IdempotencyRecord_namespace_idempotencyKey_key";

CREATE UNIQUE INDEX "IdempotencyRecord_namespace_serviceIdentity_operation_idempotencyKey_key"
ON "IdempotencyRecord"("namespace", "serviceIdentity", "operation", "idempotencyKey");

CREATE INDEX "IdempotencyRecord_namespace_senderToken_status_leaseExpiresAt_idx"
ON "IdempotencyRecord"("namespace", "senderToken", "status", "leaseExpiresAt");
