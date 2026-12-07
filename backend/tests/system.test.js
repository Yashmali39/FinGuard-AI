import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import app from "../src/app.js";
import prisma from "../src/lib/prisma.js";
import env from "../src/config/env.js";
import { evaluateTransactionFraud, scoreWithFallbackRules } from "../src/modules/fraud/fraud.service.js";

let server;
let baseUrl;
let adminToken;
let analystToken;

const makeRequest = async (path, options = {}) => {
  const url = `${baseUrl}${path}`;
  const headers = { "Content-Type": "application/json", ...options.headers };
  const res = await fetch(url, {
    method: options.method || "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, ok: res.ok, data };
};

describe("FinGuard AI & Dummy Banking System — Full Verification Suite", () => {
  before(async () => {
    // Start temporary HTTP server
    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, "127.0.0.1", () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    // Login Admin using configured admin credentials
    const adminRes = await makeRequest("/api/v1/auth/login", {
      method: "POST",
      body: { email: env.DEFAULT_ADMIN_EMAIL, password: env.DEFAULT_ADMIN_PASSWORD },
    });
    assert.equal(adminRes.status, 200, "Admin login should succeed");
    adminToken = adminRes.data.data.token;

    // Ensure analyst user has known test password
    const bcrypt = (await import("bcrypt")).default;
    const analystHash = await bcrypt.hash("Analyst@123", 10);
    await prisma.user.upsert({
      where: { email: "rahul@finguard.ai" },
      update: { password: analystHash, isActive: true },
      create: {
        userId: "EMP0002",
        name: "Rahul Sharma",
        email: "rahul@finguard.ai",
        password: analystHash,
        role: "ANALYST",
        department: "FRAUD_INVESTIGATION",
        isActive: true,
      },
    });

    // Ensure simulated bank accounts have known balances for deterministic tests
    await prisma.bankAccount.updateMany({
      data: { balance: 100000.00 },
    });

    // Login Analyst
    const analystRes = await makeRequest("/api/v1/auth/login", {
      method: "POST",
      body: { email: "rahul@finguard.ai", password: "Analyst@123" },
    });
    assert.equal(analystRes.status, 200, "Analyst login should succeed");
    analystToken = analystRes.data.data.token;
  });

  after(async () => {
    if (server) server.close();
    await prisma.$disconnect();
  });

  // Scenario 15: Password hash protection
  it("Scenario 15: Sensitive Data Exposure check — password hash is never returned in /profile or user endpoints", async () => {
    const res = await makeRequest("/api/v1/auth/profile", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.user.email, "admin@finguard.ai");
    assert.equal(res.data.user.password, undefined, "Password hash must NEVER be present in profile response");
  });

  // Scenario 14: Unauthorized access blocked
  it("Scenario 14: Protected endpoints reject requests without token or with invalid token", async () => {
    const unauthRes = await makeRequest("/api/v1/cases");
    assert.equal(unauthRes.status, 401);

    const invalidRes = await makeRequest("/api/v1/cases", {
      headers: { Authorization: "Bearer bad.token.here" },
    });
    assert.equal(invalidRes.status, 401);
    assert.equal(invalidRes.data.message, "Invalid access token");
  });

  // Scenario 10: ML Fallback Engine
  it("Scenario 10: Safe Fallback Policy — rule engine scores safely and never blindly approves", async () => {
    // High-risk inputs
    const highRiskFeatures = {
      amount: 600000,
      velocityLastHour: 6,
      hour: 3,
      isNewBeneficiary: 1,
      isForeignIp: 1,
      locationMismatch: 1,
    };
    const scored = scoreWithFallbackRules(highRiskFeatures);
    assert.equal(scored.decision, "DECLINE");
    assert.equal(scored.prediction, "FRAUD");
    assert.equal(scored.isFallback, true);
    assert.ok(scored.riskScore >= 71);
    assert.ok(scored.indicators.length > 0);
  });

  // Scenario 1, 2, 3: Valid low-risk transaction approved & balance updated
  it("Scenario 1, 2, 3: Valid low-risk payment is APPROVED, debits sender, and credits receiver", async () => {
    const senderAcc = "ACC100103"; // Rohan Verma has fresh velocity
    const receiverAcc = "ACC100101"; // Aarav

    const senderBefore = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });
    const receiverBefore = await prisma.bankAccount.findUnique({ where: { accountNumber: receiverAcc } });

    const transferAmount = 1500;

    const res = await makeRequest("/api/v1/bank/transfer", {
      method: "POST",
      body: {
        senderAccountNumber: senderAcc,
        receiverAccountNumber: receiverAcc,
        amount: transferAmount,
        transactionType: "UPI",
        hour: 14, // Regular daytime business hours
        isNewBeneficiary: 0,
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.data.decision, "APPROVE");
    assert.equal(res.data.data.status, "COMPLETED");

    // Verify database balances updated atomically
    const senderAfter = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });
    const receiverAfter = await prisma.bankAccount.findUnique({ where: { accountNumber: receiverAcc } });

    assert.equal(Number(senderAfter.balance), Number(senderBefore.balance) - transferAmount);
    assert.equal(Number(receiverAfter.balance), Number(receiverBefore.balance) + transferAmount);
  });

  // Scenario 4, 5, 11, 12: High-risk transaction declined, balances untouched, alert & case opened
  it("Scenario 4, 5, 11, 12: High-risk payment is DECLINED, balance untouched, Alert and FraudCase opened", async () => {
    const senderAcc = "ACC100101"; // Aarav has ~98,500 INR
    const muleAcc = "ACC999999";

    const senderBefore = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });
    const muleBefore = await prisma.bankAccount.findUnique({ where: { accountNumber: muleAcc } });

    const res = await makeRequest("/api/v1/bank/transfer", {
      method: "POST",
      body: {
        senderAccountNumber: senderAcc,
        receiverAccountNumber: muleAcc,
        amount: 80000, // Within balance (80,000 <= 98,500), but high-risk triggers DECLINE
        transactionType: "RTGS",
        isForeignIp: 1,
        isNewBeneficiary: 1,
      },
    });

    assert.equal(res.status, 403);
    assert.equal(res.data.data.decision, "DECLINE");
    assert.equal(res.data.data.status, "REJECTED");

    // Verify bank balance NOT debited
    const senderAfter = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });
    const muleAfter = await prisma.bankAccount.findUnique({ where: { accountNumber: muleAcc } });
    assert.equal(Number(senderAfter.balance), Number(senderBefore.balance));
    assert.equal(Number(muleAfter.balance), Number(muleBefore.balance));

    // Verify Alert was created
    const txId = res.data.data.transactionId;
    const alert = await prisma.alert.findFirst({
      where: { transaction: { transactionId: txId } },
      include: { fraudCase: true },
    });
    assert.ok(alert, "Fraud Alert must be created for declined transaction");
    assert.equal(alert.status, "OPEN");

    // Verify FraudCase was created
    assert.ok(alert.fraudCase, "Fraud Case must be created and linked to Alert");
    assert.equal(alert.fraudCase.status, "OPEN");
  });

  // Scenario 6, 7, 8: Step-up authentication flow
  it("Scenario 6, 7, 8: Suspicious transaction requires Step-Up OTP, invalid OTP fails, valid OTP completes payment", async () => {
    const senderAcc = "ACC100102"; // Priya has 101,500 INR
    const receiverAcc = "ACC100103";
    const transferAmount = 25000;

    const senderBefore = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });

    // Step 1: Initiate transfer requiring step-up
    const initiateRes = await makeRequest("/api/v1/bank/transfer", {
      method: "POST",
      body: {
        senderAccountNumber: senderAcc,
        receiverAccountNumber: receiverAcc,
        amount: transferAmount,
        transactionType: "IMPS",
        isNewBeneficiary: 1,
        hour: 2, // Midnight hour with new beneficiary triggers STEP_UP
      },
    });

    assert.equal(initiateRes.status, 200);
    assert.equal(initiateRes.data.data.decision, "STEP_UP");
    assert.equal(initiateRes.data.data.status, "OTP_REQUIRED");
    const txId = initiateRes.data.data.transactionId;

    // Verify sender balance NOT yet debited
    const senderMid = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });
    assert.equal(Number(senderMid.balance), Number(senderBefore.balance));

    // Step 2: Try invalid OTP
    const invalidOtpRes = await makeRequest("/api/v1/bank/transfer/confirm-otp", {
      method: "POST",
      body: { transactionId: txId, otp: "999999" },
    });
    assert.equal(invalidOtpRes.status, 400);

    // Step 3: Provide valid simulated OTP (123456)
    const validOtpRes = await makeRequest("/api/v1/bank/transfer/confirm-otp", {
      method: "POST",
      body: { transactionId: txId, otp: "123456" },
    });
    assert.equal(validOtpRes.status, 200);
    assert.equal(validOtpRes.data.data.status, "COMPLETED");

    // Verify sender balance now debited
    const senderAfter = await prisma.bankAccount.findUnique({ where: { accountNumber: senderAcc } });
    assert.equal(Number(senderAfter.balance), Number(senderBefore.balance) - transferAmount);
  });

  // Scenario 9: Idempotency check
  it("Scenario 9: Screening idempotency prevents duplicate evaluation and duplicate records", async () => {
    const payload = {
      transactionId: `IDEMP_TXN_${Date.now()}`,
      referenceNumber: `IDEMP_REF_${Date.now()}`,
      senderAccountNumber: "ACC100101",
      receiverAccountNumber: "ACC100102",
      amount: 1200,
      transactionType: "UPI",
    };

    const first = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      body: payload,
    });
    assert.equal(first.status, 200);

    const second = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      body: payload,
    });
    assert.equal(second.status, 200);
    assert.equal(second.data.data.isDuplicate, true);
    assert.equal(second.data.data.transactionId, payload.transactionId);
  });

  // Scenario 13: Case Notes & Resolution
  it("Scenario 13: Analyst can add investigation notes and update case resolution", async () => {
    const openCase = await prisma.fraudCase.findFirst({
      where: { status: "OPEN" },
    });
    assert.ok(openCase, "At least one open case should exist from prior tests");

    // Add Note
    const noteRes = await makeRequest(`/api/v1/cases/${openCase.id}/notes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: { content: "Contacted customer; transaction confirmed unauthorized." },
    });
    assert.equal(noteRes.status, 201);
    assert.equal(noteRes.data.data.content, "Contacted customer; transaction confirmed unauthorized.");

    // Update Status to CONFIRMED_FRAUD
    const updateRes = await makeRequest(`/api/v1/cases/${openCase.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: { status: "CONFIRMED_FRAUD" },
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.data.data.status, "CONFIRMED_FRAUD");
  });

  // Scenario 16: Safe query params & sort whitelist
  it("Scenario 16: Unsafe query parameters return validation error instead of 500 crash", async () => {
    const res = await makeRequest("/api/v1/transactions?sortBy=maliciousColumn", {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.message, "Invalid query parameters");
  });

  // Scenario 18: Dashboard metrics reflect actual data
  it("Scenario 18: Dashboard summary reflects live transaction and case counts", async () => {
    const res = await makeRequest("/api/v1/dashboard/summary", {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(res.status, 200);
    assert.ok(res.data.data.totalTransactions > 0);
    assert.ok(res.data.data.fraudTransactions >= 1);
  });
});
