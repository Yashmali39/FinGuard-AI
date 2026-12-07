import prisma from "../../lib/prisma.js";
import { evaluateTransactionFraud } from "../fraud/fraud.service.js";

/**
 * Screen an incoming transaction independently of any banking system.
 * Computes historical account velocity, evaluates ML model / rule engine,
 * records the RiskAssessment, and generates Alerts & Cases if declined.
 *
 * Note: Screening decisions (APPROVE / STEP_UP / DECLINE) are kept strictly
 * separate from external payment settlement outcomes and investigation states.
 */
export const screenTransaction = async (data) => {
  const uniqueSuffix = `${Date.now()}${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`;
  const transactionId = data.transactionId || `TXN${uniqueSuffix}`;
  const referenceNumber = data.referenceNumber || `REF${uniqueSuffix}`;
  const amount = Number(data.amount);
  const senderAccount = String(data.senderAccountNumber).trim();
  const receiverAccount = String(data.receiverAccountNumber).trim();
  const paymentOutcome = data.paymentOutcome || "UNKNOWN";

  // 1. Idempotency Check: Return existing screening if duplicate request
  const existingTx = await prisma.transaction.findFirst({
    where: {
      OR: [
        { transactionId },
        { referenceNumber },
      ],
    },
    include: {
      riskAssessment: true,
      alerts: { include: { fraudCase: true } },
    },
  });

  if (existingTx && existingTx.riskAssessment) {
    let decision = existingTx.screeningDecision || "APPROVE";
    if (!existingTx.screeningDecision) {
      if (existingTx.riskAssessment.prediction === "FRAUD") decision = "DECLINE";
      else if (existingTx.riskAssessment.prediction === "SUSPICIOUS") decision = "STEP_UP";
    }

    let parsedDetails = {};
    try {
      parsedDetails = JSON.parse(existingTx.riskAssessment.explanation);
    } catch {
      parsedDetails = { explanation: existingTx.riskAssessment.explanation };
    }

    return {
      success: true,
      isDuplicate: true,
      screeningId: existingTx.riskAssessment.id,
      transactionId: existingTx.transactionId,
      referenceNumber: existingTx.referenceNumber,
      status: existingTx.status,
      screeningDecision: decision,
      decision,
      paymentOutcome: existingTx.paymentOutcome,
      riskScore: existingTx.riskAssessment.riskScore,
      riskCategory: existingTx.riskAssessment.prediction,
      requiresAuth: decision === "STEP_UP",
      decisionReason: parsedDetails.explanation || existingTx.riskAssessment.explanation,
      indicators: parsedDetails.indicators || [],
      modelVersion: existingTx.riskAssessment.modelVersion,
      timestamp: existingTx.createdAt,
    };
  }

  // 2. Query Historical Velocity & Beneficiary Context (Past 60 Minutes)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

  const [velocityCount, recentTransactions, priorTransfersToRecipient] = await Promise.all([
    prisma.transaction.count({
      where: {
        senderAccountNumber: senderAccount,
        createdAt: { gte: oneHourAgo },
      },
    }),
    prisma.transaction.findMany({
      where: {
        senderAccountNumber: senderAccount,
        createdAt: { gte: oneHourAgo },
      },
      select: { amount: true },
    }),
    prisma.transaction.count({
      where: {
        senderAccountNumber: senderAccount,
        receiverAccountNumber: receiverAccount,
      },
    }),
  ]);

  const velocityLastHour = velocityCount;
  const amountSumLastHour = recentTransactions.reduce(
    (acc, curr) => acc + Number(curr.amount),
    0
  );
  const isNewBeneficiary = data.isNewBeneficiary !== undefined
    ? Number(Boolean(data.isNewBeneficiary))
    : priorTransfersToRecipient === 0 ? 1 : 0;

  // 3. Assemble Feature Vector (preserving existing ML feature schema)
  const currentHour = new Date().getHours();
  const features = {
    amount,
    transactionType: data.transactionType || "UPI",
    hour: data.hour !== undefined ? Number(data.hour) : currentHour,
    velocityLastHour,
    amountSumLastHour,
    isNewBeneficiary,
    deviceType: data.deviceType || "Mobile",
    isForeignIp: data.isForeignIp !== undefined ? Number(Boolean(data.isForeignIp)) : 0,
    locationMismatch: data.locationMismatch !== undefined ? Number(Boolean(data.locationMismatch)) : 0,
  };

  // 4. Run Fraud Evaluation (ML Service with Safe Fallback)
  const evaluation = await evaluateTransactionFraud(features);

  // 5. Map Screening Decision to Monitoring Status (without assuming payment settlement)
  const screeningDecision = evaluation.decision;
  let monitoringStatus = "SCREENED";
  if (screeningDecision === "STEP_UP") {
    monitoringStatus = "UNDER_REVIEW";
  } else if (screeningDecision === "DECLINE") {
    monitoringStatus = "REJECTED";
  }

  // 6. Persist Transaction, RiskAssessment, Alert, and Case Atomically
  const outcome = await prisma.$transaction(async (tx) => {
    let transactionRecord;
    if (existingTx) {
      transactionRecord = await tx.transaction.update({
        where: { id: existingTx.id },
        data: {
          status: monitoringStatus,
          screeningDecision,
          paymentOutcome,
          city: data.city || "Mumbai",
          state: data.state || "Maharashtra",
          country: data.country || "India",
        },
      });
    } else {
      transactionRecord = await tx.transaction.create({
        data: {
          transactionId,
          referenceNumber,
          senderAccountNumber: senderAccount,
          receiverAccountNumber: receiverAccount,
          amount,
          currency: data.currency || "INR",
          transactionType: data.transactionType || "UPI",
          deviceId: data.deviceId || "DEV-DEFAULT",
          deviceType: data.deviceType || "Mobile",
          ipAddress: data.ipAddress || "127.0.0.1",
          city: data.city || "Mumbai",
          state: data.state || "Maharashtra",
          country: data.country || "India",
          status: monitoringStatus,
          screeningDecision,
          paymentOutcome,
        },
      });
    }

    const explanationPayload = JSON.stringify({
      decision: evaluation.decision,
      indicators: evaluation.indicators || [],
      explanation: evaluation.explanation,
      isFallback: evaluation.isFallback,
      criticalRuleTriggered: evaluation.criticalRuleTriggered,
      featuresUsed: features,
    });

    const riskAssessment = await tx.riskAssessment.create({
      data: {
        transactionId: transactionRecord.id,
        riskScore: evaluation.riskScore,
        prediction: evaluation.prediction,
        confidence: evaluation.confidence,
        modelVersion: evaluation.modelVersion,
        explanation: explanationPayload,
      },
    });

    // Trigger Alert & Investigation Case on DECLINE (High Risk)
    let alertRecord = null;
    let fraudCaseRecord = null;

    if (screeningDecision === "DECLINE") {
      const assignee = await tx.user.findFirst({
        where: {
          isActive: true,
          role: { in: ["ANALYST", "MANAGER", "ADMIN"] },
        },
        orderBy: { role: "asc" }, // Prioritize ANALYST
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

      const caseNumber = `CASE-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`;
      fraudCaseRecord = await tx.fraudCase.create({
        data: {
          caseNumber,
          alertId: alertRecord.id,
          assignedToId: assignee?.id || null,
          priority: severity === "CRITICAL" ? "URGENT" : "HIGH",
          status: "OPEN",
          description: `Flagged high-risk transaction ${transactionId} (Risk Score: ${evaluation.riskScore}/100): ${evaluation.explanation}`,
        },
      });
    }

    return {
      transaction: transactionRecord,
      riskAssessment,
      alert: alertRecord,
      fraudCase: fraudCaseRecord,
    };
  });

  return {
    success: true,
    screeningId: outcome.riskAssessment.id,
    transactionId: outcome.transaction.transactionId,
    referenceNumber: outcome.transaction.referenceNumber,
    status: outcome.transaction.status,
    screeningDecision: outcome.transaction.screeningDecision,
    decision: evaluation.decision,
    paymentOutcome: outcome.transaction.paymentOutcome,
    riskScore: evaluation.riskScore,
    riskCategory: evaluation.prediction,
    requiresAuth: evaluation.decision === "STEP_UP",
    decisionReason: evaluation.explanation,
    indicators: evaluation.indicators || [],
    modelVersion: evaluation.modelVersion,
    alertId: outcome.alert?.id || null,
    caseNumber: outcome.fraudCase?.caseNumber || null,
    timestamp: outcome.transaction.createdAt,
  };
};
