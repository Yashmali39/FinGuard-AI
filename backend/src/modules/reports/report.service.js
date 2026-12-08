import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";

export const getExecutiveReport = async () => {
  const operationalWhere = { isSandbox: false };
  const screenedWhere = { isSandbox: false, riskAssessment: { isNot: null } };

  const [
    totalReceived,
    screenedTotal,
    unscreenedHistorical,
    fraudCount,
    suspiciousCount,
    safeCount,
    totalAlerts,
    openAlerts,
    totalCases,
    openCases,
    confirmedCases,
    confirmedFraudFeedback,
  ] = await Promise.all([
    prisma.transaction.count({ where: operationalWhere }),
    prisma.transaction.count({ where: screenedWhere }),
    prisma.transaction.count({
      where: {
        isSandbox: false,
        ingestionSource: "HISTORICAL_IMPORT",
        riskAssessment: null,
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
    prisma.alert.count({ where: { transaction: operationalWhere } }),
    prisma.alert.count({ where: { status: "OPEN", transaction: operationalWhere } }),
    prisma.fraudCase.count({ where: { alert: { transaction: operationalWhere } } }),
    prisma.fraudCase.count({
      where: { status: "OPEN", alert: { transaction: operationalWhere } },
    }),
    prisma.fraudCase.count({
      where: { status: "CONFIRMED_FRAUD", alert: { transaction: operationalWhere } },
    }),
    prisma.fraudFeedback.findMany({
      where: {
        label: "CONFIRMED_FRAUD",
        hasConflict: false,
        transaction: operationalWhere,
      },
      distinct: ["transactionId"],
      select: { transactionId: true },
    }),
  ]);

  const fraudRate =
    screenedTotal > 0 ? Number(((fraudCount / screenedTotal) * 100).toFixed(2)) : 0;

  return {
    transactions: {
      total: screenedTotal,
      totalReceived,
      unscreenedHistorical,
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
      closed: totalCases - openCases,
    },
  };
};

export const getFraudByType = async () => {
  const transactions = await prisma.transaction.findMany({
    where: {
      isSandbox: false,
      currency: "INR",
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

export const getAnalystWorkload = async () => {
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
          fraudCases: { where: { alert: { transaction: { isSandbox: false } } } },
          alerts: { where: { transaction: { isSandbox: false } } },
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
