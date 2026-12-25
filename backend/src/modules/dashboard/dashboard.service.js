import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";
import {
  UNRESOLVED_ALERT_STATUSES,
  UNRESOLVED_CASE_STATUSES,
  RESOLVED_CASE_STATUSES,
} from "../reports/report.service.js";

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

const dashboardSummary = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const operationalTxWhere = {
    isSandbox: false,
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };
  const screenedTxWhere = {
    ...operationalTxWhere,
    riskAssessment: { isNot: null },
  };
  const riskWhere = {
    transaction: operationalTxWhere,
  };
  const alertWhere = {
    transaction: { isSandbox: false },
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };
  const caseWhere = {
    alert: { transaction: { isSandbox: false } },
    ...(createdAtRange ? { openedAt: createdAtRange } : {}),
  };

  const now = new Date();
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const feedbackWhere = {
    transaction: { isSandbox: false },
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };

  const [
    totalReceivedTransactions,
    screenedTransactions,
    realtimeScreenedTransactions,
    legacyPhase1Transactions,
    unscreenedHistoricalTransactions,
    sandboxTransactions,
    volumeByCurrencyRows,
    fraudTransactions,
    suspiciousTransactions,
    safeTransactions,
    pendingCases,
    resolvedCases,
    openAlerts,
    totalAlerts,
    outcomeGroups,
    confirmedFraudRows,
    conflictedFeedbackRows,
    bankConfig,
    activeCredentialsCount,
    recentIntegrationRequests,
    recentIntegrationFailures,
  ] = await Promise.all([
    prisma.transaction.count({ where: operationalTxWhere }),
    prisma.transaction.count({ where: screenedTxWhere }),
    prisma.transaction.count({
      where: { ...screenedTxWhere, ingestionSource: "REALTIME_SCREENING" },
    }),
    prisma.transaction.count({
      where: { ...operationalTxWhere, ingestionSource: "LEGACY_PHASE1" },
    }),
    prisma.transaction.count({
      where: {
        ...operationalTxWhere,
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
    prisma.transaction.groupBy({
      by: ["currency"],
      where: screenedTxWhere,
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.riskAssessment.count({
      where: {
        OR: [{ prediction: "FRAUD" }, { transaction: { screeningDecision: "DECLINE" } }],
        transaction: operationalTxWhere,
      },
    }),
    prisma.riskAssessment.count({
      where: {
        prediction: "SUSPICIOUS",
        transaction: {
          ...operationalTxWhere,
          OR: [{ screeningDecision: { not: "DECLINE" } }, { screeningDecision: null }],
        },
      },
    }),
    prisma.riskAssessment.count({
      where: {
        prediction: "SAFE",
        transaction: {
          ...operationalTxWhere,
          OR: [{ screeningDecision: { not: "DECLINE" } }, { screeningDecision: null }],
        },
      },
    }),
    prisma.fraudCase.count({
      where: {
        ...caseWhere,
        status: { in: UNRESOLVED_CASE_STATUSES },
      },
    }),
    prisma.fraudCase.count({
      where: {
        ...caseWhere,
        status: { in: RESOLVED_CASE_STATUSES },
      },
    }),
    prisma.alert.count({
      where: { ...alertWhere, status: { in: UNRESOLVED_ALERT_STATUSES } },
    }),
    prisma.alert.count({ where: alertWhere }),
    prisma.transaction.groupBy({
      by: ["paymentOutcome"],
      where: operationalTxWhere,
      _count: { _all: true },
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
    prisma.bankConfig.findUnique({
      where: { singletonKey: "DEFAULT" },
      select: {
        bankName: true,
        bankCode: true,
        environment: true,
        isEnabled: true,
        updatedAt: true,
      },
    }),
    prisma.apiCredential.count({
      where: {
        status: "ACTIVE",
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    }),
    prisma.integrationRequestLog.count({
      where: { createdAt: { gte: twentyFourHoursAgo } },
    }),
    prisma.integrationRequestLog.count({
      where: {
        createdAt: { gte: twentyFourHoursAgo },
        httpStatus: { gte: 400 },
      },
    }),
  ]);

  const volumeByCurrency = volumeByCurrencyRows.map((row) => ({
    currency: row.currency,
    amount: Number(new Prisma.Decimal(row._sum?.amount || 0).toFixed(2)),
    count: row._count._all,
  }));

  const inrEntry = volumeByCurrency.find((v) => v.currency === "INR");
  const hasMultipleCurrencies = volumeByCurrency.length > 1;
  // Never combine different currencies into one un-converted total
  const screenedVolumeInr = inrEntry ? inrEntry.amount : 0;

  const paymentOutcomes = {
    UNKNOWN: 0,
    PENDING: 0,
    SETTLED: 0,
    CANCELLED: 0,
    DECLINED: 0,
  };
  for (const row of outcomeGroups) {
    if (row.paymentOutcome in paymentOutcomes) {
      paymentOutcomes[row.paymentOutcome] = row._count._all;
    }
  }

  const highRiskRate =
    screenedTransactions > 0
      ? Number(((fraudTransactions / screenedTransactions) * 100).toFixed(2))
      : 0;

  return {
    totalTransactions: screenedTransactions,
    totalReceivedTransactions,
    screenedTransactions,
    realtimeScreenedTransactions,
    legacyPhase1Transactions,
    unscreenedHistoricalTransactions,
    sandboxTransactions,
    totalVolume: hasMultipleCurrencies ? null : screenedVolumeInr,
    screenedVolumeInr,
    hasMultipleCurrencies,
    volumeByCurrency,
    fraudTransactions,
    highRiskTransactions: fraudTransactions,
    suspiciousTransactions,
    safeTransactions,
    confirmedFraudFeedbackCount: confirmedFraudRows.length,
    conflictedFeedbackCount: conflictedFeedbackRows.length,
    paymentOutcomes,
    pendingCases,
    resolvedCases,
    openAlerts,
    totalAlerts,
    fraudRate: highRiskRate,
    highRiskRate,
    integration: {
      configured: Boolean(bankConfig),
      bankName: bankConfig?.bankName || null,
      bankCode: bankConfig?.bankCode || null,
      environment: bankConfig?.environment || "SANDBOX",
      isEnabled: Boolean(bankConfig?.isEnabled),
      activeCredentialsCount,
      recentRequests24h: recentIntegrationRequests,
      recentFailures24h: recentIntegrationFailures,
    },
  };
};

const fraudTrends = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const conditions = [
    Prisma.sql`(r.prediction = 'FRAUD' OR t."screeningDecision" = 'DECLINE')`,
    Prisma.sql`t."isSandbox" = false`,
  ];

  if (createdAtRange?.gte) {
    conditions.push(Prisma.sql`t."createdAt" >= ${createdAtRange.gte}`);
  }
  if (createdAtRange?.lte) {
    conditions.push(Prisma.sql`t."createdAt" <= ${createdAtRange.lte}`);
  }

  const whereSql = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;

  return prisma.$queryRaw`
    SELECT
      TO_CHAR(DATE(t."createdAt"), 'YYYY-MM-DD') AS date,
      COUNT(*)::int AS "fraudCount",
      COUNT(*)::int AS "highRiskCount"
    FROM "Transaction" t
    INNER JOIN "RiskAssessment" r
      ON t.id = r."transactionId"
    ${whereSql}
    GROUP BY DATE(t."createdAt")
    ORDER BY DATE(t."createdAt") ASC;
  `;
};

const riskDistribution = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const operationalTxFilter = {
    isSandbox: false,
    ...(createdAtRange ? { createdAt: createdAtRange } : {}),
  };
  const assessmentFilter = { transaction: operationalTxFilter };

  const [lowRisk, mediumRisk, highRisk, decisionCounts] = await Promise.all([
    prisma.riskAssessment.count({
      where: { ...assessmentFilter, riskScore: { lte: 30 } },
    }),
    prisma.riskAssessment.count({
      where: { ...assessmentFilter, riskScore: { gte: 31, lte: 70 } },
    }),
    prisma.riskAssessment.count({
      where: { ...assessmentFilter, riskScore: { gte: 71 } },
    }),
    prisma.transaction.groupBy({
      by: ["screeningDecision"],
      where: {
        ...operationalTxFilter,
        riskAssessment: { isNot: null },
      },
      _count: { _all: true },
    }),
  ]);

  const decisions = { APPROVE: 0, STEP_UP: 0, DECLINE: 0 };
  for (const row of decisionCounts) {
    if (row.screeningDecision && row.screeningDecision in decisions) {
      decisions[row.screeningDecision] = row._count._all;
    }
  }

  return {
    lowRisk,
    mediumRisk,
    highRisk,
    decisions,
  };
};

export { dashboardSummary, fraudTrends, riskDistribution };
