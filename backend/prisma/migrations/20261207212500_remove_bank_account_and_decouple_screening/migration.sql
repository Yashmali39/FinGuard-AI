-- CreateEnum
CREATE TYPE "ScreeningDecision" AS ENUM ('APPROVE', 'STEP_UP', 'DECLINE');

-- CreateEnum
CREATE TYPE "PaymentOutcome" AS ENUM ('UNKNOWN', 'PENDING', 'SETTLED', 'CANCELLED', 'DECLINED');

-- AlterTable: Add decoupled screeningDecision and paymentOutcome columns before enum migration
ALTER TABLE "Transaction"
ADD COLUMN "paymentOutcome" "PaymentOutcome" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN "screeningDecision" "ScreeningDecision";

-- Backfill screeningDecision for any existing OTP_REQUIRED rows before removing the enum value
UPDATE "Transaction"
SET "screeningDecision" = 'STEP_UP'::"ScreeningDecision"
WHERE "status"::text = 'OTP_REQUIRED' AND "screeningDecision" IS NULL;

-- Backfill screeningDecision from existing RiskAssessment predictions where available
UPDATE "Transaction" t
SET "screeningDecision" = CASE r."prediction"::text
    WHEN 'FRAUD' THEN 'DECLINE'::"ScreeningDecision"
    WHEN 'SUSPICIOUS' THEN 'STEP_UP'::"ScreeningDecision"
    ELSE 'APPROVE'::"ScreeningDecision"
END
FROM "RiskAssessment" r
WHERE r."transactionId" = t."id" AND t."screeningDecision" IS NULL;

-- AlterEnum: Safely migrate any OTP_REQUIRED status values to UNDER_REVIEW
BEGIN;
CREATE TYPE "TransactionStatus_new" AS ENUM ('PENDING', 'SCREENED', 'UNDER_REVIEW', 'COMPLETED', 'REJECTED');
ALTER TABLE "Transaction"
ALTER COLUMN "status" TYPE "TransactionStatus_new"
USING (
    CASE
        WHEN "status"::text = 'OTP_REQUIRED' THEN 'UNDER_REVIEW'
        ELSE "status"::text
    END
)::"TransactionStatus_new";
ALTER TYPE "TransactionStatus" RENAME TO "TransactionStatus_old";
ALTER TYPE "TransactionStatus_new" RENAME TO "TransactionStatus";
DROP TYPE "TransactionStatus_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "FraudCase" DROP CONSTRAINT "FraudCase_assignedToId_fkey";

-- AlterTable: Allow FraudCase.assignedToId to be nullable when no analyst is assigned
ALTER TABLE "FraudCase" ALTER COLUMN "assignedToId" DROP NOT NULL;

-- DropTable: Remove dummy banking BankAccount table (approved Phase 1 cleanup)
DROP TABLE "BankAccount";

-- CreateIndex
CREATE INDEX "Transaction_screeningDecision_idx" ON "Transaction"("screeningDecision");

-- CreateIndex
CREATE INDEX "Transaction_paymentOutcome_idx" ON "Transaction"("paymentOutcome");

-- AddForeignKey
ALTER TABLE "FraudCase" ADD CONSTRAINT "FraudCase_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
