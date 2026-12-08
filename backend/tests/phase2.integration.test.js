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
import { screenTransaction } from "../src/modules/screening/screening.service.js";
import { flushIntegrationRequestLogs } from "../src/modules/audit/audit.service.js";

let server;
let baseUrl;
let adminToken;
let managerToken;
let analystToken;

const req = async (path, options = {}) => {
  const headers = { "Content-Type": "application/json", ...options.headers };
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, data };
};

describe("FinGuard AI — Phase 2 Single-Bank Integration, Concurrency & Security Suite", () => {
  before(async () => {
    await assertConnectedToApprovedTestDb(prisma);

    await new Promise((resolve) => {
      server = http.createServer(app);
      server.listen(0, "127.0.0.1", () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });

    const bcrypt = (await import("bcrypt")).default;
    const adminHash = await bcrypt.hash(env.DEFAULT_ADMIN_PASSWORD, 10);
    const managerHash = await bcrypt.hash("Manager@123", 10);
    const analystHash = await bcrypt.hash("Analyst@123", 10);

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

    await prisma.user.upsert({
      where: { email: "manager@finguard.ai" },
      update: { password: managerHash, isActive: true, role: "MANAGER" },
      create: {
        userId: "EMP0003",
        name: "Priya Manager",
        email: "manager@finguard.ai",
        password: managerHash,
        role: "MANAGER",
        department: "RISK_MANAGEMENT",
        isActive: true,
      },
    });

    await prisma.user.upsert({
      where: { email: "rahul@finguard.ai" },
      update: { password: analystHash, isActive: true, role: "ANALYST" },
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

    adminToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: env.DEFAULT_ADMIN_EMAIL, password: env.DEFAULT_ADMIN_PASSWORD },
      })
    ).data.data.token;

    managerToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: "manager@finguard.ai", password: "Manager@123" },
      })
    ).data.data.token;

    analystToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: "rahul@finguard.ai", password: "Analyst@123" },
      })
    ).data.data.token;
  });

  after(async () => {
    await flushIntegrationRequestLogs();
    if (server) server.close();
    await prisma.$disconnect();
  });

  it("17.1 BankConfig singleton DB enforcement, ADMIN-only RBAC, and AuditLog creation", async () => {
    // MANAGER and ANALYST must be denied
    const mgrRes = await req("/api/v1/integration/config", {
      method: "PUT",
      headers: { Authorization: `Bearer ${managerToken}` },
      body: {
        bankName: "Unauthorized Bank",
        bankCode: "UNAUTH",
        technicalContactName: "Mgr",
        technicalContactEmail: "m@bank.example",
      },
    });
    assert.equal(mgrRes.status, 403);

    const analystRes = await req("/api/v1/integration/config");
    assert.equal(analystRes.status, 401);

    const analystAuthRes = await req("/api/v1/integration/config", {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(analystAuthRes.status, 403);

    // ADMIN updates singleton BankConfig
    const saveRes = await req("/api/v1/integration/config", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        bankName: "Horizon National Bank",
        bankCode: "HNB_IN",
        technicalContactName: "Priya Nair",
        technicalContactEmail: "risk@hnb.example",
        notificationEndpoint: "https://internal.hnb.example/webhook",
        isEnabled: true,
      },
    });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.data.data.config.environment, "SANDBOX");
    assert.equal(saveRes.data.data.config.notificationDeliveryEnabled, false);

    // Verify DB-level singleton CHECK constraint blocks a second BankConfig row
    await assert.rejects(() =>
      prisma.bankConfig.create({
        data: {
          singletonKey: "SECOND_BANK",
          bankName: "Rogue Second Bank",
          bankCode: "ROGUE",
          technicalContactName: "X",
          technicalContactEmail: "x@rogue.example",
        },
      })
    );

    const configCount = await prisma.bankConfig.count();
    assert.equal(configCount, 1);

    const audit = await prisma.auditLog.findFirst({
      where: { resourceType: "BankConfig" },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(audit);
  });

  it("17.2 ApiCredential lifecycle: one-time secret, no keyHash leak, rotation, revocation, expiration & scopes", async () => {
    const uniqueSlug = `upi-switch-${Date.now()}`;
    const createRes = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "UPI Payment Switch",
        serviceIdentity: uniqueSlug,
        scopes: ["SCREENING_WRITE"],
        expiresInDays: 30,
      },
    });
    assert.equal(createRes.status, 201);
    const credId = createRes.data.data.credential.id;
    const rawKey = createRes.data.data.rawKey;
    assert.ok(rawKey.startsWith("fg_test_"));

    // List endpoint must never return keyHash or rawKey
    const listRes = await req("/api/v1/integration/credentials", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listRes.status, 200);
    for (const item of listRes.data.data) {
      assert.equal(item.keyHash, undefined);
      assert.equal(item.rawKey, undefined);
    }

    // Service credential cannot access human ADMIN routes
    const adminRouteWithSvc = await req("/api/v1/users", {
      headers: { Authorization: `Bearer ${rawKey}` },
    });
    assert.equal(adminRouteWithSvc.status, 401);

    // Human JWT cannot authenticate to service screening route
    const svcRouteWithJwt = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Idempotency-Key": "jwt-reject-1",
      },
      body: {
        externalTransactionId: "JWT-REJECT-1",
        amount: "100.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: "A",
        receiverToken: "B",
        occurredAt: "2026-12-08T12:00:00Z",
        deviceType: "Mobile",
      },
    });
    assert.equal(svcRouteWithJwt.status, 401);

    // Scope enforcement: SCREENING_WRITE key cannot report payment outcome (OUTCOME_WRITE)
    const insufficientScopeRes = await req("/api/v1/transactions/outcome", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}` },
      body: {
        eventId: "EVT-SCOPE-1",
        externalTransactionId: "NON-EXISTENT",
        paymentOutcome: "SETTLED",
        occurredAt: "2026-12-08T12:05:00Z",
      },
    });
    assert.equal(insufficientScopeRes.status, 403);

    // Rotation immediately invalidates old key and issues replacement preserving serviceIdentity
    const rotateRes = await req(`/api/v1/integration/credentials/${credId}/rotate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {},
    });
    assert.equal(rotateRes.status, 200);
    const rotatedId = rotateRes.data.data.credential.id;
    const rotatedKey = rotateRes.data.data.rawKey;
    assert.equal(rotateRes.data.data.credential.serviceIdentity, uniqueSlug);
    assert.notEqual(rotatedKey, rawKey);

    const oldKeyRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Idempotency-Key": "old-key-rejected",
      },
      body: {
        externalTransactionId: "OLD-KEY-1",
        amount: "100.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: "S1",
        receiverToken: "R1",
        occurredAt: "2026-12-08T12:00:00Z",
        deviceType: "Mobile",
      },
    });
    assert.equal(oldKeyRes.status, 401);

    // Expired credential rejection
    const expCredRes = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: "Expired Service", scopes: ["SCREENING_WRITE"], expiresInDays: 1 },
    });
    const expCredId = expCredRes.data.data.credential.id;
    const expRawKey = expCredRes.data.data.rawKey;
    await prisma.apiCredential.update({
      where: { id: expCredId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expAttempt = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${expRawKey}`,
        "Idempotency-Key": "exp-key-1",
      },
      body: {
        externalTransactionId: "EXP-1",
        amount: "100.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: "S1",
        receiverToken: "R1",
        occurredAt: "2026-12-08T12:00:00Z",
        deviceType: "Mobile",
      },
    });
    assert.equal(expAttempt.status, 401);

    // Revocation immediately invalidates rotatedKey
    const revokeRes = await req(`/api/v1/integration/credentials/${rotatedId}/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(revokeRes.status, 200);

    const revokedAttempt = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rotatedKey}`,
        "Idempotency-Key": "rev-key-1",
      },
      body: {
        externalTransactionId: "REV-1",
        amount: "100.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: "S1",
        receiverToken: "R1",
        occurredAt: "2026-12-08T12:00:00Z",
        deviceType: "Mobile",
      },
    });
    assert.equal(revokedAttempt.status, 401);
  });

  it("17.4 Concurrency-safe idempotency, conflicting payloads, rotation retry, and abandoned lease recovery", async () => {
    const suffix = Date.now();
    const cred1Res = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: `Idempotency Service ${suffix}`,
        serviceIdentity: `idemp-svc-${suffix}`,
        scopes: ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"],
      },
    });
    const cred1Id = cred1Res.data.data.credential.id;
    const key1 = cred1Res.data.data.rawKey;

    const payload = {
      externalTransactionId: `CONC-TXN-${suffix}`,
      amount: "1450.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: `CONC-S-${suffix}`,
      receiverToken: `CONC-R-${suffix}`,
      occurredAt: "2026-12-08T10:30:00Z",
      deviceType: "Mobile",
    };

    // 1) Concurrent identical requests with same Idempotency-Key
    const sameKey = `conc-same-${suffix}`;
    const [r1, r2, r3] = await Promise.all([
      req("/api/v1/screening/evaluate", {
        method: "POST",
        headers: { Authorization: `Bearer ${key1}`, "Idempotency-Key": sameKey },
        body: payload,
      }),
      req("/api/v1/screening/evaluate", {
        method: "POST",
        headers: { Authorization: `Bearer ${key1}`, "Idempotency-Key": sameKey },
        body: payload,
      }),
      req("/api/v1/screening/evaluate", {
        method: "POST",
        headers: { Authorization: `Bearer ${key1}`, "Idempotency-Key": sameKey },
        body: payload,
      }),
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 200);
    assert.equal(r1.data.data.assessmentId, r2.data.data.assessmentId);
    assert.equal(r1.data.data.assessmentId, r3.data.data.assessmentId);

    const txCount = await prisma.transaction.count({
      where: { transactionId: payload.externalTransactionId },
    });
    assert.equal(txCount, 1, "Must persist exactly ONE transaction under concurrency");

    // 2) Same key with conflicting payload -> 409 Conflict
    const conflictRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${key1}`, "Idempotency-Key": sameKey },
      body: { ...payload, amount: "9999.00" },
    });
    assert.equal(conflictRes.status, 409);

    // 3) Same externalTransactionId with DIFFERENT Idempotency-Key and differing payload -> 409
    const diffKeyConflict = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${key1}`, "Idempotency-Key": `diff-key-${suffix}` },
      body: { ...payload, amount: "2222.00" },
    });
    assert.equal(diffKeyConflict.status, 409);

    // 4) Credential rotation followed by retry with original Idempotency-Key replays cleanly
    const rotRes = await req(`/api/v1/integration/credentials/${cred1Id}/rotate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {},
    });
    const key2 = rotRes.data.data.rawKey;
    const retryAfterRotation = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${key2}`, "Idempotency-Key": sameKey },
      body: payload,
    });
    assert.equal(retryAfterRotation.status, 200);
    assert.equal(retryAfterRotation.data.data.isReplay, true);
    assert.equal(retryAfterRotation.data.data.assessmentId, r1.data.data.assessmentId);

    // 5) Abandoned PROCESSING lease takeover + stale worker rollback protection
    const crashTxnId = `CRASH-TXN-${suffix}`;
    const crashIdemKey = `crash-idem-${suffix}`;
    let staleAttemptErr = null;

    const slowWorkerPromise = screenTransaction(
      {
        externalTransactionId: crashTxnId,
        amount: "1500.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `CRASH-S-${suffix}`,
        receiverToken: `CRASH-R-${suffix}`,
        occurredAt: "2026-12-08T10:30:00Z",
        deviceType: "Mobile",
      },
      {
        isSandbox: false,
        idempotencyKey: crashIdemKey,
        serviceCredential: { id: rotRes.data.data.credential.id, serviceIdentity: `idemp-svc-${suffix}` },
        leaseMs: 50, // Short lease so recovery triggers while slow ML runs
        waitMs: 500,
        evaluateFraudFn: async () => {
          await new Promise((r) => setTimeout(r, 200)); // Outlives 50ms lease
          return {
            riskScore: 15,
            prediction: "SAFE",
            decision: "APPROVE",
            modelVersion: "TEST_SLOW",
            evaluationSource: "RULES_FALLBACK",
            confidence: 0.9,
            indicators: [],
            reasonCodes: [],
            explanation: "Slow worker result",
            isFallback: true,
          };
        },
      }
    ).catch((err) => {
      staleAttemptErr = err;
      return null;
    });

    // Wait 90ms so the 50ms lease expires, then run fast recovery worker
    await new Promise((r) => setTimeout(r, 90));
    const fastRecovery = await screenTransaction(
      {
        externalTransactionId: crashTxnId,
        amount: "1500.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `CRASH-S-${suffix}`,
        receiverToken: `CRASH-R-${suffix}`,
        occurredAt: "2026-12-08T10:30:00Z",
        deviceType: "Mobile",
      },
      {
        isSandbox: false,
        idempotencyKey: crashIdemKey,
        serviceCredential: { id: rotRes.data.data.credential.id, serviceIdentity: `idemp-svc-${suffix}` },
        leaseMs: 5000,
        waitMs: 1000,
        evaluateFraudFn: async () => ({
          riskScore: 18,
          prediction: "SAFE",
          decision: "APPROVE",
          modelVersion: "TEST_RECOVERY",
          evaluationSource: "RULES_FALLBACK",
          confidence: 0.9,
          indicators: [],
          reasonCodes: [],
          explanation: "Recovered worker result",
          isFallback: true,
        }),
      }
    );

    await slowWorkerPromise;
    assert.ok(staleAttemptErr, "Stale original worker must be rejected after lease takeover");
    assert.equal(staleAttemptErr.statusCode, 409);
    assert.equal(fastRecovery.modelVersion, "TEST_RECOVERY");

    const crashTxCount = await prisma.transaction.count({
      where: { transactionId: crashTxnId },
    });
    assert.equal(crashTxCount, 1, "Only recovered worker must commit");
  });

  it("17.5 & 17.6 Payment outcomes (with concurrent conflict race) & Fraud feedback (conflict preservation)", async () => {
    const suffix = Date.now();
    const credRes = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: `Reconciliation Service ${suffix}`,
        scopes: ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"],
      },
    });
    const apiKey = credRes.data.data.rawKey;

    // Create a high-risk DECLINE transaction
    const screenRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Idempotency-Key": `out-scr-${suffix}` },
      body: {
        externalTransactionId: `OUT-TXN-${suffix}`,
        amount: "650000.00",
        currency: "INR",
        transactionType: "RTGS",
        senderToken: `OUT-S-${suffix}`,
        receiverToken: `OUT-R-${suffix}`,
        occurredAt: "2026-12-08T14:00:00Z",
        deviceType: "Desktop",
        context: { isForeignIp: true, locationMismatch: true },
      },
    });
    assert.equal(screenRes.status, 200);
    assert.equal(screenRes.data.data.decision, "DECLINE");
    const assessmentId = screenRes.data.data.assessmentId;

    // Deactivate screening integration: reconciliation & feedback must STILL succeed
    await req("/api/v1/integration/config/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { isEnabled: false },
    });

    const pausedScreen = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Idempotency-Key": `paused-${suffix}` },
      body: {
        externalTransactionId: `PAUSED-TXN-${suffix}`,
        amount: "1000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: "A",
        receiverToken: "B",
        occurredAt: "2026-12-08T14:01:00Z",
        deviceType: "Mobile",
      },
    });
    assert.equal(pausedScreen.status, 403);

    // Assessment mismatch rejected
    const mismatchRes = await req("/api/v1/transactions/outcome", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        eventId: `EVT-MIS-${suffix}`,
        externalTransactionId: `OUT-TXN-${suffix}`,
        assessmentId: "non-matching-assessment-id",
        paymentOutcome: "SETTLED",
        occurredAt: "2026-12-08T14:02:00Z",
      },
    });
    assert.equal(mismatchRes.status, 409);

    // Concurrent conflicting terminal outcomes: SETTLED vs DECLINED
    const [o1, o2] = await Promise.all([
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: {
          eventId: `EVT-CONC-1-${suffix}`,
          externalTransactionId: `OUT-TXN-${suffix}`,
          assessmentId,
          paymentOutcome: "SETTLED",
          occurredAt: "2026-12-08T14:05:00Z",
        },
      }),
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: {
          eventId: `EVT-CONC-2-${suffix}`,
          externalTransactionId: `OUT-TXN-${suffix}`,
          assessmentId,
          paymentOutcome: "DECLINED",
          occurredAt: "2026-12-08T14:05:01Z",
        },
      }),
    ]);

    const statuses = [o1.status, o2.status].sort();
    assert.deepEqual(statuses, [200, 409], "Exactly one concurrent terminal outcome must succeed");
    const winner = o1.status === 200 ? o1 : o2;
    if (winner.data.data.paymentOutcome === "SETTLED") {
      assert.equal(winner.data.data.discrepancyFlag, true);
    }

    // Duplicate eventId replays idempotently
    const winnerEventId =
      o1.status === 200 ? `EVT-CONC-1-${suffix}` : `EVT-CONC-2-${suffix}`;
    const winnerOutcome = winner.data.data.paymentOutcome;
    const replayOutcome = await req("/api/v1/transactions/outcome", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        eventId: winnerEventId,
        externalTransactionId: `OUT-TXN-${suffix}`,
        assessmentId,
        paymentOutcome: winnerOutcome,
        occurredAt:
          o1.status === 200 ? "2026-12-08T14:05:00Z" : "2026-12-08T14:05:01Z",
      },
    });
    assert.equal(replayOutcome.status, 200);
    assert.equal(replayOutcome.data.data.isReplay, true);

    // Screening decision preserved untouched
    const txAfterOutcome = await prisma.transaction.findUnique({
      where: { transactionId: `OUT-TXN-${suffix}` },
    });
    assert.equal(txAfterOutcome.screeningDecision, "DECLINE");

    // Fraud feedback submission + replay + conflict preservation
    const fb1 = await req("/api/v1/transactions/feedback", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        eventId: `FB-1-${suffix}`,
        externalTransactionId: `OUT-TXN-${suffix}`,
        label: "CONFIRMED_FRAUD",
        reason: "Customer confirmed unauthorized transfer",
        occurredAt: "2026-12-08T15:00:00Z",
      },
    });
    assert.equal(fb1.status, 201);
    assert.equal(fb1.data.data.hasConflict, false);

    // Conflicting feedback preserves both records with hasConflict=true
    const fb2 = await req("/api/v1/transactions/feedback", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: {
        eventId: `FB-2-${suffix}`,
        externalTransactionId: `OUT-TXN-${suffix}`,
        label: "CONFIRMED_LEGITIMATE",
        reason: "Follow-up branch review disputed fraud claim",
        occurredAt: "2026-12-08T16:00:00Z",
      },
    });
    assert.equal(fb2.status, 201);
    assert.equal(fb2.data.data.hasConflict, true);
    assert.equal(fb2.data.data.adjudicationRequired, true);

    const allFb = await prisma.fraudFeedback.findMany({
      where: { transactionId: txAfterOutcome.id },
    });
    assert.equal(allFb.length, 2);
    assert.equal(allFb.every((f) => f.hasConflict === true), true);

    // Re-enable integration for subsequent tests
    await req("/api/v1/integration/config/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { isEnabled: true },
    });
  });

  it("17.7 & 17.8 Historical ingestion isolation, sandbox isolation, and secret-free logs", async () => {
    const suffix = Date.now();

    // Historical POST /api/v1/transactions strips/rejects screeningDecision & paymentOutcome
    const badHist = await req("/api/v1/transactions", {
      method: "POST",
      headers: { Authorization: `Bearer ${managerToken}` },
      body: {
        transactionId: `HIST-${suffix}`,
        referenceNumber: `REF-H-${suffix}`,
        senderAccountNumber: "HIST-S-1",
        receiverAccountNumber: "HIST-R-1",
        amount: 500,
        transactionType: "NEFT",
        paymentOutcome: "SETTLED",
      },
    });
    assert.equal(badHist.status, 400);

    const goodHist = await req("/api/v1/transactions", {
      method: "POST",
      headers: { Authorization: `Bearer ${managerToken}` },
      body: {
        transactionId: `HIST-${suffix}`,
        referenceNumber: `REF-H-${suffix}`,
        senderAccountNumber: "HIST-S-1",
        receiverAccountNumber: "HIST-R-1",
        amount: 500,
        transactionType: "NEFT",
      },
    });
    assert.equal(goodHist.status, 201);
    assert.equal(goodHist.data.data.ingestionSource, "HISTORICAL_IMPORT");
    assert.equal(goodHist.data.data.status, "PENDING");
    assert.equal(goodHist.data.data.screeningDecision, null);
    assert.equal(goodHist.data.data.city, null);

    // Sandbox playground screening isolates isSandbox=true from dashboard metrics
    const beforeSummary = (
      await req("/api/v1/dashboard/summary", {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).data.data;

    const sbxRes = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Idempotency-Key": `sbx-${suffix}` },
      body: {
        externalTransactionId: `SBX-TEST-${suffix}`,
        amount: "700000.00",
        currency: "INR",
        transactionType: "RTGS",
        senderToken: "SBX-S-1",
        receiverToken: "SBX-R-1",
        deviceType: "Desktop",
        context: { isForeignIp: true },
      },
    });
    assert.equal(sbxRes.status, 200);
    assert.equal(sbxRes.data.data.isSandbox, true);

    const afterSummary = (
      await req("/api/v1/dashboard/summary", {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).data.data;

    assert.equal(
      afterSummary.screenedTransactions,
      beforeSummary.screenedTransactions,
      "Sandbox playground records must NOT inflate operational screenedTransactions"
    );
    assert.ok(afterSummary.sandboxTransactions > beforeSummary.sandboxTransactions);

    // Logs must be ADMIN-only and contain zero raw API keys
    const logsForAnalyst = await req("/api/v1/integration/logs", {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(logsForAnalyst.status, 403);

    // RateLimit headers must be present on external integration endpoints
    const rlProbe = await req("/api/v1/screening/evaluate", {
      method: "POST",
      body: {},
    });
    assert.equal(rlProbe.status, 401);
    assert.ok(rlProbe.headers.get("ratelimit-limit"));

    await flushIntegrationRequestLogs();
    const logsForAdmin = await req("/api/v1/integration/logs", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(logsForAdmin.status, 200);
    const logsJson = JSON.stringify(logsForAdmin.data.data);
    assert.equal(/fg_test_[0-9a-f]{8}_[0-9a-f]{64}/.test(logsJson), false);
  });

  it("17.9 Different-key concurrency on same transactionId, legacy conflict, stale outcome, CSV isolation, zero webhook calls & 429 rate limit", async () => {
    const suffix = Date.now();

    // Start local trap HTTP server to prove BankConfig.notificationEndpoint never receives outbound calls
    let webhookHits = 0;
    const trapServer = http.createServer((_req, res) => {
      webhookHits += 1;
      res.writeHead(200);
      res.end("ok");
    });
    await new Promise((resolve) => trapServer.listen(0, "127.0.0.1", resolve));
    const trapPort = trapServer.address().port;

    try {
      const cfgRes = await req("/api/v1/integration/config", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          bankName: "Horizon National Bank",
          bankCode: "HNB_IN",
          technicalContactName: "Priya Nair",
          technicalContactEmail: "risk@hnb.example",
          notificationEndpoint: `http://127.0.0.1:${trapPort}/hook`,
          isEnabled: true,
        },
      });
      assert.equal(cfgRes.status, 200);
      assert.equal(cfgRes.data.data.config.notificationDeliveryEnabled, false);

      const credRes = await req("/api/v1/integration/credentials", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Edge Test Service ${suffix}`,
          scopes: ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"],
        },
      });
      const apiKey = credRes.data.data.rawKey;

      // 1) Concurrent identical requests with DIFFERENT Idempotency-Keys for same externalTransactionId
      const sharedPayload = {
        externalTransactionId: `DIFF-KEY-CONC-${suffix}`,
        amount: "2100.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `DK-S-${suffix}`,
        receiverToken: `DK-R-${suffix}`,
        occurredAt: "2026-12-08T12:00:00Z",
        deviceType: "Mobile",
      };

      const [d1, d2] = await Promise.all([
        req("/api/v1/screening/evaluate", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Idempotency-Key": `dk-1-${suffix}` },
          body: sharedPayload,
        }),
        req("/api/v1/screening/evaluate", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Idempotency-Key": `dk-2-${suffix}` },
          body: sharedPayload,
        }),
      ]);
      assert.equal(d1.status, 200);
      assert.equal(d2.status, 200);
      assert.equal(d1.data.data.assessmentId, d2.data.data.assessmentId);
      assert.equal(
        await prisma.transaction.count({ where: { transactionId: sharedPayload.externalTransactionId } }),
        1
      );

      // 2) Legacy Phase 1 transaction without requestHash must return 409 LEGACY_TRANSACTION_CONFLICT
      const legacyTx = await prisma.transaction.findFirst({
        where: { requestHash: null, isSandbox: false, riskAssessment: { isNot: null } },
      });
      if (legacyTx) {
        const legRes = await req("/api/v1/screening/evaluate", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Idempotency-Key": `leg-${suffix}` },
          body: {
            externalTransactionId: legacyTx.transactionId,
            amount: "100.00",
            currency: "INR",
            transactionType: "UPI",
            senderToken: legacyTx.senderAccountNumber,
            receiverToken: legacyTx.receiverAccountNumber,
            occurredAt: "2026-12-08T12:00:00Z",
            deviceType: "Mobile",
          },
        });
        assert.equal(legRes.status, 409);
        assert.equal(legRes.data.errorCode, "LEGACY_TRANSACTION_CONFLICT");
      }

      // 3) Out-of-order occurredAt on Payment Outcome must be rejected with 409 STALE_OUTCOME_EVENT
      const firstOutcome = await req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: {
          eventId: `EVT-FIRST-${suffix}`,
          externalTransactionId: sharedPayload.externalTransactionId,
          paymentOutcome: "PENDING",
          occurredAt: "2026-12-08T12:05:00Z",
        },
      });
      assert.equal(firstOutcome.status, 200);

      const staleOutcome = await req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: {
          eventId: `EVT-STALE-${suffix}`,
          externalTransactionId: sharedPayload.externalTransactionId,
          paymentOutcome: "SETTLED",
          occurredAt: "2026-12-08T12:04:00Z",
        },
      });
      assert.equal(staleOutcome.status, 409);
      assert.equal(staleOutcome.data.errorCode, "STALE_OUTCOME_EVENT");

      // 4) Historical CSV upload must not increase screenedTransactions
      const beforeSummary = (
        await req("/api/v1/dashboard/summary", {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).data.data;

      const csvBody =
        "transactionId,referenceNumber,senderAccountNumber,receiverAccountNumber,amount,transactionType\n" +
        `CSV-H-${suffix},CSV-REF-${suffix},CSV-S-1,CSV-R-1,900.00,NEFT\n`;
      const form = new FormData();
      form.append("file", new Blob([csvBody], { type: "text/csv" }), "historical.csv");
      const csvRes = await fetch(`${baseUrl}/api/v1/transactions/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${managerToken}` },
        body: form,
      });
      assert.equal(csvRes.status, 200);
      const csvJson = await csvRes.json();
      assert.equal(csvJson.data.insertedRows, 1);
      assert.equal(csvJson.data.ingestionSource, "HISTORICAL_IMPORT");

      const afterSummary = (
        await req("/api/v1/dashboard/summary", {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).data.data;
      assert.equal(afterSummary.screenedTransactions, beforeSummary.screenedTransactions);
      assert.equal(
        afterSummary.unscreenedHistoricalTransactions,
        beforeSummary.unscreenedHistoricalTransactions + 1
      );

      // Verify zero outbound webhook requests occurred
      assert.equal(webhookHits, 0, "FinGuard must make zero outbound HTTP calls to notificationEndpoint in Phase 2");

      // 5) Pre-auth rate limiter returns 429 Too Many Requests when threshold exceeded
      let hit429 = false;
      for (let i = 0; i < 65; i += 1) {
        const probe = await req("/api/v1/screening/evaluate", {
          method: "POST",
          body: {},
        });
        if (probe.status === 429) {
          hit429 = true;
          assert.equal(probe.data.errorCode, "PRE_AUTH_RATE_LIMIT_EXCEEDED");
          break;
        }
      }
      assert.equal(hit429, true, "Expected 429 Too Many Requests from pre-auth rate limiter");
    } finally {
      trapServer.close();
    }
  });
});
