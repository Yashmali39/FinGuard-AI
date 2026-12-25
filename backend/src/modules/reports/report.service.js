import { Prisma } from "@prisma/client";
import prisma from "../../lib/prisma.js";

export const UNRESOLVED_ALERT_STATUSES = Object.freeze(["OPEN", "IN_PROGRESS"]);
export const RESOLVED_ALERT_STATUSES = Object.freeze(["RESOLVED", "FALSE_POSITIVE"]);
export const UNRESOLVED_CASE_STATUSES = Object.freeze(["OPEN", "UNDER_INVESTIGATION"]);
export const RESOLVED_CASE_STATUSES = Object.freeze(["CLOSED", "CONFIRMED_FRAUD"]);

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
    resolvedAlerts,
    totalCases,
    openCases,
    closedCases,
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
      where: {
        OR: [{ prediction: "FRAUD" }, { transaction: { screeningDecision: "DECLINE" } }],
        transaction: operationalWhere,
      },
    }),
    prisma.riskAssessment.count({
      where: {
        prediction: "SUSPICIOUS",
        transaction: {
          ...operationalWhere,
          OR: [{ screeningDecision: { not: "DECLINE" } }, { screeningDecision: null }],
        },
      },
    }),
    prisma.riskAssessment.count({
      where: {
        prediction: "SAFE",
        transaction: {
          ...operationalWhere,
          OR: [{ screeningDecision: { not: "DECLINE" } }, { screeningDecision: null }],
        },
      },
    }),
    prisma.alert.count({ where: alertWhere }),
    prisma.alert.count({
      where: { ...alertWhere, status: { in: UNRESOLVED_ALERT_STATUSES } },
    }),
    prisma.alert.count({
      where: { ...alertWhere, status: { in: RESOLVED_ALERT_STATUSES } },
    }),
    prisma.fraudCase.count({ where: caseWhere }),
    prisma.fraudCase.count({
      where: { ...caseWhere, status: { in: UNRESOLVED_CASE_STATUSES } },
    }),
    prisma.fraudCase.count({
      where: { ...caseWhere, status: { in: RESOLVED_CASE_STATUSES } },
    }),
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
      resolved: resolvedAlerts,
    },
    cases: {
      total: totalCases,
      open: openCases,
      confirmedFraud: confirmedCases,
      confirmedFraudFeedback: confirmedFraudFeedback.length,
      conflictedFeedback: conflictedFeedback.length,
      closed: closedCases,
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
      OR: [
        { riskAssessment: { prediction: "FRAUD" } },
        { screeningDecision: "DECLINE" },
      ],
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

const safeRatePercent = (num, denom) =>
  denom > 0 ? Number(((num / denom) * 100).toFixed(2)) : null;

export const computeConfusionMetrics = ({ tp = 0, fp = 0, fn = 0, tn = 0 } = {}) => {
  const verifiedFeedbackCount = tp + fp + fn + tn;
  const precision = safeRatePercent(tp, tp + fp);
  const recall = safeRatePercent(tp, tp + fn);
  const f1Denominator = 2 * tp + fp + fn;
  const f1Score =
    f1Denominator > 0 ? Number((((2 * tp) / f1Denominator) * 100).toFixed(2)) : null;
  const falsePositiveRate = safeRatePercent(fp, fp + tn);
  const sufficientFeedback = verifiedFeedbackCount > 0 && tp + fn > 0 && fp + tn > 0;

  return {
    verifiedFeedbackCount,
    precision,
    recall,
    f1Score,
    falsePositiveRate,
    sufficientFeedback,
  };
};

const computeGroupMetrics = (rows) => {
  let mlCount = 0;
  let fallbackCount = 0;
  let stepUpCount = 0;
  let declineCount = 0;
  let approveCount = 0;

  let excludedConflicting = 0;
  let excludedInconclusive = 0;

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;

  const paymentOutcomes = {
    UNKNOWN: 0,
    PENDING: 0,
    SETTLED: 0,
    CANCELLED: 0,
    DECLINED: 0,
  };

  for (const tx of rows) {
    if (tx.paymentOutcome && tx.paymentOutcome in paymentOutcomes) {
      paymentOutcomes[tx.paymentOutcome] += 1;
    }

    const ra = tx.riskAssessment;
    if (!ra) continue;

    if (tx.screeningDecision === "STEP_UP") stepUpCount += 1;
    else if (tx.screeningDecision === "DECLINE") declineCount += 1;
    else if (tx.screeningDecision === "APPROVE") approveCount += 1;

    const isMl = ra.evaluationSource === "ML";
    if (!isMl) {
      fallbackCount += 1;
      continue;
    }
    mlCount += 1;

    const feedbacks = Array.isArray(tx.fraudFeedbacks) ? tx.fraudFeedbacks : [];
    if (feedbacks.length === 0) continue;

    const hasConflictFlag = feedbacks.some((f) => f.hasConflict);
    const distinctLabels = new Set(feedbacks.map((f) => f.label));
    if (hasConflictFlag || distinctLabels.size > 1) {
      excludedConflicting += 1;
      continue;
    }

    const label = feedbacks[0].label;
    if (label === "INCONCLUSIVE") {
      excludedInconclusive += 1;
      continue;
    }
    if (label !== "CONFIRMED_FRAUD" && label !== "CONFIRMED_LEGITIMATE") {
      continue;
    }

    const predictedSuspected =
      ra.riskClassification === "SUSPECTED" ||
      ra.prediction === "SUSPICIOUS" ||
      ra.prediction === "FRAUD";
    const actualFraud = label === "CONFIRMED_FRAUD";

    if (predictedSuspected && actualFraud) tp += 1;
    else if (predictedSuspected && !actualFraud) fp += 1;
    else if (!predictedSuspected && actualFraud) fn += 1;
    else tn += 1;
  }

  const {
    verifiedFeedbackCount,
    precision,
    recall,
    f1Score,
    falsePositiveRate,
    sufficientFeedback,
  } = computeConfusionMetrics({ tp, fp, fn, tn });

  return {
    totalEligibleAssessments: mlCount + fallbackCount,
    mlAssessments: mlCount,
    fallbackAssessments: fallbackCount,
    fallbackRate: safeRatePercent(fallbackCount, mlCount + fallbackCount),
    verifiedFeedbackCount,
    excludedConflictingFeedbackCount: excludedConflicting,
    excludedInconclusiveFeedbackCount: excludedInconclusive,
    feedbackCoverage: safeRatePercent(verifiedFeedbackCount, mlCount),
    confusionMatrix: {
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      trueNegatives: tn,
      binaryMapping: {
        positivePrediction: "SUSPECTED (or legacy SUSPICIOUS/FRAUD)",
        negativePrediction: "LOW_RISK (or legacy SAFE)",
        positiveTruth: "CONFIRMED_FRAUD (non-conflicting)",
        negativeTruth: "CONFIRMED_LEGITIMATE (non-conflicting)",
      },
    },
    modelClassificationMetrics: {
      precision,
      recall,
      f1Score,
      falsePositiveRate,
      sufficientFeedback,
      statusMessage: sufficientFeedback
        ? "Computed from non-conflicting verified ML feedback"
        : "Insufficient verified feedback",
    },
    policyRecommendationStats: {
      approveCount,
      stepUpCount,
      declineCount,
      stepUpRate: safeRatePercent(stepUpCount, mlCount + fallbackCount),
      declineRate: safeRatePercent(declineCount, mlCount + fallbackCount),
    },
    paymentOutcomes,
  };
};

/**
 * Computes basic supervised ML classification metrics strictly from non-conflicting
 * verified FraudFeedback on operational REALTIME_SCREENING assessments, keeping
 * policy recommendations and payment outcomes completely separate.
 */
export const getModelPerformanceReport = async (query = {}) => {
  const createdAtRange = buildDateFilter(query);
  const policyVersionFilter =
    query.policyVersion !== undefined && query.policyVersion !== ""
      ? Number.parseInt(query.policyVersion, 10)
      : null;

  const riskFilters = {
    ...(query.modelVersion ? { modelVersion: query.modelVersion } : {}),
    ...(Number.isInteger(policyVersionFilter)
      ? { policyVersion: policyVersionFilter }
      : {}),
  };

  const eligibleRows = await prisma.transaction.findMany({
    where: {
      isSandbox: false,
      ingestionSource: "REALTIME_SCREENING",
      ...(createdAtRange ? { createdAt: createdAtRange } : {}),
      riskAssessment:
        Object.keys(riskFilters).length > 0 ? { is: riskFilters } : { isNot: null },
    },
    select: {
      id: true,
      screeningDecision: true,
      paymentOutcome: true,
      riskAssessment: {
        select: {
          id: true,
          riskScore: true,
          prediction: true,
          riskClassification: true,
          modelName: true,
          modelVersion: true,
          policyVersion: true,
          evaluationSource: true,
        },
      },
      fraudFeedbacks: {
        select: {
          id: true,
          label: true,
          hasConflict: true,
        },
      },
    },
  });

  const overall = computeGroupMetrics(eligibleRows);

  const groupedMap = new Map();
  for (const row of eligibleRows) {
    const mv = row.riskAssessment?.modelVersion || "unknown";
    const pv = row.riskAssessment?.policyVersion ?? "legacy";
    const key = `${mv}::${pv}`;
    if (!groupedMap.has(key)) {
      groupedMap.set(key, { modelVersion: mv, policyVersion: pv === "legacy" ? null : pv, rows: [] });
    }
    groupedMap.get(key).rows.push(row);
  }

  const byVersion = Array.from(groupedMap.values()).map((entry) => ({
    modelVersion: entry.modelVersion,
    policyVersion: entry.policyVersion,
    ...computeGroupMetrics(entry.rows),
  }));

  return {
    period: {
      startDate: query.startDate || null,
      endDate: query.endDate || null,
      modelVersion: query.modelVersion || null,
      policyVersion: Number.isInteger(policyVersionFilter) ? policyVersionFilter : null,
    },
    biasNotice:
      "Supervised classification metrics include only REALTIME_SCREENING ML assessments with non-conflicting verified FraudFeedback; incomplete or selectively investigated feedback may introduce selection bias. Payment outcomes (SETTLED/DECLINED) never serve as fraud or legitimacy ground truth.",
    ...overall,
    byVersion,
  };
};
