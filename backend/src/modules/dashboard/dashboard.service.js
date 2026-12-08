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

const dashboardSummary = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const txWhere = createdAtRange ? { createdAt: createdAtRange } : {};
  const riskWhere = createdAtRange ? { transaction: { createdAt: createdAtRange } } : {};
  const alertWhere = createdAtRange ? { createdAt: createdAtRange } : {};
  const caseWhere = createdAtRange ? { openedAt: createdAtRange } : {};

  const [
    totalTransactions,
    volumeAggregate,
    fraudTransactions,
    suspiciousTransactions,
    safeTransactions,
    pendingCases,
    resolvedCases,
    openAlerts,
    totalAlerts,
  ] = await Promise.all([
    prisma.transaction.count({ where: txWhere }),
    prisma.transaction.aggregate({
      where: txWhere,
      _sum: { amount: true },
    }),
    prisma.riskAssessment.count({
      where: { ...riskWhere, prediction: "FRAUD" },
    }),
    prisma.riskAssessment.count({
      where: { ...riskWhere, prediction: "SUSPICIOUS" },
    }),
    prisma.riskAssessment.count({
      where: { ...riskWhere, prediction: "SAFE" },
    }),
    prisma.fraudCase.count({
      where: {
        ...caseWhere,
        status: { notIn: ["CLOSED", "CONFIRMED_FRAUD"] },
      },
    }),
    prisma.fraudCase.count({
      where: {
        ...caseWhere,
        status: { in: ["CLOSED", "CONFIRMED_FRAUD"] },
      },
    }),
    prisma.alert.count({
      where: { ...alertWhere, status: "OPEN" },
    }),
    prisma.alert.count({ where: alertWhere }),
  ]);

  const totalVolume = Number(volumeAggregate._sum?.amount || 0);
  const fraudRate =
    totalTransactions > 0
      ? Number(((fraudTransactions / totalTransactions) * 100).toFixed(2))
      : 0;

  return {
    totalTransactions,
    totalVolume,
    fraudTransactions,
    suspiciousTransactions,
    safeTransactions,
    pendingCases,
    resolvedCases,
    openAlerts,
    totalAlerts,
    fraudRate,
  };
};

const fraudTrends = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const conditions = [Prisma.sql`r.prediction = 'FRAUD'`];

  if (createdAtRange?.gte) {
    conditions.push(Prisma.sql`t."createdAt" >= ${createdAtRange.gte}`);
  }
  if (createdAtRange?.lte) {
    conditions.push(Prisma.sql`t."createdAt" <= ${createdAtRange.lte}`);
  }

  const whereSql = Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`;

  const rawTrends = await prisma.$queryRaw`
    SELECT
      TO_CHAR(DATE(t."createdAt"), 'YYYY-MM-DD') AS date,
      COUNT(*)::int AS "fraudCount",
      COUNT(*) FILTER (WHERE r.prediction = 'FRAUD')::int AS "highRiskCount"
    FROM "Transaction" t
    INNER JOIN "RiskAssessment" r
      ON t.id = r."transactionId"
    ${whereSql}
    GROUP BY DATE(t."createdAt")
    ORDER BY DATE(t."createdAt") ASC;
  `;

  return rawTrends;
};

const riskDistribution = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const txFilter = createdAtRange ? { transaction: { createdAt: createdAtRange } } : {};

  const [lowRisk, mediumRisk, highRisk, decisionCounts] = await Promise.all([
    prisma.riskAssessment.count({
      where: { ...txFilter, riskScore: { lte: 30 } },
    }),
    prisma.riskAssessment.count({
      where: { ...txFilter, riskScore: { gte: 31, lte: 70 } },
    }),
    prisma.riskAssessment.count({
      where: { ...txFilter, riskScore: { gte: 71 } },
    }),
    prisma.transaction.groupBy({
      by: ["screeningDecision"],
      where: createdAtRange ? { createdAt: createdAtRange } : {},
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

export {
  dashboardSummary,
  fraudTrends,
  riskDistribution,
};
