import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { assertSafeTestEnvironment, assertConnectedToApprovedTestDb } from "./helpers/testDbGuard.js";

assertSafeTestEnvironment();
process.env.API_KEY_PEPPER =
  process.env.API_KEY_PEPPER || "phase2-test-pepper-at-least-32-characters-long-1234";

import app from "../src/app.js";
import prisma from "../src/lib/prisma.js";
import env from "../src/config/env.js";
import { evaluateTransactionFraud, scoreWithFallbackRules } from "../src/modules/fraud/fraud.service.js";
import { evaluateHybridRiskDecision } from "../src/modules/policy/policy.service.js";

let server;
let baseUrl;
let adminToken;
let analystToken;
let serviceApiKey;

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

describe("FinGuard AI — Phase 1 Regression & Decoupled Fraud Platform Verification", () => {
  before(async () => {
    await assertConnectedToApprovedTestDb(prisma);

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, "127.0.0.1", () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });

    const bcrypt = (await import("bcrypt")).default;
    const adminHash = await bcrypt.hash(env.DEFAULT_ADMIN_PASSWORD, 10);
    await prisma.user.upsert({
      where: { email: env.DEFAULT_ADMIN_EMAIL },
      update: { password: adminHash, isActive: true, role: "ADMIN" },
      create: {
        userId: "EMP0001",
        name: "System Administrator",
        email: env.DEFAULT_ADMIN_EMAIL,
        password: adminHash,
        role: "ADMIN",
        department: "FRAUD_INVESTIGATION",
        isActive: true,
      },
    });

    const adminRes = await makeRequest("/api/v1/auth/login", {
      method: "POST",
      body: { email: env.DEFAULT_ADMIN_EMAIL, password: env.DEFAULT_ADMIN_PASSWORD },
    });
    assert.equal(adminRes.status, 200, "Admin login should succeed");
    adminToken = adminRes.data.data.token;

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

    const analystRes = await makeRequest("/api/v1/auth/login", {
      method: "POST",
      body: { email: "rahul@finguard.ai", password: "Analyst@123" },
    });
    assert.equal(analystRes.status, 200, "Analyst login should succeed");
    analystToken = analystRes.data.data.token;

    // Ensure singleton BankConfig is enabled for regression screening tests
    await makeRequest("/api/v1/integration/config", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        bankName: "Regression Test Bank",
        bankCode: "REGTEST",
        technicalContactName: "Regression Admin",
        technicalContactEmail: "reg@bank.example",
        isEnabled: true,
      },
    });

    const credRes = await makeRequest("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "Regression Screening Service",
        scopes: ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"],
      },
    });
    assert.equal(credRes.status, 201);
    serviceApiKey = credRes.data.data.rawKey;
  });

  after(async () => {
    if (server) server.close();
    await prisma.$disconnect();
  });

  it("1. Backend starts independently without banking module and serves /health", async () => {
    const res = await makeRequest("/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.status, "healthy");
    assert.equal(prisma.bankAccount, undefined, "BankAccount Prisma delegate must not exist");
  });

  it("2. Removed banking and OTP endpoints return 404", async () => {
    const accountsRes = await makeRequest("/api/v1/bank/accounts");
    assert.equal(accountsRes.status, 404);

    const transferRes = await makeRequest("/api/v1/bank/transfer", {
      method: "POST",
      body: { senderAccountNumber: "EXT-1", receiverAccountNumber: "EXT-2", amount: 100 },
    });
    assert.equal(transferRes.status, 404);

    const verifyOtpRes = await makeRequest("/api/v1/screening/verify-otp", {
      method: "POST",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: { transactionId: "TXN1", otp: "123456" },
    });
    assert.equal(verifyOtpRes.status, 404);
  });

  it("3. Authentication & Profile sanitization — password hash is never returned", async () => {
    const res = await makeRequest("/api/v1/auth/profile", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.user.email, env.DEFAULT_ADMIN_EMAIL);
    assert.equal(res.data.user.password, undefined, "Password hash must NEVER be present");
  });

  it("4. Protected endpoints & screening reject unauthorized / unauthenticated requests", async () => {
    const unauthCases = await makeRequest("/api/v1/cases");
    assert.equal(unauthCases.status, 401);

    const unauthScreening = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      body: { externalTransactionId: "EXT-1", amount: 500 },
    });
    assert.equal(unauthScreening.status, 401);

    const invalidRes = await makeRequest("/api/v1/cases", {
      headers: { Authorization: "Bearer bad.token.here" },
    });
    assert.equal(invalidRes.status, 401);
    assert.equal(invalidRes.data.message, "Invalid access token");

    const forbiddenUserCreate = await makeRequest("/api/v1/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: {
        name: "Unauthorized Create",
        email: "unauth_create@finguard.ai",
        password: "Password@123",
        role: "ANALYST",
        department: "COMPLIANCE",
      },
    });
    assert.equal(forbiddenUserCreate.status, 403);
  });

  it("5. Fallback rule engine scores high-risk features safely", async () => {
    const scored = scoreWithFallbackRules({
      amount: 600000,
      velocityLastHour: 6,
      hour: 3,
      isNewBeneficiary: 1,
      isForeignIp: 1,
      locationMismatch: 1,
    });
    assert.equal(scored.decision, "DECLINE");
    // Phase 3 business policy (P3-A02): DECLINE maps legacy prediction to SUSPICIOUS, never confirmed FRAUD
    assert.equal(scored.prediction, "SUSPICIOUS");
    assert.equal(scored.riskClassification, "SUSPECTED");
    assert.equal(scored.verifiedFraudLabel, "UNKNOWN");
    assert.equal(scored.isFallback, true);
    assert.ok(scored.riskScore >= 71);
    assert.ok(scored.indicators.length > 0);
  });

  it("6. Screening APPROVE does NOT automatically mark payment as settled", async () => {
    const unique = Date.now();
    const res = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceApiKey}`,
        "Idempotency-Key": `reg-app-${unique}`,
      },
      body: {
        externalTransactionId: `TXN_APP_${unique}`,
        senderToken: `EXT-SENDER-${unique}`,
        receiverToken: `EXT-RECV-${unique}`,
        amount: "1250.00",
        currency: "INR",
        transactionType: "UPI",
        occurredAt: "2026-12-08T08:30:00Z", // 14:00 IST
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.data.decision, "APPROVE");
    assert.equal(res.data.data.screeningDecision, "APPROVE");
    assert.equal(res.data.data.status, "SCREENED");
    assert.equal(res.data.data.paymentOutcome, "UNKNOWN");
    assert.equal(res.data.data.requiresAuth, false);
    assert.equal(res.data.data.otpPrompt, undefined);

    const saved = await prisma.transaction.findUnique({
      where: { transactionId: `TXN_APP_${unique}` },
      include: { riskAssessment: true },
    });
    assert.ok(saved);
    assert.equal(saved.status, "SCREENED");
    assert.equal(saved.screeningDecision, "APPROVE");
    assert.equal(saved.paymentOutcome, "UNKNOWN");
    assert.equal(saved.riskAssessment.prediction, "SAFE");
  });

  it("7. Screening STEP_UP preserves decision without generating or verifying a banking OTP", async () => {
    const unique = Date.now();
    const res = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceApiKey}`,
        "Idempotency-Key": `reg-step-${unique}`,
      },
      body: {
        externalTransactionId: `TXN_STEP_${unique}`,
        senderToken: `EXT-STEP-S-${unique}`,
        receiverToken: `EXT-STEP-R-${unique}`,
        amount: "50000.00",
        currency: "INR",
        transactionType: "IMPS",
        occurredAt: "2026-12-07T20:30:00Z", // 02:00 IST
        deviceType: "Desktop",
        context: { isForeignIp: false, locationMismatch: true },
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.data.decision, "STEP_UP");
    assert.equal(res.data.data.screeningDecision, "STEP_UP");
    assert.equal(res.data.data.requiresAuth, true);
    assert.equal(res.data.data.otpPrompt, undefined, "FinGuard must never return an OTP prompt");
    assert.equal(res.data.data.status, "UNDER_REVIEW");
    assert.equal(res.data.data.paymentOutcome, "UNKNOWN");

    const saved = await prisma.transaction.findUnique({
      where: { transactionId: `TXN_STEP_${unique}` },
    });
    assert.equal(saved.status, "UNDER_REVIEW");
    assert.equal(saved.screeningDecision, "STEP_UP");
  });

  it("8. Screening DECLINE persists RiskAssessment and opens Alert & FraudCase", async () => {
    const unique = Date.now();
    const res = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceApiKey}`,
        "Idempotency-Key": `reg-dec-${unique}`,
      },
      body: {
        externalTransactionId: `TXN_DEC_${unique}`,
        senderToken: `EXT-DEC-S-${unique}`,
        receiverToken: `EXT-MULE-${unique}`,
        amount: "600000.00",
        currency: "INR",
        transactionType: "RTGS",
        occurredAt: "2026-12-08T10:00:00Z",
        deviceType: "Desktop",
        context: { isForeignIp: true, locationMismatch: true },
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.data.data.decision, "DECLINE");
    assert.equal(res.data.data.screeningDecision, "DECLINE");
    assert.equal(res.data.data.status, "REJECTED");
    assert.ok(res.data.data.alertId, "Alert ID should be returned");
    assert.ok(res.data.data.caseNumber, "Case number should be returned");

    const alert = await prisma.alert.findFirst({
      where: { transaction: { transactionId: `TXN_DEC_${unique}` } },
      include: { fraudCase: true },
    });
    assert.ok(alert);
    assert.equal(alert.status, "OPEN");
    assert.ok(alert.fraudCase);
    assert.equal(alert.fraudCase.status, "OPEN");
  });

  it("9. Screening idempotency prevents duplicate evaluation and duplicate records", async () => {
    const unique = Date.now();
    const payload = {
      externalTransactionId: `IDEMP_TXN_${unique}`,
      senderToken: "EXT-IDEMP-1",
      receiverToken: "EXT-IDEMP-2",
      amount: "1200.00",
      currency: "INR",
      transactionType: "UPI",
      occurredAt: "2026-12-08T11:00:00Z",
      deviceType: "Mobile",
    };

    const headers = {
      Authorization: `Bearer ${serviceApiKey}`,
      "Idempotency-Key": `reg-idemp-${unique}`,
    };

    const first = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      headers,
      body: payload,
    });
    assert.equal(first.status, 200);

    const second = await makeRequest("/api/v1/screening/evaluate", {
      method: "POST",
      headers,
      body: payload,
    });
    assert.equal(second.status, 200);
    assert.equal(second.data.data.isReplay, true);
    assert.equal(second.data.data.externalTransactionId, payload.externalTransactionId);
  });

  it("10. Investigation case notes, case updates, and alert updates remain functional", async () => {
    const openCase = await prisma.fraudCase.findFirst({
      where: { status: "OPEN", alert: { transaction: { isSandbox: false } } },
      include: { alert: true },
    });
    assert.ok(openCase, "At least one open case should exist");

    const noteRes = await makeRequest(`/api/v1/cases/${openCase.id}/notes`, {
      method: "POST",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: { content: "Verified with external institution; confirmed unauthorized." },
    });
    assert.equal(noteRes.status, 201);
    assert.equal(
      noteRes.data.data.content,
      "Verified with external institution; confirmed unauthorized."
    );

    const updateRes = await makeRequest(`/api/v1/cases/${openCase.id}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: { status: "CONFIRMED_FRAUD" },
    });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.data.data.status, "CONFIRMED_FRAUD");

    const alertUpdateRes = await makeRequest(`/api/v1/alerts/${openCase.alertId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${analystToken}` },
      body: { status: "RESOLVED" },
    });
    assert.equal(alertUpdateRes.status, 200);
    assert.equal(alertUpdateRes.data.data.status, "RESOLVED");
  });

  it("11. Query parameter validation allows valid queries and rejects unsafe sort columns", async () => {
    const validRes = await makeRequest("/api/v1/transactions?page=1&limit=10", {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(validRes.status, 200);
    assert.equal(validRes.data.success, true);
    assert.ok(Array.isArray(validRes.data.data));

    const res = await makeRequest("/api/v1/transactions?sortBy=maliciousColumn", {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(res.status, 400);
    assert.equal(res.data.success, false);
    assert.equal(res.data.message, "Invalid query parameters");
  });

  it("12. Dashboard and Reports APIs remain functional", async () => {
    const [summaryRes, distRes, trendsRes, repSummaryRes, repTypeRes, repAnalystRes] =
      await Promise.all([
        makeRequest("/api/v1/dashboard/summary", {
          headers: { Authorization: `Bearer ${analystToken}` },
        }),
        makeRequest("/api/v1/dashboard/risk-distribution", {
          headers: { Authorization: `Bearer ${analystToken}` },
        }),
        makeRequest("/api/v1/dashboard/fraud-trends", {
          headers: { Authorization: `Bearer ${analystToken}` },
        }),
        makeRequest("/api/v1/reports/summary", {
          headers: { Authorization: `Bearer ${analystToken}` },
        }),
        makeRequest("/api/v1/reports/fraud-by-type", {
          headers: { Authorization: `Bearer ${analystToken}` },
        }),
        makeRequest("/api/v1/reports/analyst-workload", {
          headers: { Authorization: `Bearer ${analystToken}` },
        }),
      ]);

    assert.equal(summaryRes.status, 200);
    assert.ok(summaryRes.data.data.screenedTransactions > 0);
    assert.ok(summaryRes.data.data.screenedVolumeInr > 0);
    assert.equal(distRes.status, 200);
    assert.equal(trendsRes.status, 200);
    assert.equal(repSummaryRes.status, 200);
    assert.equal(repTypeRes.status, 200);
    assert.equal(repAnalystRes.status, 200);
  });

  it("13. ML evaluation bridge and hybrid risk policy produce valid score and decision structure", async () => {
    const result = await evaluateTransactionFraud({
      amount: 1500,
      transactionType: "UPI",
      hour: 13,
      velocityLastHour: 0,
      amountSumLastHour: 0,
      isNewBeneficiary: 0,
      deviceType: "Mobile",
      isForeignIp: 0,
      locationMismatch: 0,
    });
    assert.equal(result.success, true);
    assert.ok(typeof result.riskScore === "number");
    assert.ok(typeof result.rawRiskScore === "number");
    assert.ok(["ML", "RULES_FALLBACK"].includes(result.evaluationSource));

    const policyOutcome = evaluateHybridRiskDecision({
      scoreInfo: result,
      policy: {
        suspicionThreshold: 31,
        scoreBasedDeclineEnabled: false,
        declineThreshold: 71,
      },
    });
    assert.ok(["APPROVE", "STEP_UP", "DECLINE"].includes(policyOutcome.decision));
    assert.ok(["LOW_RISK", "SUSPECTED"].includes(policyOutcome.riskClassification));
  });
});
