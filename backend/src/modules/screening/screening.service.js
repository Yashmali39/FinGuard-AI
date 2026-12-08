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

const buildCanonicalRequestObject = (input, externalTransactionId, occurredAtIso) => ({
  externalTransactionId,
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
  context: input.context
    ? {
        isForeignIp: Boolean(input.context.isForeignIp),
        locationMismatch: Boolean(input.context.locationMismatch),
      }
    : null,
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
    requiresAuth: decision === "STEP_UP",
    reasonCodes: Array.isArray(details.reasonCodes) ? details.reasonCodes : [],
    indicators: Array.isArray(details.indicators) ? details.indicators : [],
    decisionReason: details.explanation || riskAssessment.explanation,
    explanation: details.explanation || riskAssessment.explanation,
    modelVersion: riskAssessment.modelVersion,
    evaluationSource: riskAssessment.evaluationSource || (details.isFallback ? "RULES_FALLBACK" : "ML"),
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
  const externalTransactionId = isSandbox
    ? rawExternalId
      ? rawExternalId.toUpperCase().startsWith("SBX-")
        ? rawExternalId
        : `SBX-${rawExternalId}`
      : `SBX-${crypto.randomUUID().slice(0, 12).toUpperCase()}`
    : rawExternalId;

  const occurredAt = validatedBody.occurredAt
    ? new Date(validatedBody.occurredAt)
    : new Date();
  const occurredAtIso = occurredAt.toISOString();

  const namespace = isSandbox ? "SANDBOX_SCREENING" : "EXTERNAL_SCREENING";
  const serviceIdentity = isSandbox
    ? `admin-playground:${adminUser?.id || "admin"}`
    : serviceCredential?.serviceIdentity || "external-service";

  const canonicalPayload = buildCanonicalRequestObject(
    validatedBody,
    externalTransactionId,
    occurredAtIso
  );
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
    // Secondary guard: prevent duplicate logical transaction across different idempotency keys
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

    // Derive server-side historical velocity & beneficiary novelty (isolated by sandbox flag)
    const velocityWindowStart = new Date(occurredAt.getTime() - 60 * 60 * 1000);
    const historyFilter = isSandbox
      ? { isSandbox: true }
      : {
          isSandbox: false,
          ingestionSource: { in: ["REALTIME_SCREENING", "LEGACY_PHASE1"] },
        };

    const [velocityCount, recentTransactions, priorTransfersToRecipient] =
      await Promise.all([
        prisma.transaction.count({
          where: {
            ...historyFilter,
            senderAccountNumber: validatedBody.senderToken,
            createdAt: { gte: velocityWindowStart },
          },
        }),
        prisma.transaction.findMany({
          where: {
            ...historyFilter,
            senderAccountNumber: validatedBody.senderToken,
            createdAt: { gte: velocityWindowStart },
          },
          select: { amount: true },
        }),
        prisma.transaction.count({
          where: {
            ...historyFilter,
            senderAccountNumber: validatedBody.senderToken,
            receiverAccountNumber: validatedBody.receiverToken,
          },
        }),
      ]);

    const amountSumLastHour = recentTransactions.reduce(
      (acc, curr) => acc.plus(new Prisma.Decimal(curr.amount)),
      new Prisma.Decimal(0)
    );

    const isNewBeneficiary = priorTransfersToRecipient === 0 ? 1 : 0;
    const hour = deriveHourInTimezone(occurredAt);

    const features = {
      amount: Number(validatedBody.amount),
      transactionType: validatedBody.transactionType,
      hour,
      velocityLastHour: velocityCount,
      amountSumLastHour: Number(amountSumLastHour.toFixed(2)),
      isNewBeneficiary,
      deviceType: validatedBody.deviceType,
      isForeignIp: validatedBody.context?.isForeignIp ? 1 : 0,
      locationMismatch: validatedBody.context?.locationMismatch ? 1 : 0,
    };

    // Execute ML inference / fallback OUTSIDE any DB transaction
    const evaluation = await evaluateFraudFn(features);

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
        explanation: evaluation.explanation,
        isFallback: Boolean(evaluation.isFallback),
        evaluationSource: evaluation.evaluationSource || (evaluation.isFallback ? "RULES_FALLBACK" : "ML"),
        criticalRuleTriggered: Boolean(evaluation.criticalRuleTriggered),
        featuresUsed: features,
      });

      const riskAssessment = await tx.riskAssessment.create({
        data: {
          transactionId: transactionRecord.id,
          riskScore: Math.round(evaluation.riskScore),
          prediction: evaluation.prediction,
          confidence: Number(evaluation.confidence ?? 0.5),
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
    // Handle concurrent race on Transaction.transactionId across different idempotency keys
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
