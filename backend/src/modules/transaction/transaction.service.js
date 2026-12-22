import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";
import ApiError from "../../utils/ApiError.js";
import { hashCanonicalPayload } from "../../utils/canonicalJson.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { createTransactionSchema } from "./transaction.validation.js";

const ALLOWED_OUTCOME_TRANSITIONS = {
  UNKNOWN: new Set(["PENDING", "SETTLED", "CANCELLED", "DECLINED"]),
  PENDING: new Set(["SETTLED", "CANCELLED", "DECLINED"]),
  SETTLED: new Set(),
  CANCELLED: new Set(),
  DECLINED: new Set(),
};

const saveTransaction = async (transactionData) => {
  const existingTransaction = await prisma.transaction.findFirst({
    where: {
      OR: [
        { transactionId: transactionData.transactionId },
        { referenceNumber: transactionData.referenceNumber },
      ],
    },
  });

  if (existingTransaction) {
    if (existingTransaction.transactionId === transactionData.transactionId) {
      throw new ApiError(409, "Transaction ID already exists");
    }
    if (existingTransaction.referenceNumber === transactionData.referenceNumber) {
      throw new ApiError(409, "Reference number already exists");
    }
  }

  return prisma.transaction.create({
    data: {
      transactionId: transactionData.transactionId,
      referenceNumber: transactionData.referenceNumber,
      senderAccountNumber: transactionData.senderAccountNumber,
      receiverAccountNumber: transactionData.receiverAccountNumber,
      amount: new Prisma.Decimal(transactionData.amount),
      currency: transactionData.currency || "INR",
      transactionType: transactionData.transactionType,
      deviceId: transactionData.deviceId ?? null,
      deviceType: transactionData.deviceType ?? null,
      ipAddress: transactionData.ipAddress ?? null,
      city: transactionData.city ?? null,
      state: transactionData.state ?? null,
      country: transactionData.country ?? null,
      occurredAt: transactionData.occurredAt ? new Date(transactionData.occurredAt) : null,
      status: "PENDING",
      screeningDecision: null,
      paymentOutcome: "UNKNOWN",
      ingestionSource: "HISTORICAL_IMPORT",
      isSandbox: false,
    },
  });
};

const getAllTransactions = async (query) => {
  const {
    page = 1,
    limit = 10,
    sortBy = "createdAt",
    order = "desc",
    search,
    status,
    screeningDecision,
    paymentOutcome,
    riskCategory,
    riskClassification,
    transactionType,
    ingestionSource,
    includeSandbox = false,
    currency,
    minAmount,
    maxAmount,
    startDate,
    endDate,
  } = query;

  const skip = (Number(page) - 1) * Number(limit);
  const where = {};

  if (ingestionSource) {
    where.ingestionSource = ingestionSource;
  } else if (!includeSandbox) {
    where.isSandbox = false;
  }

  if (search) {
    where.OR = [
      { transactionId: { contains: search, mode: "insensitive" } },
      { referenceNumber: { contains: search, mode: "insensitive" } },
      { senderAccountNumber: { contains: search, mode: "insensitive" } },
      { receiverAccountNumber: { contains: search, mode: "insensitive" } },
    ];
  }

  if (status) where.status = status;
  if (screeningDecision) where.screeningDecision = screeningDecision;
  if (paymentOutcome) where.paymentOutcome = paymentOutcome;
  if (riskClassification) {
    where.riskAssessment = { riskClassification };
  } else if (riskCategory === "LOW_RISK" || riskCategory === "SUSPECTED") {
    where.riskAssessment = { riskClassification: riskCategory };
  } else if (riskCategory) {
    where.riskAssessment = { prediction: riskCategory };
  }
  if (transactionType) where.transactionType = transactionType;
  if (currency) where.currency = currency;

  if (minAmount || maxAmount) {
    where.amount = {};
    if (minAmount) where.amount.gte = Number(minAmount);
    if (maxAmount) where.amount.lte = Number(maxAmount);
  }

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const parsedStart = new Date(startDate);
      if (!Number.isNaN(parsedStart.getTime())) where.createdAt.gte = parsedStart;
    }
    if (endDate) {
      const parsedEnd = new Date(endDate);
      if (!Number.isNaN(parsedEnd.getTime())) {
        parsedEnd.setHours(23, 59, 59, 999);
        where.createdAt.lte = parsedEnd;
      }
    }
  }

  const allowedSortFields = ["createdAt", "amount", "transactionType", "status", "transactionId"];
  const safeSortBy = allowedSortFields.includes(sortBy) ? sortBy : "createdAt";
  const safeOrder = order === "asc" ? "asc" : "desc";

  const [transactions, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      include: {
        riskAssessment: true,
      },
      orderBy: { [safeSortBy]: safeOrder },
      skip,
      take: Number(limit),
    }),
    prisma.transaction.count({ where }),
  ]);

  return {
    transactions,
    pagination: {
      page: Number(page),
      limit: Number(limit),
      total,
      totalPages: Math.ceil(total / Number(limit)),
    },
  };
};

const getTransactionById = async (id) => {
  const transaction = await prisma.transaction.findUnique({
    where: { id },
    include: {
      riskAssessment: true,
      outcomeEvents: {
        orderBy: { occurredAt: "desc" },
        include: {
          sourceCredential: {
            select: { id: true, name: true, serviceIdentity: true, keyPrefix: true },
          },
        },
      },
      fraudFeedbacks: {
        orderBy: { createdAt: "desc" },
        include: {
          sourceCredential: {
            select: { id: true, name: true, serviceIdentity: true, keyPrefix: true },
          },
        },
      },
      alerts: {
        include: {
          fraudCase: true,
          assignedTo: {
            select: { id: true, name: true, email: true, role: true },
          },
        },
      },
    },
  });

  if (!transaction) {
    throw new ApiError(404, "Transaction not found");
  }

  return transaction;
};

const validateCsvTransactions = (records) => {
  const validTransactions = [];
  const invalidTransactions = [];

  records.forEach((record, index) => {
    // Strip protected lifecycle fields if present in raw CSV headers
    const cleaned = { ...record };
    delete cleaned.status;
    delete cleaned.screeningDecision;
    delete cleaned.paymentOutcome;
    delete cleaned.ingestionSource;
    delete cleaned.isSandbox;

    const result = createTransactionSchema.safeParse(cleaned);

    if (!result.success) {
      invalidTransactions.push({
        row: index + 2,
        errors: result.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
      return;
    }

    validTransactions.push(result.data);
  });

  return { validTransactions, invalidTransactions };
};

const filterDuplicateTransactions = async (transactions) => {
  if (transactions.length === 0) {
    return { uniqueTransactions: [], duplicateTransactions: [] };
  }

  const transactionIds = transactions.map((t) => t.transactionId);
  const referenceNumbers = transactions.map((t) => t.referenceNumber);

  const existingTransactions = await prisma.transaction.findMany({
    where: {
      OR: [
        { transactionId: { in: transactionIds } },
        { referenceNumber: { in: referenceNumbers } },
      ],
    },
    select: { transactionId: true, referenceNumber: true },
  });

  const seenTransactionIds = new Set(existingTransactions.map((t) => t.transactionId));
  const seenReferenceNumbers = new Set(existingTransactions.map((t) => t.referenceNumber));

  const uniqueTransactions = [];
  const duplicateTransactions = [];

  for (const transaction of transactions) {
    if (
      seenTransactionIds.has(transaction.transactionId) ||
      seenReferenceNumbers.has(transaction.referenceNumber)
    ) {
      duplicateTransactions.push(transaction);
      continue;
    }
    uniqueTransactions.push(transaction);
    seenTransactionIds.add(transaction.transactionId);
    seenReferenceNumbers.add(transaction.referenceNumber);
  }

  return { uniqueTransactions, duplicateTransactions };
};

const insertTransactions = async (transactions) => {
  if (transactions.length === 0) return 0;

  const transactionsToInsert = transactions.map((transaction) => ({
    transactionId: transaction.transactionId,
    referenceNumber: transaction.referenceNumber,
    senderAccountNumber: transaction.senderAccountNumber,
    receiverAccountNumber: transaction.receiverAccountNumber,
    amount: new Prisma.Decimal(transaction.amount),
    currency: transaction.currency || "INR",
    transactionType: transaction.transactionType,
    deviceId: transaction.deviceId ?? null,
    deviceType: transaction.deviceType ?? null,
    ipAddress: transaction.ipAddress ?? null,
    city: transaction.city ?? null,
    state: transaction.state ?? null,
    country: transaction.country ?? null,
    occurredAt: transaction.occurredAt ? new Date(transaction.occurredAt) : null,
    status: "PENDING",
    screeningDecision: null,
    paymentOutcome: "UNKNOWN",
    ingestionSource: "HISTORICAL_IMPORT",
    isSandbox: false,
  }));

  const result = await prisma.transaction.createMany({
    data: transactionsToInsert,
    skipDuplicates: true,
  });

  return result.count;
};

const uploadTransactions = async (records) => {
  const { validTransactions, invalidTransactions } = validateCsvTransactions(records);
  const { uniqueTransactions, duplicateTransactions } =
    await filterDuplicateTransactions(validTransactions);
  const insertedCount = await insertTransactions(uniqueTransactions);

  return {
    totalRows: records.length,
    validRows: validTransactions.length,
    invalidRows: invalidTransactions.length,
    duplicateRows: duplicateTransactions.length,
    insertedRows: insertedCount,
    ingestionSource: "HISTORICAL_IMPORT",
    errors: invalidTransactions,
  };
};

/**
 * Concurrency-safe payment outcome reconciliation endpoint logic.
 * Acquires a PostgreSQL FOR UPDATE row lock on the Transaction so concurrent
 * conflicting outcome transitions cannot both succeed.
 */
const recordPaymentOutcome = async (
  payload,
  serviceCredential,
  correlationId = null
) => {
  const occurredAtDate = new Date(payload.occurredAt);
  const requestHash = hashCanonicalPayload({
    eventId: payload.eventId,
    externalTransactionId: payload.externalTransactionId,
    assessmentId: payload.assessmentId || null,
    paymentOutcome: payload.paymentOutcome,
    occurredAt: occurredAtDate.toISOString(),
  });

  const handleExistingEventReplay = (existingEvent, externalTxId) => {
    if (existingEvent.requestHash !== requestHash) {
      throw new ApiError(
        409,
        "Outcome eventId has already been used with a different payload.",
        { errorCode: "OUTCOME_EVENT_CONFLICT" }
      );
    }
    return {
      isReplay: true,
      eventId: existingEvent.eventId,
      externalTransactionId: externalTxId,
      assessmentId: existingEvent.assessmentId,
      previousOutcome: existingEvent.previousOutcome,
      paymentOutcome: existingEvent.reportedOutcome,
      discrepancyFlag: existingEvent.discrepancyFlag,
      discrepancyNote: existingEvent.discrepancyNote,
      occurredAt: existingEvent.occurredAt.toISOString(),
      receivedAt: existingEvent.receivedAt.toISOString(),
    };
  };

  try {
    return await prisma.$transaction(async (tx) => {
      // Acquire transaction row lock FIRST so concurrent identical eventIds serialize cleanly
      const lockedRows = await tx.$queryRaw`
        SELECT id, "transactionId", "paymentOutcome", "screeningDecision", "isSandbox", "ingestionSource"
        FROM "Transaction"
        WHERE "transactionId" = ${payload.externalTransactionId}
        FOR UPDATE
      `;

      if (!lockedRows || lockedRows.length === 0) {
        throw new ApiError(404, "Transaction not found for payment outcome reporting.", {
          errorCode: "TRANSACTION_NOT_FOUND",
        });
      }

      const lockedTx = lockedRows[0];

      // Recheck eventId AFTER acquiring transaction lock so concurrent identical requests replay cleanly
      const existingEvent = await tx.paymentOutcomeEvent.findUnique({
        where: { eventId: payload.eventId },
        include: { transaction: { select: { transactionId: true } } },
      });

      if (existingEvent) {
        return handleExistingEventReplay(
          existingEvent,
          existingEvent.transaction?.transactionId || payload.externalTransactionId
        );
      }

      if (lockedTx.isSandbox) {
        throw new ApiError(
          409,
          "External payment outcomes cannot be reported for internal sandbox playground transactions.",
          { errorCode: "SANDBOX_TRANSACTION_IMMUTABLE" }
        );
      }

      if (lockedTx.ingestionSource !== "REALTIME_SCREENING") {
        throw new ApiError(
          409,
          `Transactions with ingestionSource "${lockedTx.ingestionSource}" are not eligible for external payment outcome reconciliation.`,
          { errorCode: "INELIGIBLE_RECONCILIATION_SOURCE" }
        );
      }

      const riskAssessment = await tx.riskAssessment.findUnique({
        where: { transactionId: lockedTx.id },
        select: { id: true },
      });

      if (!riskAssessment) {
        throw new ApiError(
          409,
          "Transaction lacks a persisted screening RiskAssessment and cannot accept payment outcomes.",
          { errorCode: "MISSING_RISK_ASSESSMENT" }
        );
      }

      if (payload.assessmentId && riskAssessment.id !== payload.assessmentId) {
        throw new ApiError(
          409,
          "Provided assessmentId does not belong to the specified transaction.",
          { errorCode: "ASSESSMENT_TRANSACTION_MISMATCH" }
        );
      }

      const latestEvent = await tx.paymentOutcomeEvent.findFirst({
        where: { transactionId: lockedTx.id },
        orderBy: { occurredAt: "desc" },
      });

      if (latestEvent && occurredAtDate < latestEvent.occurredAt) {
        throw new ApiError(
          409,
          "Stale payment outcome event rejected because occurredAt precedes the latest recorded outcome.",
          { errorCode: "STALE_OUTCOME_EVENT" }
        );
      }

      const allowedNext = ALLOWED_OUTCOME_TRANSITIONS[lockedTx.paymentOutcome];
      if (!allowedNext || !allowedNext.has(payload.paymentOutcome)) {
        throw new ApiError(
          409,
          `Invalid or conflicting payment outcome transition from ${lockedTx.paymentOutcome} to ${payload.paymentOutcome}.`,
          { errorCode: "INVALID_OUTCOME_TRANSITION" }
        );
      }

      const discrepancyFlag =
        (lockedTx.screeningDecision === "DECLINE" &&
          payload.paymentOutcome === "SETTLED") ||
        (lockedTx.screeningDecision === "APPROVE" &&
          payload.paymentOutcome === "DECLINED");

      const discrepancyNote = discrepancyFlag
        ? `Unexpected bank outcome ${payload.paymentOutcome} after FinGuard screening decision ${lockedTx.screeningDecision}.`
        : null;

      await tx.transaction.update({
        where: { id: lockedTx.id },
        data: { paymentOutcome: payload.paymentOutcome },
      });

      const createdEvent = await tx.paymentOutcomeEvent.create({
        data: {
          eventId: payload.eventId,
          requestHash,
          transactionId: lockedTx.id,
          assessmentId: riskAssessment?.id || null,
          previousOutcome: lockedTx.paymentOutcome,
          reportedOutcome: payload.paymentOutcome,
          discrepancyFlag,
          discrepancyNote,
          sourceCredentialId: serviceCredential?.id || null,
          occurredAt: occurredAtDate,
        },
      });

      await recordAuditLog(
        {
          eventType: "PAYMENT_OUTCOME_RECORDED",
          actorType: "SERVICE",
          actorId: serviceCredential?.id || "service",
          actorLabel: serviceCredential
            ? `${serviceCredential.name} (${serviceCredential.keyPrefix})`
            : null,
          resourceType: "Transaction",
          resourceId: lockedTx.transactionId,
          summary: `Recorded payment outcome ${payload.paymentOutcome} (previous: ${lockedTx.paymentOutcome}) for ${lockedTx.transactionId}`,
          metadata: {
            eventId: createdEvent.eventId,
            previousOutcome: lockedTx.paymentOutcome,
            reportedOutcome: payload.paymentOutcome,
            screeningDecision: lockedTx.screeningDecision,
            discrepancyFlag,
          },
          correlationId,
        },
        tx
      );

      return {
        isReplay: false,
        eventId: createdEvent.eventId,
        externalTransactionId: lockedTx.transactionId,
        assessmentId: createdEvent.assessmentId,
        previousOutcome: createdEvent.previousOutcome,
        paymentOutcome: createdEvent.reportedOutcome,
        screeningDecision: lockedTx.screeningDecision,
        discrepancyFlag: createdEvent.discrepancyFlag,
        discrepancyNote: createdEvent.discrepancyNote,
        occurredAt: createdEvent.occurredAt.toISOString(),
        receivedAt: createdEvent.receivedAt.toISOString(),
      };
    });
  } catch (err) {
    if (err.code === "P2002") {
      const existingEvent = await prisma.paymentOutcomeEvent.findUnique({
        where: { eventId: payload.eventId },
        include: { transaction: { select: { transactionId: true } } },
      });
      if (existingEvent) {
        return handleExistingEventReplay(
          existingEvent,
          existingEvent.transaction?.transactionId || payload.externalTransactionId
        );
      }
    }
    throw err;
  }
};

/**
 * Records verified fraud/legitimate feedback independently of model predictions.
 * Deterministic conflict policy: preserves all feedback evidence and flags
 * conflicting labels with hasConflict=true for Phase 4 adjudication.
 */
const recordFraudFeedback = async (
  payload,
  serviceCredential,
  correlationId = null
) => {
  const occurredAtDate = new Date(payload.occurredAt);
  const requestHash = hashCanonicalPayload({
    eventId: payload.eventId,
    externalTransactionId: payload.externalTransactionId,
    label: payload.label,
    reason: payload.reason,
    occurredAt: occurredAtDate.toISOString(),
  });

  const handleExistingFeedbackReplay = (existing, externalTxId) => {
    if (existing.requestHash !== requestHash) {
      throw new ApiError(
        409,
        "Feedback eventId has already been used with a different payload.",
        { errorCode: "FEEDBACK_EVENT_CONFLICT" }
      );
    }
    return {
      isReplay: true,
      eventId: existing.eventId,
      externalTransactionId: externalTxId,
      label: existing.label,
      reason: existing.reason,
      hasConflict: existing.hasConflict,
      conflictNote: existing.conflictNote,
      adjudicationRequired: existing.hasConflict,
      policy: "PRESERVE_EVIDENCE_FLAG_CONFLICT",
      occurredAt: existing.occurredAt.toISOString(),
      recordedAt: existing.createdAt.toISOString(),
    };
  };

  try {
    return await prisma.$transaction(async (tx) => {
      // Acquire transaction row lock FIRST so concurrent identical feedback eventIds replay cleanly
      const lockedRows = await tx.$queryRaw`
        SELECT id, "transactionId", "screeningDecision", "isSandbox", "ingestionSource"
        FROM "Transaction"
        WHERE "transactionId" = ${payload.externalTransactionId}
        FOR UPDATE
      `;

      if (!lockedRows || lockedRows.length === 0) {
        throw new ApiError(404, "Transaction not found for fraud feedback.", {
          errorCode: "TRANSACTION_NOT_FOUND",
        });
      }

      const lockedTx = lockedRows[0];

      const existingEvent = await tx.fraudFeedback.findUnique({
        where: { eventId: payload.eventId },
        include: { transaction: { select: { transactionId: true } } },
      });

      if (existingEvent) {
        return handleExistingFeedbackReplay(
          existingEvent,
          existingEvent.transaction?.transactionId || payload.externalTransactionId
        );
      }

      if (lockedTx.isSandbox) {
        throw new ApiError(
          409,
          "External fraud feedback cannot be attached to internal sandbox playground transactions.",
          { errorCode: "SANDBOX_TRANSACTION_IMMUTABLE" }
        );
      }

      if (lockedTx.ingestionSource !== "REALTIME_SCREENING") {
        throw new ApiError(
          409,
          `Transactions with ingestionSource "${lockedTx.ingestionSource}" are not eligible for banking fraud feedback.`,
          { errorCode: "INELIGIBLE_RECONCILIATION_SOURCE" }
        );
      }

      const riskAssessment = await tx.riskAssessment.findUnique({
        where: { transactionId: lockedTx.id },
        select: { id: true },
      });
      if (!riskAssessment) {
        throw new ApiError(
          409,
          "Transaction lacks a persisted screening RiskAssessment and cannot accept fraud feedback.",
          { errorCode: "MISSING_RISK_ASSESSMENT" }
        );
      }

      const priorFeedbacks = await tx.fraudFeedback.findMany({
        where: { transactionId: lockedTx.id },
        select: { id: true, label: true },
      });

      const hasExistingConflict = priorFeedbacks.some(
        (fb) => fb.label !== payload.label
      );
      const conflictNote = hasExistingConflict
        ? `Conflicting feedback label "${payload.label}" submitted alongside existing label(s); all evidence preserved pending Phase 4 adjudication.`
        : null;

      if (hasExistingConflict) {
        await tx.fraudFeedback.updateMany({
          where: { transactionId: lockedTx.id },
          data: {
            hasConflict: true,
            conflictNote,
          },
        });
      }

      const created = await tx.fraudFeedback.create({
        data: {
          eventId: payload.eventId,
          requestHash,
          transactionId: lockedTx.id,
          label: payload.label,
          reason: payload.reason,
          sourceCredentialId: serviceCredential?.id || null,
          hasConflict: hasExistingConflict,
          conflictNote,
          occurredAt: occurredAtDate,
        },
      });

      await recordAuditLog(
        {
          eventType: "FRAUD_FEEDBACK_RECORDED",
          actorType: "SERVICE",
          actorId: serviceCredential?.id || "service",
          actorLabel: serviceCredential
            ? `${serviceCredential.name} (${serviceCredential.keyPrefix})`
            : null,
          resourceType: "Transaction",
          resourceId: lockedTx.transactionId,
          summary: `Recorded fraud feedback ${payload.label} for ${lockedTx.transactionId}${
            hasExistingConflict ? " (conflicting label flagged)" : ""
          }`,
          metadata: {
            eventId: created.eventId,
            label: created.label,
            hasConflict: created.hasConflict,
            screeningDecision: lockedTx.screeningDecision,
          },
          correlationId,
        },
        tx
      );

      return {
        isReplay: false,
        eventId: created.eventId,
        externalTransactionId: lockedTx.transactionId,
        label: created.label,
        reason: created.reason,
        hasConflict: created.hasConflict,
        conflictNote: created.conflictNote,
        adjudicationRequired: created.hasConflict,
        policy: "PRESERVE_EVIDENCE_FLAG_CONFLICT",
        occurredAt: created.occurredAt.toISOString(),
        recordedAt: created.createdAt.toISOString(),
      };
    });
  } catch (err) {
    if (err.code === "P2002") {
      const existingEvent = await prisma.fraudFeedback.findUnique({
        where: { eventId: payload.eventId },
        include: { transaction: { select: { transactionId: true } } },
      });
      if (existingEvent) {
        return handleExistingFeedbackReplay(
          existingEvent,
          existingEvent.transaction?.transactionId || payload.externalTransactionId
        );
      }
    }
    throw err;
  }
};

export {
  saveTransaction,
  getAllTransactions,
  getTransactionById,
  uploadTransactions,
  recordPaymentOutcome,
  recordFraudFeedback,
};
