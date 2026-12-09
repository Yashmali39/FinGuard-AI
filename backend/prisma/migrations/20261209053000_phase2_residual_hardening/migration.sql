-- P2-R01: Normalize pre-hardening sandbox playground serviceIdentity format ('admin-playground:<id>' -> 'admin:<id>')
-- Uses a NOT EXISTS guard so upgrades remain safe even if both formats co-existed under intermediate commits.
UPDATE "IdempotencyRecord" AS target
SET "serviceIdentity" = regexp_replace(target."serviceIdentity", '^admin-playground:', 'admin:')
WHERE target."namespace" = 'SANDBOX:PLAYGROUND_SCREENING'
  AND target."serviceIdentity" LIKE 'admin-playground:%'
  AND NOT EXISTS (
    SELECT 1
    FROM "IdempotencyRecord" AS conflict
    WHERE conflict."namespace" = target."namespace"
      AND conflict."serviceIdentity" = regexp_replace(target."serviceIdentity", '^admin-playground:', 'admin:')
      AND conflict."operation" = target."operation"
      AND conflict."idempotencyKey" = target."idempotencyKey"
  );

-- P2-R02: Enforce at most one ACTIVE credential per serviceIdentity while preserving rotated credential history
CREATE UNIQUE INDEX IF NOT EXISTS "ApiCredential_active_serviceIdentity_key"
ON "ApiCredential"("serviceIdentity")
WHERE "status" = 'ACTIVE';
