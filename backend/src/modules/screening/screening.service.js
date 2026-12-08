import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";
import { hashCanonicalPayload } from "../../utils/canonicalJson.js";
import { generateCaseNumber } from "../../utils/caseNumber.js";
import { evaluateTransactionFraud } from "../fraud/fraud.service.js";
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

const parseExplanationJson = (raw) => {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { explanation: raw };
  }
};

const formatScreeningResponse = ({
  transaction,
  riskAssessment,
  alert = null,
  fraudCase = null,
  processingTimeMs,
  isReplay = false,
}) => {
  const details = parseExplanationJson(riskAssessment.explanation);
  const decision = transaction.screeningDecision || details.decision || "APPROVE";

  return {
    assessmentId: riskAssessment.id,
    screeningId: riskAssessment.id,
    externalTransactionId: transaction.transactionId,
    transactionId: transaction.transactionId,
    referenceNumber: transaction.referenceNumber,
    status: transaction.status,
    decision,
    screeningDecision: decision,
    paymentOutcome: transaction.paymentOutcome,
    riskScore: riskAssessment.riskScore,
    riskCategory: riskAssessment.prediction,
    confidence: riskAssessment.confidence ?? null,
    confidenceAvailable: riskAssessment.confidence !== null && riskAssessment.confidence !== undefined,
    requiresAuth: decision === "STEP_UP",
    reasonCodes: Array.isArray(details.reasonCodes) ? details.reasonCodes : [],
    indicators: Array.isArray(details.indicators) ? details.indicators : [],
    unknownRiskIndicators: Array.isArray(details.unknownRiskIndicators)
      ? details.unknownRiskIndicators
      : [],
    decisionReason: details.explanation || riskAssessment.explanation,
    explanation: details.explanation || riskAssessment.explanation,
    modelVersion: riskAssessment.modelVersion,
    evaluationSource:
      riskAssessment.evaluationSource || (details.isFallback ? "RULES_FALLBACK" : "ML"),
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

const buildReplayFromCommitted = (committedTx, requestHash, isSandbox) => {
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

  if (committedTx.requestHash !== requestHash) {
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
    }),
  };
};

/**
 * Executes standardized transaction screening for either external banking services
 * or the ADMIN-only sandbox playground.
 *
 * Historical feature policy (Phase 2):
 * - Velocity, amount sum, and beneficiary novelty count committed REALTIME_SCREENING
 *   records (attempted screenings, not settled payments) in [occurredAt - 60m, occurredAt),
 *   strictly excluding LEGACY_PHASE1, HISTORICAL_IMPORT, and SANDBOX_PLAYGROUND.
 * - Active non-expired PROCESSING IdempotencyRecord leases in the same namespace for the
 *   same senderToken with distinct transaction IDs are included to prevent concurrent bursts
 *   from under-counting velocity without holding DB locks open across ML network calls.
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

  let slot = null;
  if (idempotencyKey) {
    slot = await acquireIdempotencySlot({
      namespace,
      idempotencyKey,
      serviceIdentity,
      operation,
      requestHash,
      externalTransactionId,
      senderToken: validatedBody.senderToken,
      amount: validatedBody.amount,
      occurredAt,
      leaseMs,
      waitMs,
    });

    if (slot.mode === "REPLAY") {
      return {
        ...slot.responseBody,
        isReplay: true,
        isDuplicate: true,
      };
    }
  }

  try {
    // Secondary guard: enforce global externalTransactionId uniqueness across services & keys
    const existingTx = await fetchCommittedTransaction(externalTransactionId);
    if (existingTx) {
      const replay = buildReplayFromCommitted(existingTx, requestHash, isSandbox);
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

    // Event-time bounded historical feature derivation (strictly isolated by source & sandbox)
    const velocityWindowStart = new Date(occurredAt.getTime() - 60 * 60 * 1000);
    const historyFilter = isSandbox
      ? { isSandbox: true, ingestionSource: "SANDBOX_PLAYGROUND" }
      : { isSandbox: false, ingestionSource: "REALTIME_SCREENING" };

    const now = new Date();
    const [
      velocityCount,
      recentTransactions,
      priorTransfersToRecipient,
      activeConcurrentSlots,
    ] = await Promise.all([
      prisma.transaction.count({
        where: {
          ...historyFilter,
          senderAccountNumber: validatedBody.senderToken,
          occurredAt: {
            gte: velocityWindowStart,
            lt: occurredAt,
          },
        },
      }),
      prisma.transaction.findMany({
        where: {
          ...historyFilter,
          senderAccountNumber: validatedBody.senderToken,
          occurredAt: {
            gte: velocityWindowStart,
            lt: occurredAt,
          },
        },
        select: { amount: true },
      }),
      prisma.transaction.count({
        where: {
          ...historyFilter,
          senderAccountNumber: validatedBody.senderToken,
          receiverAccountNumber: validatedBody.receiverToken,
          occurredAt: { lt: occurredAt },
        },
      }),
      prisma.idempotencyRecord.findMany({
        where: {
          namespace,
          senderToken: validatedBody.senderToken,
          status: "PROCESSING",
          leaseExpiresAt: { gt: now },
          ...(slot?.recordId ? { id: { not: slot.recordId } } : {}),
          externalTransactionId: { not: externalTransactionId },
          occurredAt: {
            gte: velocityWindowStart,
            lte: occurredAt,
          },
        },
        select: { amount: true },
      }),
    ]);

    const committedAmountSum = recentTransactions.reduce(
      (acc, curr) => acc.plus(new Prisma.Decimal(curr.amount)),
      new Prisma.Decimal(0)
    );
    const concurrentAmountSum = activeConcurrentSlots.reduce(
      (acc, curr) =>
        curr.amount !== null && curr.amount !== undefined
          ? acc.plus(new Prisma.Decimal(curr.amount))
          : acc,
      new Prisma.Decimal(0)
    );

    const velocityLastHour = velocityCount + activeConcurrentSlots.length;
    const amountSumLastHour = committedAmountSum.plus(concurrentAmountSum);
    const isNewBeneficiary = priorTransfersToRecipient === 0 ? 1 : 0;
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

    // Execute ML inference / conservative fallback OUTSIDE any DB transaction
    const evaluation = await evaluateFraudFn(features, { unknownIndicators });

    if (
      !evaluation ||
      !["APPROVE", "STEP_UP", "DECLINE"].includes(evaluation.decision) ||
      typeof evaluation.riskScore !== "number"
    ) {
      throw new ApiError(
        503,
        "Fraud screening service could not produce a valid risk assessment.",
        { errorCode: "SCREENING_EVALUATION_UNAVAILABLE", retryable: true }
      );
    }

    const screeningDecision = evaluation.decision;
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
        decision: evaluation.decision,
        reasonCodes: evaluation.reasonCodes || [],
        indicators: evaluation.indicators || [],
        unknownRiskIndicators: evaluation.unknownRiskIndicators || [],
        explanation: evaluation.explanation,
        isFallback: Boolean(evaluation.isFallback),
        evaluationSource:
          evaluation.evaluationSource || (evaluation.isFallback ? "RULES_FALLBACK" : "ML"),
        criticalRuleTriggered: Boolean(evaluation.criticalRuleTriggered),
        concurrentInFlightCount: activeConcurrentSlots.length,
        featuresUsed: features,
      });

      const riskAssessment = await tx.riskAssessment.create({
        data: {
          transactionId: transactionRecord.id,
          riskScore: Math.round(evaluation.riskScore),
          prediction: evaluation.prediction,
          confidence:
            typeof evaluation.confidence === "number" ? evaluation.confidence : null,
          modelVersion: evaluation.modelVersion,
          evaluationSource:
            evaluation.evaluationSource || (evaluation.isFallback ? "RULES_FALLBACK" : "ML"),
          explanation: explanationPayload,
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

        const severity = evaluation.riskScore >= 85 ? "CRITICAL" : "HIGH";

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
            description: `Flagged high-risk transaction ${externalTransactionId} (Risk Score: ${Math.round(
              evaluation.riskScore
            )}/100): ${evaluation.explanation}`,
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
          const replay = buildReplayFromCommitted(committedTx, requestHash, isSandbox);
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
