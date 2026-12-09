import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";

const buildDateFilter = ({ startDate, endDate } = {}) => {
  if (!startDate && !endDate) return null;
  const range = {};
  if (startDate) {
    const parsedStart = new Date(startDate);
    if (!Number.isNaN(parsedStart.getTime())) {
      range.gte = parsedStart;
    }
  }
  if (endDate) {
    const parsedEnd = new Date(endDate);
    if (!Number.isNaN(parsedEnd.getTime())) {
      parsedEnd.setHours(23, 59, 59, 999);
      range.lte = parsedEnd;
    }
  }
  return Object.keys(range).length > 0 ? range : null;
};

/**
 * Generates executive operational report metrics.
 * Date filtering semantics:
 * - Transaction & risk assessment metrics filter by Transaction.createdAt
 * - Alert metrics filter by Alert.createdAt
 * - Case metrics filter by FraudCase.openedAt
 * - FraudFeedback metrics filter by FraudFeedback.createdAt
 */
export const getExecutiveReport = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const operationalWhere = {
    isSandbox: false,
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };
  const screenedWhere = {
    ...operationalWhere,
    riskAssessment: { isNot: null },
  };
  const alertWhere = {
    transaction: { isSandbox: false },
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };
  const caseWhere = {
    alert: { transaction: { isSandbox: false } },
    ...(createdAtRange ? { openedAt: createdAtRange } : {}),
  };
  const feedbackWhere = {
    transaction: { isSandbox: false },
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };

  const [
    totalReceived,
    screenedTotal,
    realtimeScreened,
    legacyPhase1,
    unscreenedHistorical,
    sandboxExcluded,
    fraudCount,
    suspiciousCount,
    safeCount,
    totalAlerts,
    openAlerts,
    totalCases,
    openCases,
    confirmedCases,
    confirmedFraudFeedback,
    conflictedFeedback,
  ] = await Promise.all([
    prisma.transaction.count({ where: operationalWhere }),
    prisma.transaction.count({ where: screenedWhere }),
    prisma.transaction.count({
      where: { ...screenedWhere, ingestionSource: "REALTIME_SCREENING" },
    }),
    prisma.transaction.count({
      where: { ...operationalWhere, ingestionSource: "LEGACY_PHASE1" },
    }),
    prisma.transaction.count({
      where: {
        ...operationalWhere,
        ingestionSource: "HISTORICAL_IMPORT",
        riskAssessment: null,
      },
    }),
    prisma.transaction.count({
      where: {
        isSandbox: true,
        ...(createdAtRange ? { createdAt: createdAtRange } : {}),
      },
    }),
    prisma.riskAssessment.count({
      where: { prediction: "FRAUD", transaction: operationalWhere },
    }),
    prisma.riskAssessment.count({
      where: { prediction: "SUSPICIOUS", transaction: operationalWhere },
    }),
    prisma.riskAssessment.count({
      where: { prediction: "SAFE", transaction: operationalWhere },
    }),
    prisma.alert.count({ where: alertWhere }),
    prisma.alert.count({ where: { ...alertWhere, status: "OPEN" } }),
    prisma.fraudCase.count({ where: caseWhere }),
    prisma.fraudCase.count({ where: { ...caseWhere, status: "OPEN" } }),
    prisma.fraudCase.count({
      where: { ...caseWhere, status: "CONFIRMED_FRAUD" },
    }),
    prisma.fraudFeedback.findMany({
      where: {
        ...feedbackWhere,
        label: "CONFIRMED_FRAUD",
        hasConflict: false,
      },
      distinct: ["transactionId"],
      select: { transactionId: true },
    }),
    prisma.fraudFeedback.findMany({
      where: {
        ...feedbackWhere,
        hasConflict: true,
      },
      distinct: ["transactionId"],
      select: { transactionId: true },
    }),
  ]);

  const fraudRate =
    screenedTotal > 0 ? Number(((fraudCount / screenedTotal) * 100).toFixed(2)) : 0;

  return {
    period: {
      startDate: query.startDate || null,
      endDate: query.endDate || null,
    },
    transactions: {
      total: screenedTotal,
      totalReceived,
      realtimeScreened,
      legacyPhase1,
      unscreenedHistorical,
      sandboxExcluded,
      fraud: fraudCount,
      suspicious: suspiciousCount,
      safe: safeCount,
      fraudRate,
    },
    alerts: {
      total: totalAlerts,
      open: openAlerts,
      resolved: totalAlerts - openAlerts,
    },
    cases: {
      total: totalCases,
      open: openCases,
      confirmedFraud: confirmedCases,
      confirmedFraudFeedback: confirmedFraudFeedback.length,
      conflictedFeedback: conflictedFeedback.length,
      closed: totalCases - openCases,
    },
  };
};

export const getFraudByType = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const transactions = await prisma.transaction.findMany({
    where: {
      isSandbox: false,
      currency: "INR",
      ...(createdAtRange ? { createdAt: createdAtRange } : {}),
      riskAssessment: {
        prediction: "FRAUD",
      },
    },
    select: {
      transactionType: true,
      amount: true,
    },
  });

  const breakdown = {};
  for (const tx of transactions) {
    if (!breakdown[tx.transactionType]) {
      breakdown[tx.transactionType] = { count: 0, totalAmount: new Prisma.Decimal(0) };
    }
    breakdown[tx.transactionType].count += 1;
    breakdown[tx.transactionType].totalAmount = breakdown[
      tx.transactionType
    ].totalAmount.plus(new Prisma.Decimal(tx.amount));
  }

  return Object.entries(breakdown).map(([type, stats]) => ({
    type,
    count: stats.count,
    totalAmount: Number(stats.totalAmount.toFixed(2)),
  }));
};

export const getAnalystWorkload = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const analysts = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: ["ANALYST", "MANAGER"] },
    },
    select: {
      id: true,
      name: true,
      role: true,
      department: true,
      _count: {
        select: {
          fraudCases: {
            where: {
              alert: { transaction: { isSandbox: false } },
              ...(createdAtRange ? { openedAt: createdAtRange } : {}),
            },
          },
          alerts: {
            where: {
              transaction: { isSandbox: false },
              ...(createdAtRange ? { createdAt: createdAtRange } : {}),
            },
          },
        },
      },
    },
  });

  return analysts.map((a) => ({
    id: a.id,
    name: a.name,
    role: a.role,
    department: a.department,
    activeCases: a._count.fraudCases,
    activeAlerts: a._count.alerts,
  }));
};
