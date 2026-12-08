-- CreateEnum
CREATE TYPE "EnvironmentMode" AS ENUM ('SANDBOX');

-- CreateEnum
CREATE TYPE "ApiScope" AS ENUM ('SCREENING_WRITE', 'OUTCOME_WRITE', 'FEEDBACK_WRITE');

-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('ACTIVE', 'ROTATED', 'REVOKED');

-- CreateEnum
CREATE TYPE "IdempotencyStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "IngestionSource" AS ENUM ('REALTIME_SCREENING', 'HISTORICAL_IMPORT', 'SANDBOX_PLAYGROUND', 'LEGACY_PHASE1');

-- CreateEnum
CREATE TYPE "FeedbackLabel" AS ENUM ('CONFIRMED_FRAUD', 'CONFIRMED_LEGITIMATE', 'INCONCLUSIVE');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'SERVICE', 'SYSTEM');

-- CreateEnum
CREATE TYPE "IntegrationResultCategory" AS ENUM ('SUCCESS', 'REPLAY', 'AUTH_FAILURE', 'FORBIDDEN', 'RATE_LIMITED', 'VALIDATION_ERROR', 'CONFLICT', 'DEGRADED_ML', 'SERVICE_UNAVAILABLE', 'ERROR');

-- AlterTable: Make optional transaction metadata nullable (F06) and preserve Phase 1 provenance explicitly
ALTER TABLE "Transaction"
ALTER COLUMN "deviceId" DROP NOT NULL,
ALTER COLUMN "deviceType" DROP NOT NULL,
ALTER COLUMN "ipAddress" DROP NOT NULL,
ALTER COLUMN "city" DROP NOT NULL,
ALTER COLUMN "state" DROP NOT NULL,
ALTER COLUMN "country" DROP NOT NULL,
ADD COLUMN "ingestionSource" "IngestionSource" NOT NULL DEFAULT 'LEGACY_PHASE1',
ADD COLUMN "isSandbox" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "occurredAt" TIMESTAMP(3),
ADD COLUMN "requestHash" TEXT,
ADD COLUMN "sourceCredentialId" TEXT;

-- Set column default for future inserts to HISTORICAL_IMPORT while existing Phase 1 rows remain LEGACY_PHASE1
ALTER TABLE "Transaction"
ALTER COLUMN "ingestionSource" SET DEFAULT 'HISTORICAL_IMPORT';

-- AlterTable: Track evaluation source explicitly on RiskAssessment
ALTER TABLE "RiskAssessment"
ADD COLUMN "evaluationSource" TEXT NOT NULL DEFAULT 'ML';

UPDATE "RiskAssessment"
SET "evaluationSource" = 'RULES_FALLBACK'
WHERE "modelVersion" = 'RULES_FALLBACK_V1';

-- CreateTable: BankConfig (enforced single-bank singleton at DB level)
CREATE TABLE "BankConfig" (
    "id" TEXT NOT NULL,
    "singletonKey" TEXT NOT NULL DEFAULT 'DEFAULT',
    "bankName" TEXT NOT NULL,
    "bankCode" TEXT NOT NULL,
    "technicalContactName" TEXT NOT NULL,
    "technicalContactEmail" TEXT NOT NULL,
    "officialWebsite" TEXT,
    "notificationEndpoint" TEXT,
    "notificationDeliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "environment" "EnvironmentMode" NOT NULL DEFAULT 'SANDBOX',
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BankConfig_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "BankConfig_singletonKey_check" CHECK ("singletonKey" = 'DEFAULT'),
    CONSTRAINT "BankConfig_notificationDeliveryEnabled_check" CHECK ("notificationDeliveryEnabled" = false),
    CONSTRAINT "BankConfig_environment_check" CHECK ("environment" = 'SANDBOX')
);

-- CreateTable: ApiCredential
CREATE TABLE "ApiCredential" (
    "id" TEXT NOT NULL,
    "serviceIdentity" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "keyPrefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "scopes" "ApiScope"[],
    "status" "CredentialStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "rotatedFromId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApiCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable: IdempotencyRecord
CREATE TABLE "IdempotencyRecord" (
    "id" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "serviceIdentity" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "status" "IdempotencyStatus" NOT NULL DEFAULT 'PROCESSING',
    "attemptToken" TEXT NOT NULL,
    "leaseExpiresAt" TIMESTAMP(3) NOT NULL,
    "externalTransactionId" TEXT,
    "transactionId" TEXT,
    "assessmentId" TEXT,
    "responseStatus" INTEGER,
    "responseBody" JSONB,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable: PaymentOutcomeEvent
CREATE TABLE "PaymentOutcomeEvent" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "assessmentId" TEXT,
    "previousOutcome" "PaymentOutcome" NOT NULL,
    "reportedOutcome" "PaymentOutcome" NOT NULL,
    "discrepancyFlag" BOOLEAN NOT NULL DEFAULT false,
    "discrepancyNote" TEXT,
    "sourceCredentialId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentOutcomeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable: FraudFeedback
CREATE TABLE "FraudFeedback" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "label" "FeedbackLabel" NOT NULL,
    "reason" TEXT NOT NULL,
    "sourceCredentialId" TEXT,
    "recordedByUserId" TEXT,
    "hasConflict" BOOLEAN NOT NULL DEFAULT false,
    "conflictNote" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FraudFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AuditLog
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorLabel" TEXT,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "correlationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable: IntegrationRequestLog
CREATE TABLE "IntegrationRequestLog" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "credentialId" TEXT,
    "serviceName" TEXT,
    "operation" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "httpStatus" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "transactionRef" TEXT,
    "assessmentRef" TEXT,
    "resultCategory" "IntegrationResultCategory" NOT NULL,
    "errorCode" TEXT,
    "isReplay" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationRequestLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Transaction_ingestionSource_isSandbox_idx" ON "Transaction"("ingestionSource", "isSandbox");

-- CreateIndex
CREATE INDEX "Transaction_sourceCredentialId_idx" ON "Transaction"("sourceCredentialId");

-- CreateIndex
CREATE UNIQUE INDEX "BankConfig_singletonKey_key" ON "BankConfig"("singletonKey");

-- CreateIndex
CREATE UNIQUE INDEX "ApiCredential_keyPrefix_key" ON "ApiCredential"("keyPrefix");

-- CreateIndex
CREATE UNIQUE INDEX "ApiCredential_rotatedFromId_key" ON "ApiCredential"("rotatedFromId");

-- CreateIndex
CREATE INDEX "ApiCredential_status_expiresAt_idx" ON "ApiCredential"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "ApiCredential_serviceIdentity_idx" ON "ApiCredential"("serviceIdentity");

-- CreateIndex
CREATE INDEX "ApiCredential_createdById_idx" ON "ApiCredential"("createdById");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_externalTransactionId_idx" ON "IdempotencyRecord"("externalTransactionId");

-- CreateIndex
CREATE INDEX "IdempotencyRecord_status_leaseExpiresAt_idx" ON "IdempotencyRecord"("status", "leaseExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_namespace_idempotencyKey_key" ON "IdempotencyRecord"("namespace", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOutcomeEvent_eventId_key" ON "PaymentOutcomeEvent"("eventId");

-- CreateIndex
CREATE INDEX "PaymentOutcomeEvent_transactionId_occurredAt_idx" ON "PaymentOutcomeEvent"("transactionId", "occurredAt");

-- CreateIndex
CREATE INDEX "PaymentOutcomeEvent_sourceCredentialId_idx" ON "PaymentOutcomeEvent"("sourceCredentialId");

-- CreateIndex
CREATE UNIQUE INDEX "FraudFeedback_eventId_key" ON "FraudFeedback"("eventId");

-- CreateIndex
CREATE INDEX "FraudFeedback_transactionId_createdAt_idx" ON "FraudFeedback"("transactionId", "createdAt");

-- CreateIndex
CREATE INDEX "FraudFeedback_label_idx" ON "FraudFeedback"("label");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_eventId_key" ON "AuditLog"("eventId");

-- CreateIndex
CREATE INDEX "AuditLog_eventType_createdAt_idx" ON "AuditLog"("eventType", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_resourceType_resourceId_idx" ON "AuditLog"("resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationRequestLog_requestId_key" ON "IntegrationRequestLog"("requestId");

-- CreateIndex
CREATE INDEX "IntegrationRequestLog_createdAt_idx" ON "IntegrationRequestLog"("createdAt");

-- CreateIndex
CREATE INDEX "IntegrationRequestLog_credentialId_createdAt_idx" ON "IntegrationRequestLog"("credentialId", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationRequestLog_resultCategory_httpStatus_idx" ON "IntegrationRequestLog"("resultCategory", "httpStatus");

-- CreateIndex
CREATE INDEX "IntegrationRequestLog_operation_idx" ON "IntegrationRequestLog"("operation");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_sourceCredentialId_fkey" FOREIGN KEY ("sourceCredentialId") REFERENCES "ApiCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankConfig" ADD CONSTRAINT "BankConfig_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiCredential" ADD CONSTRAINT "ApiCredential_rotatedFromId_fkey" FOREIGN KEY ("rotatedFromId") REFERENCES "ApiCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiCredential" ADD CONSTRAINT "ApiCredential_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdempotencyRecord" ADD CONSTRAINT "IdempotencyRecord_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOutcomeEvent" ADD CONSTRAINT "PaymentOutcomeEvent_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOutcomeEvent" ADD CONSTRAINT "PaymentOutcomeEvent_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "RiskAssessment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOutcomeEvent" ADD CONSTRAINT "PaymentOutcomeEvent_sourceCredentialId_fkey" FOREIGN KEY ("sourceCredentialId") REFERENCES "ApiCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudFeedback" ADD CONSTRAINT "FraudFeedback_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudFeedback" ADD CONSTRAINT "FraudFeedback_sourceCredentialId_fkey" FOREIGN KEY ("sourceCredentialId") REFERENCES "ApiCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FraudFeedback" ADD CONSTRAINT "FraudFeedback_recordedByUserId_fkey" FOREIGN KEY ("recordedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationRequestLog" ADD CONSTRAINT "IntegrationRequestLog_credentialId_fkey" FOREIGN KEY ("credentialId") REFERENCES "ApiCredential"("id") ON DELETE SET NULL ON UPDATE CASCADE;
