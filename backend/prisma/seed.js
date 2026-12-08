import {
  PrismaClient,
  Role,
  Department,
  TransactionType,
  TransactionStatus,
  ScreeningDecision,
  PaymentOutcome,
  Prediction,
  Severity,
  AlertStatus,
  AlertSource,
  Priority,
  FraudCaseStatus,
} from "@prisma/client";
import bcrypt from "bcrypt";
import env from "../src/config/env.js";

const prisma = new PrismaClient();

async function main() {
  // 1. Seed Admin
  const existingAdmin = await prisma.user.findUnique({
    where: { email: env.DEFAULT_ADMIN_EMAIL },
  });

  if (!existingAdmin) {
    const hashedPassword = await bcrypt.hash(env.DEFAULT_ADMIN_PASSWORD, 10);

    await prisma.user.create({
      data: {
        userId: "EMP0001",
        name: "System Administrator",
        email: env.DEFAULT_ADMIN_EMAIL,
        password: hashedPassword,
        role: Role.ADMIN,
        department: Department.FRAUD_INVESTIGATION,
        isActive: true,
      },
    });
    console.log("Default Admin Created Successfully!");
  } else {
    console.log("Admin already exists.");
  }

  // 2. Seed Default Analyst
  let analyst = await prisma.user.findUnique({
    where: { email: "rahul@finguard.ai" },
  });

  if (!analyst) {
    const analystPassword = await bcrypt.hash("Analyst@123", 10);
    analyst = await prisma.user.create({
      data: {
        userId: "EMP0002",
        name: "Rahul Sharma",
        email: "rahul@finguard.ai",
        password: analystPassword,
        role: Role.ANALYST,
        department: Department.FRAUD_INVESTIGATION,
        isActive: true,
      },
    });
    console.log("Default Analyst Created Successfully!");
  }

  // 3. Seed Synthetic Fraud-Monitoring Records (no dummy bank accounts)
  const existingTxCount = await prisma.transaction.count();
  if (existingTxCount === 0) {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const sampleRecords = [
      {
        transactionId: "TXN-SEED-1001",
        referenceNumber: "REF-SEED-1001",
        senderAccountNumber: "EXT-IND-884101",
        receiverAccountNumber: "EXT-IND-442910",
        amount: 2450,
        transactionType: TransactionType.UPI,
        deviceId: "DEV-IOS-101",
        deviceType: "Mobile",
        ipAddress: "103.21.58.12",
        city: "Mumbai",
        state: "Maharashtra",
        country: "India",
        status: TransactionStatus.SCREENED,
        screeningDecision: ScreeningDecision.APPROVE,
        paymentOutcome: PaymentOutcome.SETTLED,
        createdAt: new Date(now - 3 * dayMs),
        risk: {
          riskScore: 12,
          prediction: Prediction.SAFE,
          confidence: 0.94,
          modelVersion: "banking_fraud_v1.0",
          explanation: JSON.stringify({
            decision: "APPROVE",
            indicators: [],
            explanation: "Transaction behavior conforms to legitimate historical patterns.",
          }),
        },
      },
      {
        transactionId: "TXN-SEED-1002",
        referenceNumber: "REF-SEED-1002",
        senderAccountNumber: "EXT-IND-884102",
        receiverAccountNumber: "EXT-IND-773120",
        amount: 42500,
        transactionType: TransactionType.IMPS,
        deviceId: "DEV-WEB-204",
        deviceType: "Desktop",
        ipAddress: "49.36.112.45",
        city: "Bengaluru",
        state: "Karnataka",
        country: "India",
        status: TransactionStatus.UNDER_REVIEW,
        screeningDecision: ScreeningDecision.STEP_UP,
        paymentOutcome: PaymentOutcome.PENDING,
        createdAt: new Date(now - 2 * dayMs),
        risk: {
          riskScore: 54,
          prediction: Prediction.SUSPICIOUS,
          confidence: 0.78,
          modelVersion: "banking_fraud_v1.0",
          explanation: JSON.stringify({
            decision: "STEP_UP",
            indicators: ["Payment to first-time beneficiary account"],
            explanation: "Elevated risk score; external institution step-up verification advised.",
          }),
        },
      },
      {
        transactionId: "TXN-SEED-1003",
        referenceNumber: "REF-SEED-1003",
        senderAccountNumber: "EXT-IND-884103",
        receiverAccountNumber: "EXT-MULE-999104",
        amount: 580000,
        transactionType: TransactionType.RTGS,
        deviceId: "DEV-UNK-901",
        deviceType: "Desktop",
        ipAddress: "185.220.101.4",
        city: "Frankfurt",
        state: "HE",
        country: "Germany",
        status: TransactionStatus.REJECTED,
        screeningDecision: ScreeningDecision.DECLINE,
        paymentOutcome: PaymentOutcome.DECLINED,
        createdAt: new Date(now - 1 * dayMs),
        risk: {
          riskScore: 93,
          prediction: Prediction.FRAUD,
          confidence: 0.96,
          modelVersion: "banking_fraud_v1.0",
          explanation: JSON.stringify({
            decision: "DECLINE",
            indicators: [
              "Critical transaction value exceeding ₹500,000",
              "Transaction initiated from foreign IP or anonymizing proxy",
              "Geographic location mismatch between account registration and transaction origin",
            ],
            explanation: "Critical transaction value exceeding ₹500,000; Transaction initiated from foreign IP or known proxy network",
          }),
        },
        alert: {
          severity: Severity.CRITICAL,
          status: AlertStatus.OPEN,
          generatedBy: AlertSource.AI_MODEL,
          reason: "Critical transaction value exceeding ₹500,000; Foreign IP origin mismatch",
          caseData: {
            caseNumber: "CASE-SEED-001",
            priority: Priority.URGENT,
            status: FraudCaseStatus.OPEN,
            description: "High-value cross-border RTGS transfer flagged for mule-account risk.",
            note: "Initial triage started; awaiting external institution confirmation.",
          },
        },
      },
      {
        transactionId: "TXN-SEED-1004",
        referenceNumber: "REF-SEED-1004",
        senderAccountNumber: "EXT-IND-884109",
        receiverAccountNumber: "EXT-MULE-999210",
        amount: 195000,
        transactionType: TransactionType.NEFT,
        deviceId: "DEV-AND-512",
        deviceType: "Mobile",
        ipAddress: "103.88.14.99",
        city: "Delhi",
        state: "Delhi",
        country: "India",
        status: TransactionStatus.REJECTED,
        screeningDecision: ScreeningDecision.DECLINE,
        paymentOutcome: PaymentOutcome.DECLINED,
        createdAt: new Date(now),
        risk: {
          riskScore: 81,
          prediction: Prediction.FRAUD,
          confidence: 0.89,
          modelVersion: "RULES_FALLBACK_V1",
          explanation: JSON.stringify({
            decision: "DECLINE",
            indicators: [
              "Elevated transaction velocity: 4 transactions in past 60 minutes",
              "High transaction value (Amount: ₹195,000)",
            ],
            explanation: "Elevated transaction velocity; High transaction value to newly added beneficiary",
          }),
        },
        alert: {
          severity: Severity.HIGH,
          status: AlertStatus.IN_PROGRESS,
          generatedBy: AlertSource.RULE_ENGINE,
          reason: "Elevated transaction velocity & high-value new beneficiary transfer",
          caseData: {
            caseNumber: "CASE-SEED-002",
            priority: Priority.HIGH,
            status: FraudCaseStatus.UNDER_INVESTIGATION,
            description: "Rapid NEFT bursts flagged by velocity rule engine.",
            note: "Reviewing linked device fingerprint across recent sessions.",
          },
        },
      },
    ];

    for (const item of sampleRecords) {
      const tx = await prisma.transaction.create({
        data: {
          transactionId: item.transactionId,
          referenceNumber: item.referenceNumber,
          senderAccountNumber: item.senderAccountNumber,
          receiverAccountNumber: item.receiverAccountNumber,
          amount: item.amount,
          currency: "INR",
          transactionType: item.transactionType,
          deviceId: item.deviceId,
          deviceType: item.deviceType,
          ipAddress: item.ipAddress,
          city: item.city,
          state: item.state,
          country: item.country,
          status: item.status,
          screeningDecision: item.screeningDecision,
          paymentOutcome: item.paymentOutcome,
          ingestionSource: "LEGACY_PHASE1",
          isSandbox: false,
          occurredAt: item.createdAt,
          createdAt: item.createdAt,
        },
      });

      await prisma.riskAssessment.create({
        data: {
          transactionId: tx.id,
          riskScore: item.risk.riskScore,
          prediction: item.risk.prediction,
          confidence: item.risk.confidence,
          modelVersion: item.risk.modelVersion,
          evaluationSource:
            item.risk.modelVersion === "RULES_FALLBACK_V1" ? "RULES_FALLBACK" : "ML",
          explanation: item.risk.explanation,
          evaluatedAt: item.createdAt,
        },
      });

      if (item.alert) {
        const createdAlert = await prisma.alert.create({
          data: {
            transactionId: tx.id,
            assignedToId: analyst?.id || null,
            severity: item.alert.severity,
            status: item.alert.status,
            generatedBy: item.alert.generatedBy,
            reason: item.alert.reason,
            createdAt: item.createdAt,
          },
        });

        const createdCase = await prisma.fraudCase.create({
          data: {
            caseNumber: item.alert.caseData.caseNumber,
            alertId: createdAlert.id,
            assignedToId: analyst?.id || null,
            priority: item.alert.caseData.priority,
            status: item.alert.caseData.status,
            description: item.alert.caseData.description,
            openedAt: item.createdAt,
          },
        });

        if (analyst && item.alert.caseData.note) {
          await prisma.investigationNote.create({
            data: {
              fraudCaseId: createdCase.id,
              userId: analyst.id,
              content: item.alert.caseData.note,
            },
          });
        }
      }
    }
    console.log("Synthetic Fraud-Monitoring Records Seeded Successfully!");
  } else {
    console.log("Existing transaction records detected; skipping synthetic record seeding.");
  }
}

main()
  .catch((error) => {
    console.error("Error while seeding:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
