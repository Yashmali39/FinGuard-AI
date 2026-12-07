import prisma from "../../lib/prisma.js";

export const getExecutiveReport = async () => {
  const [
    totalTransactions,
    fraudCount,
    suspiciousCount,
    safeCount,
    totalAlerts,
    openAlerts,
    totalCases,
    openCases,
    confirmedCases,
  ] = await Promise.all([
    prisma.transaction.count(),
    prisma.riskAssessment.count({ where: { prediction: "FRAUD" } }),
    prisma.riskAssessment.count({ where: { prediction: "SUSPICIOUS" } }),
    prisma.riskAssessment.count({ where: { prediction: "SAFE" } }),
    prisma.alert.count(),
    prisma.alert.count({ where: { status: "OPEN" } }),
    prisma.fraudCase.count(),
    prisma.fraudCase.count({ where: { status: "OPEN" } }),
    prisma.fraudCase.count({ where: { status: "CONFIRMED_FRAUD" } }),
  ]);

  const fraudRate = totalTransactions > 0
    ? Number(((fraudCount / totalTransactions) * 100).toFixed(2))
    : 0;

  return {
    transactions: {
      total: totalTransactions,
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
      closed: totalCases - openCases,
    },
  };
};

export const getFraudByType = async () => {
  const transactions = await prisma.transaction.findMany({
    where: {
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
      breakdown[tx.transactionType] = { count: 0, totalAmount: 0 };
    }
    breakdown[tx.transactionType].count += 1;
    breakdown[tx.transactionType].totalAmount += Number(tx.amount);
  }

  return Object.entries(breakdown).map(([type, stats]) => ({
    type,
    count: stats.count,
    totalAmount: stats.totalAmount,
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
          fraudCases: true,
          alerts: true,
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
