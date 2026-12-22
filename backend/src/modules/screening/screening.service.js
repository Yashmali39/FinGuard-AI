import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";
import { hashCanonicalPayload } from "../../utils/canonicalJson.js";
import { generateCaseNumber } from "../../utils/caseNumber.js";
import { evaluateTransactionFraud } from "../fraud/fraud.service.js";
import {
  evaluateAuthoritativeControls,
  evaluateHybridRiskDecision,
  getActiveRiskPolicy,
} from "../policy/policy.service.js";
import {
  acquireIdempotencySlot,
  finalizeIdempotencyInTx,
  markIdempotencyFailed,
} from "./idempotency.service.js";

/**
 * Derives 0-23 transaction hour deterministically from occurredAt using the
 * configured deployment timezone (default Asia/Kolkata).
 */
export const deriveHourInTimezone = (date, timeZone = env.SCREENING_HOUR_TIMEZONE) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const parsed = Number.parseInt(hourStr, 10);
  return parsed === 24 ? 0 : parsed;
};

const normalizeOptionalBoolean = (val) => (typeof val === "boolean" ? val : null);

/**
 * Builds canonical request payload for fingerprinting.
 * For sandbox playground requests with omitted optional externalTransactionId/occurredAt,
 * preserves null in the fingerprint so retries with the same Idempotency-Key match cleanly.
 */
const buildCanonicalRequestObject = (
  input,
  { externalTransactionIdForHash, occurredAtForHash }
) => ({
  externalTransactionId: externalTransactionIdForHash,
  amount: input.amount,
  currency: input.currency,
  transactionType: input.transactionType,
  senderToken: input.senderToken,
  receiverToken: input.receiverToken,
  occurredAt: occurredAtForHash,
  deviceType: input.deviceType,
  deviceId: input.deviceId || null,
  ipAddress: input.ipAddress || null,
  location: input.location
    ? {
        city: input.location.city || null,
        state: input.location.state || null,
        country: input.location.country || null,
      }
    : null,
  context: {
    isForeignIp: normalizeOptionalBoolean(input.context?.isForeignIp),
    locationMismatch: normalizeOptionalBoolean(input.context?.locationMismatch),
  },
});

/**
 * Computes provably equivalent pre-hardening (commit 6d2b3ae) request hashes so
 * existing migrated IdempotencyRecord and Transaction entries replay safely without
 * overwriting stored hashes or accepting conflicting payloads.
 *
 * Explicit backward-compatibility scope & limitations (P2-R01):
 * 1) Omitted `context` object (`input.context === undefined`): Under 6d2b3ae, this
 *    exclusively hashed `context: null` (distinct from any `{ ... }` object), so
 *    equivalency is provable for external requests and for sandbox requests supplying
 *    explicit `externalTransactionId` and `occurredAt`.
 * 2) Partial `context` objects (e.g. `{}` or `{ isForeignIp: true }` without
 *    `locationMismatch`): 6d2b3ae coerced omitted indicators inside `context` via
 *    `Boolean(undefined) === false`, collapsing missing indicators into the same SHA-256
 *    digest as explicit `false`. Those cannot be distinguished from explicit `false` and
 *    are intentionally excluded so conflicting payloads are never silently accepted.
 * 3) Sandbox requests stored under 6d2b3ae with omitted `externalTransactionId` or
 *    omitted `occurredAt`: 6d2b3ae hashed server-generated values directly into
 *    `requestHash`. Equivalency cannot be re-verified on retry; normalized
 *    `serviceIdentity` ensures retries still match the existing `IdempotencyRecord` and
 *    fail closed with 409 rather than silently executing a duplicate transaction.
 */
const buildLegacyPreHardeningRequestHashes = (
  input,
  { isSandbox, normalizedSandboxExplicitId, externalTransactionId, occurredAtIso }
) => {
  if (isSandbox && (!normalizedSandboxExplicitId || !input.occurredAt)) {
    return [];
  }

  if (input.context !== undefined) {
    return [];
  }

  const legacyCanonicalPayload = {
    externalTransactionId: isSandbox ? normalizedSandboxExplicitId : externalTransactionId,
    amount: input.amount,
    currency: input.currency,
    transactionType: input.transactionType,
    senderToken: input.senderToken,
    receiverToken: input.receiverToken,
    occurredAt: occurredAtIso,
    deviceType: input.deviceType,
    deviceId: input.deviceId || null,
    ipAddress: input.ipAddress || null,
    location: input.location
      ? {
          city: input.location.city || null,
          state: input.location.state || null,
          country: input.location.country || null,
        }
      : null,
    context: null,
  };

  return [hashCanonicalPayload(legacyCanonicalPayload)];
};

const parseExplanationJson = (raw) => {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { explanation: raw };
  }
};

const EXTERNAL_REASON_CODE_DESCRIPTIONS = {
  HIGH_TRANSACTION_VELOCITY: "Elevated short-window transaction frequency detected",
  ELEVATED_TRANSACTION_VELOCITY: "Moderate short-window transaction frequency detected",
  UNUSUAL_AMOUNT: "Transaction amount exceeds typical baseline thresholds",
  CRITICAL_AMOUNT: "Transaction amount triggers critical deterministic value safeguard",
  LARGE_NEW_BENEFICIARY_TRANSFER: "High-value transfer to first-time beneficiary",
  NEW_BENEFICIARY: "Transfer to first-time beneficiary",
  ODD_HOURS_HIGH_VALUE: "High-value transfer during off-peak hours",
  FOREIGN_IP_RISK: "Foreign or anonymizing IP context reported",
  LOCATION_MISMATCH: "Geolocation mismatch context reported",
  UNKNOWN_RISK_CONTEXT: "Incomplete risk context indicators required conservative review",
  MODEL_FEATURE_UNSUPPORTED_CATEGORY: "Input category outside active model feature vocabulary",
  CRITICAL_FALLBACK_SAFEGUARD: "Deterministic critical risk safeguard triggered",
  CONSERVATIVE_FALLBACK_STEP_UP_FLOOR: "Conservative fallback verification threshold applied",
  POLICY_SCORE_DECLINE_THRESHOLD: "Configured risk policy decline threshold reached",
  VERIFICATION_FIRST_STEP_UP: "Configured risk policy recommends additional customer verification",
  SUSPECTED_STEP_UP_BAND: "Transaction falls within policy step-up verification band",
  CONSERVATIVE_DEGRADATION_STEP_UP: "Conservative step-up required under degraded risk evaluation",
  LOW_RISK_BELOW_SUSPICION_THRESHOLD: "Transaction risk score within policy approval range",
  AUTHORITATIVE_BANK_CONTROL: "Authoritative banking restriction applied",
  ML_UNREACHABLE: "Evaluated via deterministic fallback rules (ML service unavailable)",
  ML_TIMEOUT: "Evaluated via deterministic fallback rules (ML service timed out)",
  ML_HTTP_ERROR: "Evaluated via deterministic fallback rules (ML service error)",
  ML_INCOMPATIBLE_CONTRACT: "Evaluated via deterministic fallback rules (ML schema mismatch)",
  MODEL_CONTRACT_REJECTED: "Evaluated via deterministic fallback rules (feature contract rejected)",
};

export const buildExternalExplanationText = ({
  decision = "APPROVE",
  riskClassification = null,
  reasonCodes = [],
  evaluationSource = "ML",
} = {}) => {
  const highLevelSummaries = Array.from(new Set(Array.isArray(reasonCodes) ? reasonCodes : []))
    .map((code) => EXTERNAL_REASON_CODE_DESCRIPTIONS[code])
    .filter(Boolean);

  const sourcePrefix =
    evaluationSource === "ML"
      ? "Automated ML risk screening"
      : evaluationSource === "CONSERVATIVE_DEGRADED_RULES"
        ? "Conservative degraded rule screening"
        : "Deterministic fallback rule screening";

  const tierLabel =
    riskClassification || (decision === "APPROVE" ? "LOW_RISK" : "SUSPECTED");

  if (highLevelSummaries.length > 0) {
    return `${sourcePrefix} (${tierLabel} -> ${decision}): ${highLevelSummaries.join("; ")}.`;
  }

  return `${sourcePrefix} (${tierLabel} -> ${decision}): Evaluated under active single-bank risk policy.`;
};

export const EXTERNAL_SCREENING_RESPONSE_ALLOWLIST = Object.freeze([
  "assessmentId",
  "screeningId",
  "externalTransactionId",
  "transactionId",
  "referenceNumber",
  "status",
  "decision",
  "screeningDecision",
  "riskClassification",
  "paymentOutcome",
  "verifiedFraudLabel",
  "riskScore",
  "riskCategory",
  "confidence",
  "confidenceAvailable",
  "calibratedProbability",
  "requiresAuth",
  "reasonCodes",
  "indicators",
  "unknownRiskIndicators",
  "decisionReason",
  "explanation",
  "modelName",
  "modelVersion",
  "featureSchemaVersion",
  "policyVersion",
  "evaluationSource",
  "explanationStatus",
  "isFallback",
  "isSandbox",
  "ingestionSource",
  "isReplay",
  "isDuplicate",
  "alertId",
  "caseNumber",
  "evaluatedAt",
  "timestamp",
  "processingTimeMs",
]);

export const sanitizeExternalScreeningResponse = (body) => {
  if (!body || typeof body !== "object") return body;

  const allowlisted = {};
  for (const field of EXTERNAL_SCREENING_RESPONSE_ALLOWLIST) {
    if (field in body) {
      allowlisted[field] = body[field];
    }
  }

  const decision = allowlisted.decision || allowlisted.screeningDecision || "APPROVE";
  const riskClassification = allowlisted.riskClassification || allowlisted.riskCategory;
  const reasonCodes = Array.isArray(allowlisted.reasonCodes) ? allowlisted.reasonCodes : [];
  const evaluationSource =
    allowlisted.evaluationSource || (allowlisted.isFallback ? "RULES_FALLBACK" : "ML");

  const safeText = buildExternalExplanationText({
    decision,
    riskClassification,
    reasonCodes,
    evaluationSource,
  });

  allowlisted.reasonCodes = reasonCodes;
  allowlisted.indicators = [];
  allowlisted.unknownRiskIndicators = Array.isArray(allowlisted.unknownRiskIndicators)
    ? allowlisted.unknownRiskIndicators
    : [];
  allowlisted.decisionReason = safeText;
  allowlisted.explanation = safeText;
  allowlisted.verifiedFraudLabel = allowlisted.verifiedFraudLabel || "UNKNOWN";
  return allowlisted;
};

const formatScreeningResponse = ({
  transaction,
  riskAssessment,
  alert = null,
  fraudCase = null,
  processingTimeMs,
  isReplay = false,
  includeDetailedExplanations = false,
}) => {
  const details = parseExplanationJson(riskAssessment.explanation);
  const decision = transaction.screeningDecision || details.decision || "APPROVE";
  const riskClassification =
    riskAssessment.riskClassification ||
    details.riskClassification ||
    (decision === "APPROVE" ? "LOW_RISK" : "SUSPECTED");
  const modelName =
    riskAssessment.modelName ||
    details.modelName ||
    (details.isFallback ? "deterministic_fallback_rules" : "banking_fraud_rf");
  const evaluationSource =
    riskAssessment.evaluationSource || (details.isFallback ? "RULES_FALLBACK" : "ML");
  const reasonCodes = Array.isArray(details.reasonCodes) ? details.reasonCodes : [];

  const externalSafeExplanation = buildExternalExplanationText({
    decision,
    riskClassification,
    reasonCodes,
    evaluationSource,
  });

  const internalOrExternalExplanation = includeDetailedExplanations
    ? details.explanation || riskAssessment.explanation
    : externalSafeExplanation;

  const base = {
    assessmentId: riskAssessment.id,
    screeningId: riskAssessment.id,
    externalTransactionId: transaction.transactionId,
    transactionId: transaction.transactionId,
    referenceNumber: transaction.referenceNumber,
    status: transaction.status,
    decision,
    screeningDecision: decision,
    riskClassification,
    paymentOutcome: transaction.paymentOutcome,
    verifiedFraudLabel: "UNKNOWN",
    riskScore: riskAssessment.riskScore,
    riskCategory: riskAssessment.prediction,
    confidence: riskAssessment.confidence ?? null,
    confidenceAvailable:
      riskAssessment.confidence !== null && riskAssessment.confidence !== undefined,
    calibratedProbability: false,
    requiresAuth: decision === "STEP_UP",
    reasonCodes,
    indicators: includeDetailedExplanations
      ? Array.isArray(details.indicators)
        ? details.indicators
        : []
      : [],
    unknownRiskIndicators: Array.isArray(details.unknownRiskIndicators)
      ? details.unknownRiskIndicators
      : [],
    decisionReason: internalOrExternalExplanation,
    explanation: internalOrExternalExplanation,
    modelName,
    modelVersion: riskAssessment.modelVersion,
    featureSchemaVersion:
      riskAssessment.featureSchemaVersion || details.featureSchemaVersion || null,
    policyVersion: riskAssessment.policyVersion ?? details.policyVersion ?? null,
    evaluationSource,
    explanationStatus:
      riskAssessment.explanationStatus ||
      details.explanationStatus ||
      (details.isFallback ? "UNAVAILABLE_FALLBACK" : "UNAVAILABLE"),
    isFallback: Boolean(details.isFallback),
    isSandbox: Boolean(transaction.isSandbox),
    ingestionSource: transaction.ingestionSource,
    isReplay,
    isDuplicate: isReplay,
    alertId: alert?.id || null,
    caseNumber: fraudCase?.caseNumber || null,
    evaluatedAt: riskAssessment.evaluatedAt.toISOString(),
    timestamp: transaction.createdAt.toISOString(),
    processingTimeMs,
  };

  if (includeDetailedExplanations && riskAssessment.mlExplanations) {
    base.mlExplanations = riskAssessment.mlExplanations;
  }

  return includeDetailedExplanations ? base : sanitizeExternalScreeningResponse(base);
};

const fetchCommittedTransaction = async (externalTransactionId) => {
  return prisma.transaction.findUnique({
    where: { transactionId: externalTransactionId },
    include: {
      riskAssessment: true,
      alerts: {
        include: { fraudCase: true },
        orderBy: { createdAt: "asc" },
      },
    },
  });
};

const buildReplayFromCommitted = (committedTx, acceptableRequestHashes, isSandbox) => {
  if (committedTx.isSandbox !== isSandbox) {
    throw new ApiError(
      409,
      "Transaction identifier belongs to a different execution environment.",
      { errorCode: "TRANSACTION_NAMESPACE_CONFLICT" }
    );
  }

  if (!committedTx.requestHash) {
    throw new ApiError(
      409,
      "Transaction identifier already exists without a verifiable request fingerprint (legacy or historical record) and cannot be replayed.",
      { errorCode: "LEGACY_TRANSACTION_CONFLICT" }
    );
  }

  const accepted = Array.isArray(acceptableRequestHashes)
    ? acceptableRequestHashes
    : [acceptableRequestHashes];

  if (!accepted.includes(committedTx.requestHash)) {
    throw new ApiError(
      409,
      "Transaction identifier was already screened with a different request payload.",
      { errorCode: "DUPLICATE_TRANSACTION_CONFLICT" }
    );
  }

  if (!committedTx.riskAssessment) {
    throw new ApiError(
      409,
      "Transaction identifier exists without a completed risk assessment.",
      { errorCode: "INCOMPLETE_TRANSACTION_STATE" }
    );
  }

  const firstAlert = committedTx.alerts?.[0] || null;
  return {
    transaction: committedTx,
    riskAssessment: committedTx.riskAssessment,
    responseBody: formatScreeningResponse({
      transaction: committedTx,
      riskAssessment: committedTx.riskAssessment,
      alert: firstAlert,
      fraudCase: firstAlert?.fraudCase || null,
      processingTimeMs: 0,
      isReplay: true,
      includeDetailedExplanations: isSandbox,
    }),
  };
};

/**
 * Executes standardized transaction screening for either external banking services
 * or the ADMIN-only sandbox playground.
 *
 * Historical feature policy (Phase 2):
 * - Velocity, amount sum, and beneficiary novelty are derived inside a single short
 *   read-only REPEATABLE READ PostgreSQL snapshot covering committed records in
 *   [occurredAt - 60m, occurredAt] (strictly isolated by isSandbox & ingestionSource) and
 *   deduplicated active PROCESSING IdempotencyRecord leases (GROUP BY externalTransactionId
 *   with conservative MAX(amount), excluding records already committed in Transaction).
 * - All DB transactions and snapshot connections close cleanly BEFORE calling ML inference.
 */
export const screenTransaction = async (
  validatedBody,
  {
    isSandbox = false,
    idempotencyKey,
    serviceCredential = null,
    adminUser = null,
    operation = "POST /api/v1/screening/evaluate",
    leaseMs = env.IDEMPOTENCY_LEASE_MS,
    waitMs = env.IDEMPOTENCY_WAIT_MS,
    evaluateFraudFn = evaluateTransactionFraud,
    beforeInFlightSnapshotHook = null,
  } = {}
) => {
  const startedAt = Date.now();
  const rawExternalId = validatedBody.externalTransactionId;
  const normalizedSandboxExplicitId =
    rawExternalId && isSandbox
      ? rawExternalId.toUpperCase().startsWith("SBX-")
        ? rawExternalId
        : `SBX-${rawExternalId}`
      : null;

  const externalTransactionId = isSandbox
    ? normalizedSandboxExplicitId || `SBX-${crypto.randomUUID().slice(0, 12).toUpperCase()}`
    : rawExternalId;

  const occurredAt = validatedBody.occurredAt
    ? new Date(validatedBody.occurredAt)
    : new Date();
  const occurredAtIso = occurredAt.toISOString();

  const namespace = isSandbox ? "SANDBOX:PLAYGROUND_SCREENING" : "SANDBOX:EXTERNAL_SCREENING";
  const serviceIdentity = isSandbox
    ? `admin:${adminUser?.id || "admin"}`
    : serviceCredential?.serviceIdentity || "external-service";

  const canonicalPayload = buildCanonicalRequestObject(validatedBody, {
    externalTransactionIdForHash: isSandbox
      ? normalizedSandboxExplicitId
      : externalTransactionId,
    occurredAtForHash: validatedBody.occurredAt ? occurredAtIso : null,
  });
  const requestHash = hashCanonicalPayload(canonicalPayload);
  const legacyRequestHashes = buildLegacyPreHardeningRequestHashes(validatedBody, {
    isSandbox,
    normalizedSandboxExplicitId,
    externalTransactionId,
    occurredAtIso,
  });
  const acceptableRequestHashes = [requestHash, ...legacyRequestHashes];

  let slot = null;
  if (idempotencyKey) {
    slot = await acquireIdempotencySlot({
      namespace,
      idempotencyKey,
      serviceIdentity,
      operation,
      requestHash,
      acceptableRequestHashes,
      externalTransactionId,
      senderToken: validatedBody.senderToken,
      amount: validatedBody.amount,
      occurredAt,
      leaseMs,
      waitMs,
    });

    if (slot.mode === "REPLAY") {
      const replayBody = isSandbox
        ? slot.responseBody
        : sanitizeExternalScreeningResponse(slot.responseBody);
      return {
        ...replayBody,
        isReplay: true,
        isDuplicate: true,
      };
    }
  }

  try {
    const velocityWindowStart = new Date(occurredAt.getTime() - 60 * 60 * 1000);
    const historyFilter = isSandbox
      ? { isSandbox: true, ingestionSource: "SANDBOX_PLAYGROUND" }
      : { isSandbox: false, ingestionSource: "REALTIME_SCREENING" };

    // Derive committed history + deduplicated active in-flight leases from one consistent
    // PostgreSQL MVCC snapshot (REPEATABLE READ) so concurrent commits are neither missed
    // nor double-counted, and release the snapshot before invoking ML inference.
    const snapshot = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;

        const committedTx = await tx.transaction.findUnique({
          where: { transactionId: externalTransactionId },
          include: {
            riskAssessment: true,
            alerts: {
              include: { fraudCase: true },
              orderBy: { createdAt: "asc" },
            },
          },
        });

        if (committedTx) {
          return { existingTx: committedTx };
        }

        const activePolicy = await getActiveRiskPolicy(tx);

        const [committedAgg, priorTransfersToRecipient] = await Promise.all([
          tx.transaction.aggregate({
            where: {
              ...historyFilter,
              senderAccountNumber: validatedBody.senderToken,
              transactionId: { not: externalTransactionId },
              occurredAt: {
                gte: velocityWindowStart,
                lte: occurredAt,
              },
            },
            _count: { _all: true },
            _sum: { amount: true },
          }),
          tx.transaction.count({
            where: {
              ...historyFilter,
              senderAccountNumber: validatedBody.senderToken,
              receiverAccountNumber: validatedBody.receiverToken,
              transactionId: { not: externalTransactionId },
              occurredAt: { lte: occurredAt },
            },
          }),
        ]);

        if (typeof beforeInFlightSnapshotHook === "function") {
          await beforeInFlightSnapshotHook();
        }

        const now = new Date();
        const excludeSlotId = slot?.recordId || "__no_slot__";
        // Prisma DateTime columns use TIMESTAMP(3) (UTC without tz); convert timestamptz params explicitly to UTC.
        const inFlightRows = await tx.$queryRaw`
          SELECT
            dedup."externalTransactionId",
            dedup."maxAmount"::text AS "amount"
          FROM (
            SELECT
              COALESCE(ir."externalTransactionId", 'id:' || ir."id") AS "dedupKey",
              MAX(ir."externalTransactionId") AS "externalTransactionId",
              COALESCE(MAX(ir."amount"), 0) AS "maxAmount"
            FROM "IdempotencyRecord" ir
            WHERE ir."namespace" = ${namespace}
              AND ir."senderToken" = ${validatedBody.senderToken}
              AND ir."status" = 'PROCESSING'
              AND ir."leaseExpiresAt" > (${now}::timestamptz AT TIME ZONE 'UTC')
              AND ir."id" <> ${excludeSlotId}
              AND (
                ir."externalTransactionId" IS NULL
                OR (
                  ir."externalTransactionId" <> ${externalTransactionId}
                  AND NOT EXISTS (
                    SELECT 1
                    FROM "Transaction" t
                    WHERE t."transactionId" = ir."externalTransactionId"
                  )
                )
              )
              AND ir."occurredAt" >= (${velocityWindowStart}::timestamptz AT TIME ZONE 'UTC')
              AND ir."occurredAt" <= (${occurredAt}::timestamptz AT TIME ZONE 'UTC')
            GROUP BY COALESCE(ir."externalTransactionId", 'id:' || ir."id")
          ) dedup
        `;

        return {
          existingTx: null,
          activePolicy,
          committedVelocityCount: committedAgg._count?._all || 0,
          committedAmountSum: committedAgg._sum?.amount
            ? new Prisma.Decimal(committedAgg._sum.amount)
            : new Prisma.Decimal(0),
          priorTransfersToRecipient,
          inFlightCount: inFlightRows.length,
          inFlightAmountSum: inFlightRows.reduce(
            (acc, row) => acc.plus(new Prisma.Decimal(row.amount || "0")),
            new Prisma.Decimal(0)
          ),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      }
    );

    if (snapshot.existingTx) {
      const replay = buildReplayFromCommitted(
        snapshot.existingTx,
        acceptableRequestHashes,
        isSandbox
      );
      if (slot) {
        await prisma.$transaction(async (tx) => {
          await finalizeIdempotencyInTx(tx, {
            recordId: slot.recordId,
            attemptToken: slot.attemptToken,
            transactionId: replay.transaction.id,
            assessmentId: replay.riskAssessment.id,
            responseStatus: 200,
            responseBody: replay.responseBody,
          });
        });
      }
      return replay.responseBody;
    }

    const velocityLastHour = snapshot.committedVelocityCount + snapshot.inFlightCount;
    const amountSumLastHour = snapshot.committedAmountSum.plus(snapshot.inFlightAmountSum);
    const isNewBeneficiary = snapshot.priorTransfersToRecipient === 0 ? 1 : 0;
    const activeConcurrentSlotsCount = snapshot.inFlightCount;
    const hour = deriveHourInTimezone(occurredAt);

    const isForeignIp =
      typeof validatedBody.context?.isForeignIp === "boolean"
        ? validatedBody.context.isForeignIp
          ? 1
          : 0
        : null;
    const locationMismatch =
      typeof validatedBody.context?.locationMismatch === "boolean"
        ? validatedBody.context.locationMismatch
          ? 1
          : 0
        : null;

    const unknownIndicators = [
      ...(isForeignIp === null ? ["isForeignIp"] : []),
      ...(locationMismatch === null ? ["locationMismatch"] : []),
    ];

    const features = {
      amount: Number(validatedBody.amount),
      transactionType: validatedBody.transactionType,
      hour,
      velocityLastHour,
      amountSumLastHour: Number(amountSumLastHour.toFixed(2)),
      isNewBeneficiary,
      deviceType: validatedBody.deviceType,
      isForeignIp,
      locationMismatch,
    };

    const activePolicy = snapshot.activePolicy;
    const authoritativeControls = evaluateAuthoritativeControls(validatedBody);

    // Execute ML inference / conservative fallback OUTSIDE any DB transaction
    const evaluation = await evaluateFraudFn(features, {
      unknownIndicators,
      policy: activePolicy,
      authoritativeControls,
    });

    if (
      !evaluation ||
      typeof evaluation.riskScore !== "number" ||
      !Number.isFinite(evaluation.riskScore)
    ) {
      throw new ApiError(
        503,
        "Fraud screening service could not produce a valid risk assessment.",
        { errorCode: "SCREENING_EVALUATION_UNAVAILABLE", retryable: true }
      );
    }

    const hybrid = evaluateHybridRiskDecision({
      scoreInfo: evaluation,
      policy: activePolicy,
      authoritativeControls,
    });

    const screeningDecision = hybrid.decision;
    let monitoringStatus = "SCREENED";
    if (screeningDecision === "STEP_UP") {
      monitoringStatus = "UNDER_REVIEW";
    } else if (screeningDecision === "DECLINE") {
      monitoringStatus = "REJECTED";
    }

    const referenceNumber = `REF-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;

    const committed = await prisma.$transaction(async (tx) => {
      const transactionRecord = await tx.transaction.create({
        data: {
          transactionId: externalTransactionId,
          referenceNumber,
          senderAccountNumber: validatedBody.senderToken,
          receiverAccountNumber: validatedBody.receiverToken,
          amount: new Prisma.Decimal(validatedBody.amount),
          currency: validatedBody.currency,
          transactionType: validatedBody.transactionType,
          deviceId: validatedBody.deviceId || null,
          deviceType: validatedBody.deviceType,
          ipAddress: validatedBody.ipAddress || null,
          city: validatedBody.location?.city || null,
          state: validatedBody.location?.state || null,
          country: validatedBody.location?.country || null,
          status: monitoringStatus,
          screeningDecision,
          paymentOutcome: "UNKNOWN",
          ingestionSource: isSandbox ? "SANDBOX_PLAYGROUND" : "REALTIME_SCREENING",
          isSandbox,
          occurredAt,
          requestHash,
          sourceCredentialId: serviceCredential?.id || null,
        },
      });

      const explanationPayload = JSON.stringify({
        decision: hybrid.decision,
        riskClassification: hybrid.riskClassification,
        verifiedFraudLabel: hybrid.verifiedFraudLabel,
        policyId: activePolicy.id,
        policyVersion: activePolicy.version,
        policyThresholds: {
          suspicionThreshold: activePolicy.suspicionThreshold,
          scoreBasedDeclineEnabled: activePolicy.scoreBasedDeclineEnabled,
          declineThreshold: activePolicy.declineThreshold,
        },
        policyReasonCodes: hybrid.policyReasonCodes,
        reasonCodes: hybrid.reasonCodes,
        indicators: evaluation.indicators || [],
        unknownRiskIndicators: evaluation.unknownRiskIndicators || [],
        explanation: evaluation.explanation,
        isFallback: Boolean(evaluation.isFallback),
        evaluationSource:
          evaluation.evaluationSource || (evaluation.isFallback ? "RULES_FALLBACK" : "ML"),
        explanationStatus:
          evaluation.explanationStatus || (evaluation.isFallback ? "UNAVAILABLE_FALLBACK" : "UNAVAILABLE"),
        modelName:
          evaluation.modelName ||
          (evaluation.isFallback ? "deterministic_fallback_rules" : "banking_fraud_rf"),
        featureSchemaVersion: evaluation.featureSchemaVersion || "banking_features_v1.0",
        rawRiskScore: hybrid.rawRiskScore,
        criticalRuleTriggered: Boolean(evaluation.criticalRuleTriggered),
        concurrentInFlightCount: activeConcurrentSlotsCount,
        featuresUsed: features,
      });

      const riskAssessment = await tx.riskAssessment.create({
        data: {
          transactionId: transactionRecord.id,
          riskScore: hybrid.riskScore,
          prediction: hybrid.prediction,
          riskClassification: hybrid.riskClassification,
          confidence:
            typeof evaluation.confidence === "number" ? evaluation.confidence : null,
          modelName:
            evaluation.modelName ||
            (evaluation.isFallback ? "deterministic_fallback_rules" : "banking_fraud_rf"),
          modelVersion: evaluation.modelVersion,
          featureSchemaVersion: evaluation.featureSchemaVersion || "banking_features_v1.0",
          policyId: activePolicy.id,
          policyVersion: activePolicy.version,
          evaluationSource:
            evaluation.evaluationSource || (evaluation.isFallback ? "RULES_FALLBACK" : "ML"),
          explanationStatus:
            evaluation.explanationStatus ||
            (evaluation.isFallback ? "UNAVAILABLE_DEGRADED" : "UNAVAILABLE"),
          explanation: explanationPayload,
          mlExplanations: evaluation.explanations || null,
        },
      });

      let alertRecord = null;
      let fraudCaseRecord = null;

      if (screeningDecision === "DECLINE") {
        const assignee = await tx.user.findFirst({
          where: {
            isActive: true,
            role: { in: ["ANALYST", "MANAGER", "ADMIN"] },
          },
          orderBy: { role: "asc" },
        });

        const severity = hybrid.riskScore >= 85 ? "CRITICAL" : "HIGH";

        alertRecord = await tx.alert.create({
          data: {
            transactionId: transactionRecord.id,
            assignedToId: assignee?.id || null,
            severity,
            status: "OPEN",
            generatedBy: evaluation.isFallback ? "RULE_ENGINE" : "AI_MODEL",
            reason: evaluation.explanation,
          },
        });

        fraudCaseRecord = await tx.fraudCase.create({
          data: {
            caseNumber: generateCaseNumber(),
            alertId: alertRecord.id,
            assignedToId: assignee?.id || null,
            priority: severity === "CRITICAL" ? "URGENT" : "HIGH",
            status: "OPEN",
            description: `Flagged high-risk transaction ${externalTransactionId} (Risk Score: ${hybrid.riskScore}/100, Policy v${activePolicy.version}): ${evaluation.explanation}`,
          },
        });
      }

      const responseBody = formatScreeningResponse({
        transaction: transactionRecord,
        riskAssessment,
        alert: alertRecord,
        fraudCase: fraudCaseRecord,
        processingTimeMs: Date.now() - startedAt,
        isReplay: false,
        includeDetailedExplanations: isSandbox,
      });

      if (slot) {
        await finalizeIdempotencyInTx(tx, {
          recordId: slot.recordId,
          attemptToken: slot.attemptToken,
          transactionId: transactionRecord.id,
          assessmentId: riskAssessment.id,
          responseStatus: 200,
          responseBody,
        });
      }

      return responseBody;
    });

    return committed;
  } catch (err) {
    if (err.code === "P2002") {
      const committedTx = await fetchCommittedTransaction(externalTransactionId);
      if (committedTx) {
        try {
          const replay = buildReplayFromCommitted(
            committedTx,
            acceptableRequestHashes,
            isSandbox
          );
          if (slot) {
            await prisma.$transaction(async (tx) => {
              await finalizeIdempotencyInTx(tx, {
                recordId: slot.recordId,
                attemptToken: slot.attemptToken,
                transactionId: replay.transaction.id,
                assessmentId: replay.riskAssessment.id,
                responseStatus: 200,
                responseBody: replay.responseBody,
              });
            });
          }
          return replay.responseBody;
        } catch (replayErr) {
          if (slot) await markIdempotencyFailed(slot.recordId, slot.attemptToken);
          throw replayErr;
        }
      }
    }

    if (slot) {
      await markIdempotencyFailed(slot.recordId, slot.attemptToken);
    }
    throw err;
  }
};
