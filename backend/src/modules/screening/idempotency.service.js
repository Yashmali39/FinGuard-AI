import crypto from "node:crypto";
import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Acquires an exclusive, lease-backed PostgreSQL idempotency slot scoped by
 * (namespace, serviceIdentity, operation, idempotencyKey) without holding
 * a database transaction open across external ML network calls.
 */
export const acquireIdempotencySlot = async ({
  namespace,
  idempotencyKey,
  serviceIdentity,
  operation,
  requestHash,
  acceptableRequestHashes = null,
  externalTransactionId = null,
  senderToken = null,
  amount = null,
  occurredAt = null,
  leaseMs = env.IDEMPOTENCY_LEASE_MS,
  waitMs = env.IDEMPOTENCY_WAIT_MS,
}) => {
  const attemptToken = crypto.randomUUID();
  const leaseExpiresAt = new Date(Date.now() + leaseMs);
  const decimalAmount = amount !== null && amount !== undefined ? new Prisma.Decimal(amount) : null;
  const acceptedHashes =
    Array.isArray(acceptableRequestHashes) && acceptableRequestHashes.length > 0
      ? acceptableRequestHashes
      : [requestHash];

  try {
    const created = await prisma.idempotencyRecord.create({
      data: {
        namespace,
        idempotencyKey,
        serviceIdentity,
        operation,
        requestHash,
        status: "PROCESSING",
        attemptToken,
        leaseExpiresAt,
        externalTransactionId,
        senderToken,
        amount: decimalAmount,
        occurredAt,
      },
    });

    return {
      mode: "ACQUIRED",
      recordId: created.id,
      attemptToken,
    };
  } catch (err) {
    if (err.code !== "P2002") {
      throw err;
    }
  }

  const deadline = Date.now() + waitMs;
  const uniqueWhere = {
    namespace_serviceIdentity_operation_idempotencyKey: {
      namespace,
      serviceIdentity,
      operation,
      idempotencyKey,
    },
  };

  while (true) {
    const existing = await prisma.idempotencyRecord.findUnique({
      where: uniqueWhere,
    });

    if (!existing) {
      return acquireIdempotencySlot({
        namespace,
        idempotencyKey,
        serviceIdentity,
        operation,
        requestHash,
        acceptableRequestHashes: acceptedHashes,
        externalTransactionId,
        senderToken,
        amount,
        occurredAt,
        leaseMs,
        waitMs: Math.max(0, deadline - Date.now()),
      });
    }

    if (!acceptedHashes.includes(existing.requestHash)) {
      throw new ApiError(
        409,
        "Idempotency-Key has already been used with a different request payload or an unverifiable legacy fingerprint.",
        { errorCode: "IDEMPOTENCY_PAYLOAD_CONFLICT" }
      );
    }

    if (existing.status === "COMPLETED") {
      return {
        mode: "REPLAY",
        responseStatus: existing.responseStatus || 200,
        responseBody: existing.responseBody,
      };
    }

    const now = new Date();
    const isTakeoverEligible =
      existing.status === "FAILED" ||
      (existing.status === "PROCESSING" && existing.leaseExpiresAt <= now);

    if (isTakeoverEligible) {
      const takeoverToken = crypto.randomUUID();
      const newLease = new Date(Date.now() + leaseMs);

      const claimed = await prisma.idempotencyRecord.updateMany({
        where: {
          id: existing.id,
          attemptToken: existing.attemptToken,
          status: existing.status,
          ...(existing.status === "PROCESSING" ? { leaseExpiresAt: { lte: now } } : {}),
        },
        data: {
          status: "PROCESSING",
          attemptToken: takeoverToken,
          leaseExpiresAt: newLease,
          externalTransactionId: externalTransactionId ?? existing.externalTransactionId,
          senderToken: senderToken ?? existing.senderToken,
          amount: decimalAmount ?? existing.amount,
          occurredAt: occurredAt ?? existing.occurredAt,
        },
      });

      if (claimed.count === 1) {
        return {
          mode: "ACQUIRED",
          recordId: existing.id,
          attemptToken: takeoverToken,
          recoveredFromAbandoned: existing.status === "PROCESSING",
        };
      }
    }

    if (Date.now() >= deadline) {
      throw new ApiError(
        409,
        "An identical screening request is currently in progress. Please retry shortly.",
        {
          errorCode: "IDEMPOTENCY_IN_PROGRESS",
          retryable: true,
          retryAfterSeconds: 1,
        }
      );
    }

    await sleep(75);
  }
};

/**
 * Releases an owned PROCESSING slot to FAILED if an unexpected error prevents completion.
 * Only modifies the record if this attempt still owns the attemptToken.
 */
export const markIdempotencyFailed = async (recordId, attemptToken) => {
  if (!recordId || !attemptToken) return;
  await prisma.idempotencyRecord
    .updateMany({
      where: {
        id: recordId,
        attemptToken,
        status: "PROCESSING",
      },
      data: {
        status: "FAILED",
      },
    })
    .catch(() => {});
};

/**
 * Atomically finalizes an idempotency record inside an active Prisma transaction.
 * Throws 409 Conflict if the processing lease expired and was superseded by another worker,
 * ensuring the enclosing database transaction rolls back completely.
 */
export const finalizeIdempotencyInTx = async (
  txClient,
  {
    recordId,
    attemptToken,
    transactionId,
    assessmentId,
    responseStatus,
    responseBody,
  }
) => {
  const updated = await txClient.idempotencyRecord.updateMany({
    where: {
      id: recordId,
      attemptToken,
      status: "PROCESSING",
    },
    data: {
      status: "COMPLETED",
      transactionId,
      assessmentId,
      responseStatus,
      responseBody,
    },
  });

  if (updated.count !== 1) {
    throw new ApiError(
      409,
      "Processing lease expired and was superseded by a subsequent retry.",
      { errorCode: "STALE_PROCESSING_ATTEMPT", retryable: true }
    );
  }
};
