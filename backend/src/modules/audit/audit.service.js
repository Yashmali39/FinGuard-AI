import crypto from "node:crypto";
import prisma from "../../lib/prisma.js";
import { sanitizeForLogging } from "../../utils/sanitizer.js";

const pendingLogWrites = new Set();

export const recordAuditLog = async (
  {
    eventType,
    actorType,
    actorId,
    actorLabel = null,
    resourceType,
    resourceId,
    summary,
    metadata = null,
    correlationId = null,
  },
  txClient = prisma
) => {
  const sanitizedMetadata = metadata ? sanitizeForLogging(metadata) : null;

  return txClient.auditLog.create({
    data: {
      eventId: `AUD-${crypto.randomUUID().toUpperCase()}`,
      eventType,
      actorType,
      actorId: String(actorId),
      actorLabel,
      resourceType,
      resourceId: String(resourceId),
      summary: sanitizeForLogging(summary),
      metadata: sanitizedMetadata,
      correlationId,
    },
  });
};

export const scheduleIntegrationRequestLog = (entry) => {
  const writePromise = prisma.integrationRequestLog
    .create({
      data: {
        requestId: entry.requestId,
        credentialId: entry.credentialId || null,
        serviceName: entry.serviceName || null,
        operation: entry.operation,
        method: entry.method,
        path: entry.path,
        httpStatus: entry.httpStatus,
        durationMs: Math.max(0, Math.round(entry.durationMs || 0)),
        transactionRef: entry.transactionRef || null,
        assessmentRef: entry.assessmentRef || null,
        resultCategory: entry.resultCategory,
        errorCode: entry.errorCode || null,
        isReplay: Boolean(entry.isReplay),
      },
    })
    .catch((err) => {
      console.error("[IntegrationRequestLog] Failed to persist log:", err.message);
    })
    .finally(() => {
      pendingLogWrites.delete(writePromise);
    });

  pendingLogWrites.add(writePromise);
  return writePromise;
};

export const flushIntegrationRequestLogs = async () => {
  if (pendingLogWrites.size === 0) return;
  await Promise.allSettled(Array.from(pendingLogWrites));
};

export const listAuditLogs = async (query = {}) => {
  const {
    page = 1,
    limit = 20,
    eventType,
    actorType,
    resourceType,
    startDate,
    endDate,
  } = query;

  const take = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const currentPage = Math.max(Number(page) || 1, 1);
  const skip = (currentPage - 1) * take;

  const where = {};
  if (eventType) where.eventType = eventType;
  if (actorType) where.actorType = actorType;
  if (resourceType) where.resourceType = resourceType;

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) where.createdAt.gte = start;
    }
    if (endDate) {
      const end = new Date(endDate);
      if (!Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
  }

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.auditLog.count({ where }),
  ]);

  return {
    logs,
    pagination: {
      page: currentPage,
      limit: take,
      total,
      totalPages: Math.max(1, Math.ceil(total / take)),
    },
  };
};

export const listIntegrationRequestLogs = async (query = {}) => {
  const {
    page = 1,
    limit = 20,
    credentialId,
    operation,
    httpStatus,
    resultCategory,
    startDate,
    endDate,
  } = query;

  const take = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const currentPage = Math.max(Number(page) || 1, 1);
  const skip = (currentPage - 1) * take;

  const where = {};
  if (credentialId) where.credentialId = credentialId;
  if (operation) where.operation = operation;
  if (httpStatus) where.httpStatus = Number(httpStatus);
  if (resultCategory) where.resultCategory = resultCategory;

  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) where.createdAt.gte = start;
    }
    if (endDate) {
      const end = new Date(endDate);
      if (!Number.isNaN(end.getTime())) {
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
  }

  const [logs, total] = await Promise.all([
    prisma.integrationRequestLog.findMany({
      where,
      include: {
        credential: {
          select: {
            id: true,
            name: true,
            serviceIdentity: true,
            keyPrefix: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take,
    }),
    prisma.integrationRequestLog.count({ where }),
  ]);

  return {
    logs,
    pagination: {
      page: currentPage,
      limit: take,
      total,
      totalPages: Math.max(1, Math.ceil(total / take)),
    },
  };
};
