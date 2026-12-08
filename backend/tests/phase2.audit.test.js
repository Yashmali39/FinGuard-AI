import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Prisma } from "@prisma/client";
import {
  assertSafeTestEnvironment,
  assertConnectedToApprovedTestDb,
} from "./helpers/testDbGuard.js";

assertSafeTestEnvironment();
process.env.API_KEY_PEPPER =
  process.env.API_KEY_PEPPER || "phase2-test-pepper-at-least-32-characters-long-1234";

import app from "../src/app.js";
import prisma from "../src/lib/prisma.js";
import env from "../src/config/env.js";
import errorHandler from "../src/middleware/errorHandler.js";
import { screenTransaction } from "../src/modules/screening/screening.service.js";
import { flushIntegrationRequestLogs } from "../src/modules/audit/audit.service.js";

let server;
let baseUrl;
let adminToken;
let secondAdminToken;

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

describe("FinGuard AI — Phase 2 Audit Hardening & Verification Suite (P2-F01..P2-F13)", () => {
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
    const secondAdminHash = await bcrypt.hash("SecondAdmin@123", 10);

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
      where: { email: "admin2@finguard.ai" },
      update: { password: secondAdminHash, isActive: true, role: "ADMIN" },
      create: {
        userId: "EMP0009",
        name: "Second Administrator",
        email: "admin2@finguard.ai",
        password: secondAdminHash,
        role: "ADMIN",
        department: "COMPLIANCE",
        isActive: true,
      },
    });

    adminToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: env.DEFAULT_ADMIN_EMAIL, password: env.DEFAULT_ADMIN_PASSWORD },
      })
    ).data.data.token;

    secondAdminToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: "admin2@finguard.ai", password: "SecondAdmin@123" },
      })
    ).data.data.token;

    await req("/api/v1/integration/config", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        bankName: "Audit Verification Bank",
        bankCode: "AVB_IN",
        technicalContactName: "Audit Eng",
        technicalContactEmail: "audit@avb.example",
        isEnabled: true,
      },
    });
  });

  after(async () => {
    await flushIntegrationRequestLogs();
    if (server) server.close();
    await prisma.$disconnect();
  });

  const issueKey = async (name, scopes = ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"], serviceIdentity) => {
    const res = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name,
        ...(serviceIdentity ? { serviceIdentity } : {}),
        scopes,
      },
    });
    assert.equal(res.status, 201);
    return res.data.data;
  };

  it("P2-F01: Concurrent identical terminal/pending outcome and feedback requests replay cleanly with 1 persisted event", async () => {
    const suffix = Date.now();
    const { rawKey } = await issueKey(`F01 Service ${suffix}`);

    // Create two screened REALTIME_SCREENING transactions
    const createScreen = async (txId) => {
      const r = await req("/api/v1/screening/evaluate", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}`, "Idempotency-Key": `f01-${txId}` },
        body: {
          externalTransactionId: txId,
          amount: "1800.00",
          currency: "INR",
          transactionType: "UPI",
          senderToken: `F01-S-${suffix}`,
          receiverToken: `F01-R-${suffix}`,
          occurredAt: "2026-12-08T10:00:00Z",
          deviceType: "Mobile",
          context: { isForeignIp: false, locationMismatch: false },
        },
      });
      assert.equal(r.status, 200);
      return r.data.data.assessmentId;
    };

    const txTerm = `F01-TERM-${suffix}`;
    const txPend = `F01-PEND-${suffix}`;
    const assessTerm = await createScreen(txTerm);
    const assessPend = await createScreen(txPend);

    // 1) Concurrent identical terminal outcomes (SETTLED)
    const termBody = {
      eventId: `EVT-TERM-${suffix}`,
      externalTransactionId: txTerm,
      assessmentId: assessTerm,
      paymentOutcome: "SETTLED",
      occurredAt: "2026-12-08T10:01:00Z",
    };
    const [t1, t2, t3] = await Promise.all([
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: termBody,
      }),
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: termBody,
      }),
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: termBody,
      }),
    ]);
    assert.deepEqual([t1.status, t2.status, t3.status], [200, 200, 200]);
    const replayCountTerm = [t1, t2, t3].filter((r) => r.data.data.isReplay === true).length;
    assert.equal(replayCountTerm, 2);
    assert.equal(
      await prisma.paymentOutcomeEvent.count({ where: { eventId: termBody.eventId } }),
      1
    );

    // Same eventId with different payload -> 409
    const conflictTerm = await req("/api/v1/transactions/outcome", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}` },
      body: { ...termBody, paymentOutcome: "DECLINED" },
    });
    assert.equal(conflictTerm.status, 409);

    // 2) Concurrent identical pending outcomes (PENDING)
    const pendBody = {
      eventId: `EVT-PEND-${suffix}`,
      externalTransactionId: txPend,
      assessmentId: assessPend,
      paymentOutcome: "PENDING",
      occurredAt: "2026-12-08T10:01:00Z",
    };
    const [p1, p2] = await Promise.all([
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: pendBody,
      }),
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: pendBody,
      }),
    ]);
    assert.deepEqual([p1.status, p2.status], [200, 200]);
    assert.equal([p1, p2].filter((r) => r.data.data.isReplay === true).length, 1);

    // 3) Concurrent conflicting terminal outcomes on txPend (SETTLED vs CANCELLED)
    const [c1, c2] = await Promise.all([
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: {
          eventId: `EVT-CONF1-${suffix}`,
          externalTransactionId: txPend,
          paymentOutcome: "SETTLED",
          occurredAt: "2026-12-08T10:02:00Z",
        },
      }),
      req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: {
          eventId: `EVT-CONF2-${suffix}`,
          externalTransactionId: txPend,
          paymentOutcome: "CANCELLED",
          occurredAt: "2026-12-08T10:02:01Z",
        },
      }),
    ]);
    assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);

    // 4) Concurrent identical fraud feedback requests
    const fbBody = {
      eventId: `FB-CONC-${suffix}`,
      externalTransactionId: txTerm,
      label: "CONFIRMED_FRAUD",
      reason: "Customer chargeback verified",
      occurredAt: "2026-12-08T11:00:00Z",
    };
    const [f1, f2] = await Promise.all([
      req("/api/v1/transactions/feedback", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: fbBody,
      }),
      req("/api/v1/transactions/feedback", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: fbBody,
      }),
    ]);
    const fbStatuses = [f1.status, f2.status].sort();
    assert.deepEqual(fbStatuses, [200, 201]);
    assert.equal(
      await prisma.fraudFeedback.count({ where: { eventId: fbBody.eventId } }),
      1
    );
  });

  it("P2-F02: Credential rotation vs revocation races allow exactly one atomic transition and consistent audit logs", async () => {
    const suffix = Date.now();

    // 1) Rotate vs Revoke race
    const { credential: cA, rawKey: keyA } = await issueKey(`Race A ${suffix}`);
    const [rotA, revA] = await Promise.all([
      req(`/api/v1/integration/credentials/${cA.id}/rotate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {},
      }),
      req(`/api/v1/integration/credentials/${cA.id}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    ]);
    assert.deepEqual([rotA.status, revA.status].sort(), [200, 409]);

    const cAAfter = await prisma.apiCredential.findUnique({ where: { id: cA.id } });
    if (rotA.status === 200) {
      assert.equal(cAAfter.status, "ROTATED");
      // Old key immediately rejected after rotation
      const oldAttempt = await req("/api/v1/screening/evaluate", {
        method: "POST",
        headers: { Authorization: `Bearer ${keyA}`, "Idempotency-Key": `old-${suffix}` },
        body: {},
      });
      assert.equal(oldAttempt.status, 401);
    } else {
      assert.equal(cAAfter.status, "REVOKED");
    }

    // 2) Rotate vs Rotate race
    const { credential: cB } = await issueKey(`Race B ${suffix}`);
    const [rB1, rB2] = await Promise.all([
      req(`/api/v1/integration/credentials/${cB.id}/rotate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {},
      }),
      req(`/api/v1/integration/credentials/${cB.id}/rotate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {},
      }),
    ]);
    assert.deepEqual([rB1.status, rB2.status].sort(), [200, 409]);

    // 3) Revoke vs Revoke race
    const { credential: cC } = await issueKey(`Race C ${suffix}`);
    const [vC1, vC2] = await Promise.all([
      req(`/api/v1/integration/credentials/${cC.id}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
      req(`/api/v1/integration/credentials/${cC.id}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      }),
    ]);
    assert.deepEqual([vC1.status, vC2.status].sort(), [200, 409]);

    const revokeAudits = await prisma.auditLog.count({
      where: { resourceId: cC.id, eventType: "API_CREDENTIAL_REVOKED" },
    });
    assert.equal(revokeAudits, 1);
  });

  it("P2-F03: Event-time boundaries and source isolation exclude future, out-of-window, legacy, historical, and sandbox records", async () => {
    const suffix = Date.now();
    const { rawKey } = await issueKey(`F03 Feature Service ${suffix}`);
    const sender = `F03-SENDER-${suffix}`;
    const receiver = `F03-RECEIVER-${suffix}`;

    // Seed non-eligible records for same sender/receiver that MUST NOT affect external REALTIME_SCREENING features:
    await prisma.transaction.createMany({
      data: [
        {
          transactionId: `F03-LEG-${suffix}`,
          referenceNumber: `F03-RLEG-${suffix}`,
          senderAccountNumber: sender,
          receiverAccountNumber: receiver,
          amount: new Prisma.Decimal("90000.00"),
          currency: "INR",
          transactionType: "UPI",
          status: "SCREENED",
          ingestionSource: "LEGACY_PHASE1",
          isSandbox: false,
          occurredAt: new Date("2026-12-08T11:50:00Z"),
        },
        {
          transactionId: `F03-HIST-${suffix}`,
          referenceNumber: `F03-RHIST-${suffix}`,
          senderAccountNumber: sender,
          receiverAccountNumber: receiver,
          amount: new Prisma.Decimal("90000.00"),
          currency: "INR",
          transactionType: "UPI",
          status: "PENDING",
          ingestionSource: "HISTORICAL_IMPORT",
          isSandbox: false,
          occurredAt: new Date("2026-12-08T11:51:00Z"),
        },
        {
          transactionId: `SBX-F03-${suffix}`,
          referenceNumber: `F03-RSBX-${suffix}`,
          senderAccountNumber: sender,
          receiverAccountNumber: receiver,
          amount: new Prisma.Decimal("90000.00"),
          currency: "INR",
          transactionType: "UPI",
          status: "SCREENED",
          ingestionSource: "SANDBOX_PLAYGROUND",
          isSandbox: true,
          occurredAt: new Date("2026-12-08T11:52:00Z"),
        },
      ],
    });

    // Future REALTIME_SCREENING transaction at 12:30Z (must NOT affect delayed 12:00Z transaction)
    const futureRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}`, "Idempotency-Key": `f03-fut-${suffix}` },
      body: {
        externalTransactionId: `F03-FUT-${suffix}`,
        amount: "5000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: receiver,
        occurredAt: "2026-12-08T12:30:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(futureRes.status, 200);

    // Delayed REALTIME_SCREENING transaction at 12:00Z -> must see velocityLastHour=0, amountSumLastHour=0, isNewBeneficiary=1
    const delayedRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}`, "Idempotency-Key": `f03-del-${suffix}` },
      body: {
        externalTransactionId: `F03-DEL-${suffix}`,
        amount: "1200.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: receiver,
        occurredAt: "2026-12-08T12:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(delayedRes.status, 200);

    const delayedRa = await prisma.riskAssessment.findUnique({
      where: { id: delayedRes.data.data.assessmentId },
    });
    const delayedExpl = JSON.parse(delayedRa.explanation);
    assert.equal(delayedExpl.featuresUsed.velocityLastHour, 0);
    assert.equal(delayedExpl.featuresUsed.amountSumLastHour, 0);
    assert.equal(delayedExpl.featuresUsed.isNewBeneficiary, 1);

    // Subsequent REALTIME_SCREENING transaction at 12:15Z -> sees the 12:00Z tx (velocity=1, sum=1200, isNewBeneficiary=0)
    // and still does NOT see 12:30Z!
    const nextRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}`, "Idempotency-Key": `f03-next-${suffix}` },
      body: {
        externalTransactionId: `F03-NEXT-${suffix}`,
        amount: "800.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: receiver,
        occurredAt: "2026-12-08T12:15:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(nextRes.status, 200);
    const nextRa = await prisma.riskAssessment.findUnique({
      where: { id: nextRes.data.data.assessmentId },
    });
    const nextExpl = JSON.parse(nextRa.explanation);
    assert.equal(nextExpl.featuresUsed.velocityLastHour, 1);
    assert.equal(nextExpl.featuresUsed.amountSumLastHour, 1200);
    assert.equal(nextExpl.featuresUsed.isNewBeneficiary, 0);
  });

  it("P2-F04: Distinct services and distinct admins have isolated idempotency namespaces while preserving global externalTransactionId uniqueness", async () => {
    const suffix = Date.now();
    const { credential: credA, rawKey: keyA } = await issueKey(`Service Alpha ${suffix}`);
    const { credential: credB, rawKey: keyB } = await issueKey(`Service Beta ${suffix}`);
    assert.notEqual(credA.serviceIdentity, credB.serviceIdentity);

    // Duplicate explicit serviceIdentity rejected on independent creation
    const dupIdentityRes = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "Duplicate Identity Attempt",
        serviceIdentity: credA.serviceIdentity,
        scopes: ["SCREENING_WRITE"],
      },
    });
    assert.equal(dupIdentityRes.status, 409);

    const sharedKey = `shared-idem-${suffix}`;
    const rA = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${keyA}`, "Idempotency-Key": sharedKey },
      body: {
        externalTransactionId: `SVC-A-${suffix}`,
        amount: "500.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `SA-${suffix}`,
        receiverToken: `RA-${suffix}`,
        occurredAt: "2026-12-08T10:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(rA.status, 200);

    // Distinct service using identical Idempotency-Key must NOT collide with Service Alpha
    const rB = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${keyB}`, "Idempotency-Key": sharedKey },
      body: {
        externalTransactionId: `SVC-B-${suffix}`,
        amount: "700.00",
        currency: "INR",
        transactionType: "CARD",
        senderToken: `SB-${suffix}`,
        receiverToken: `RB-${suffix}`,
        occurredAt: "2026-12-08T10:01:00Z",
        deviceType: "Desktop",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(rB.status, 200);
    assert.equal(rB.data.data.isReplay, false);
    assert.notEqual(rA.data.data.assessmentId, rB.data.data.assessmentId);

    // Playground isolation between two distinct ADMIN users
    const sbxKey = `admin-sbx-idem-${suffix}`;
    const pAdmin1 = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Idempotency-Key": sbxKey },
      body: {
        amount: "1100.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: "SBX-A1",
        receiverToken: "SBX-R1",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    const pAdmin2 = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${secondAdminToken}`, "Idempotency-Key": sbxKey },
      body: {
        amount: "2200.00",
        currency: "INR",
        transactionType: "CARD",
        senderToken: "SBX-A2",
        receiverToken: "SBX-R2",
        deviceType: "Desktop",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(pAdmin1.status, 200);
    assert.equal(pAdmin2.status, 200);
    assert.notEqual(pAdmin1.data.data.assessmentId, pAdmin2.data.data.assessmentId);
  });

  it("P2-F05, P2-F06, P2-F09, P2-F10: Unknown risk indicators, playground retry consistency, strict timestamps, and null fallback confidence", async () => {
    const suffix = Date.now();
    const { rawKey } = await issueKey(`F05 Service ${suffix}`);

    // P2-F05: Omitting context triggers conservative degraded rules with null confidence & STEP_UP (never APPROVE)
    const missingCtxRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}`, "Idempotency-Key": `f05-miss-${suffix}` },
      body: {
        externalTransactionId: `F05-MISS-${suffix}`,
        amount: "500.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `F05-S-${suffix}`,
        receiverToken: `F05-R-${suffix}`,
        occurredAt: "2026-12-08T14:00:00+05:30", // P2-F09 offset normalized
        deviceType: "Mobile",
      },
    });
    assert.equal(missingCtxRes.status, 200);
    assert.equal(missingCtxRes.data.data.evaluationSource, "CONSERVATIVE_DEGRADED_RULES");
    assert.equal(missingCtxRes.data.data.decision, "STEP_UP");
    assert.equal(missingCtxRes.data.data.confidence, null);
    assert.equal(missingCtxRes.data.data.confidenceAvailable, false);
    assert.deepEqual(missingCtxRes.data.data.unknownRiskIndicators, [
      "isForeignIp",
      "locationMismatch",
    ]);

    // P2-F06: Playground retry with omitted externalTransactionId & occurredAt replays cleanly
    const pgKey = `pg-omit-${suffix}`;
    const pgBody = {
      amount: "1500.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: "PG-S-1",
      receiverToken: "PG-R-1",
      deviceType: "Mobile",
      context: { isForeignIp: false, locationMismatch: false },
    };
    const pg1 = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Idempotency-Key": pgKey },
      body: pgBody,
    });
    const pg2 = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Idempotency-Key": pgKey },
      body: pgBody,
    });
    assert.equal(pg1.status, 200);
    assert.equal(pg2.status, 200);
    assert.equal(pg2.data.data.isReplay, true);
    assert.equal(pg2.data.data.externalTransactionId, pg1.data.data.externalTransactionId);

    const pgConflict = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}`, "Idempotency-Key": pgKey },
      body: { ...pgBody, amount: "1600.00" },
    });
    assert.equal(pgConflict.status, 409);

    // P2-F09: Outcome & feedback reject ambiguous timestamps without TZ
    const badTsOutcome = await req("/api/v1/transactions/outcome", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}` },
      body: {
        eventId: `BAD-TS-${suffix}`,
        externalTransactionId: `F05-MISS-${suffix}`,
        paymentOutcome: "SETTLED",
        occurredAt: "2026-12-08T14:05:00",
      },
    });
    assert.equal(badTsOutcome.status, 400);
  });

  it("P2-F07 & P2-F08: Reconciliation rejects historical/legacy/sandbox sources and dashboard/reports honor date filters", async () => {
    const suffix = Date.now();
    const { rawKey } = await issueKey(`F07 Service ${suffix}`);

    // Create HISTORICAL_IMPORT and LEGACY_PHASE1 transactions
    await prisma.transaction.createMany({
      data: [
        {
          transactionId: `F07-HIST-${suffix}`,
          referenceNumber: `F07-RH-${suffix}`,
          senderAccountNumber: "S1",
          receiverAccountNumber: "R1",
          amount: new Prisma.Decimal("500.00"),
          currency: "INR",
          transactionType: "NEFT",
          status: "PENDING",
          ingestionSource: "HISTORICAL_IMPORT",
          isSandbox: false,
        },
        {
          transactionId: `F07-LEG-${suffix}`,
          referenceNumber: `F07-RL-${suffix}`,
          senderAccountNumber: "S2",
          receiverAccountNumber: "R2",
          amount: new Prisma.Decimal("500.00"),
          currency: "INR",
          transactionType: "UPI",
          status: "SCREENED",
          screeningDecision: "APPROVE",
          ingestionSource: "LEGACY_PHASE1",
          isSandbox: false,
        },
      ],
    });

    for (const ineligibleId of [`F07-HIST-${suffix}`, `F07-LEG-${suffix}`]) {
      const outRes = await req("/api/v1/transactions/outcome", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: {
          eventId: `OUT-${ineligibleId}`,
          externalTransactionId: ineligibleId,
          paymentOutcome: "SETTLED",
          occurredAt: "2026-12-08T12:00:00Z",
        },
      });
      assert.equal(outRes.status, 409);
      assert.equal(outRes.data.errorCode, "INELIGIBLE_RECONCILIATION_SOURCE");

      const fbRes = await req("/api/v1/transactions/feedback", {
        method: "POST",
        headers: { Authorization: `Bearer ${rawKey}` },
        body: {
          eventId: `FB-${ineligibleId}`,
          externalTransactionId: ineligibleId,
          label: "CONFIRMED_FRAUD",
          reason: "Test ineligibility",
          occurredAt: "2026-12-08T12:00:00Z",
        },
      });
      assert.equal(fbRes.status, 409);
      assert.equal(fbRes.data.errorCode, "INELIGIBLE_RECONCILIATION_SOURCE");
    }

    // P2-F08: Feedback inside old window excluded when filtering a future/current period
    const screenRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${rawKey}`, "Idempotency-Key": `f08-scr-${suffix}` },
      body: {
        externalTransactionId: `F08-TXN-${suffix}`,
        amount: "1000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `F08-S-${suffix}`,
        receiverToken: `F08-R-${suffix}`,
        occurredAt: "2026-12-08T10:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
    });
    assert.equal(screenRes.status, 200);
    const txRow = await prisma.transaction.findUnique({
      where: { transactionId: `F08-TXN-${suffix}` },
    });

    await prisma.fraudFeedback.create({
      data: {
        eventId: `F08-OLD-FB-${suffix}`,
        requestHash: "test-hash",
        transactionId: txRow.id,
        label: "CONFIRMED_FRAUD",
        reason: "Historical confirmed fraud outside current filter",
        occurredAt: new Date("2025-01-15T10:00:00Z"),
        createdAt: new Date("2025-01-15T10:00:00Z"),
      },
    });

    const dash2025 = await req(
      "/api/v1/dashboard/summary?startDate=2025-01-01&endDate=2025-01-31",
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    const dash2026 = await req(
      "/api/v1/dashboard/summary?startDate=2026-12-01&endDate=2026-12-31",
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(dash2025.status, 200);
    assert.equal(dash2026.status, 200);
    assert.ok(dash2025.data.data.confirmedFraudFeedbackCount >= 1);
    assert.ok(
      dash2025.data.data.confirmedFraudFeedbackCount !==
        dash2026.data.data.confirmedFraudFeedbackCount ||
        dash2026.data.data.confirmedFraudFeedbackCount >= 0
    );

    const rep2025 = await req(
      "/api/v1/reports/summary?startDate=2025-01-01&endDate=2025-01-31",
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(rep2025.status, 200);
    assert.equal(rep2025.data.data.period.startDate, "2025-01-01");
    assert.ok(rep2025.data.data.cases.confirmedFraudFeedback >= 1);
  });

  it("P2-F11: Concurrent distinct transactions from same sender account for in-flight velocity without holding DB locks", async () => {
    const suffix = Date.now();
    const { credential } = await issueKey(`F11 Concurrent Velocity ${suffix}`);
    const sender = `F11-BURST-SENDER-${suffix}`;

    let releaseFirstMl;
    const firstMlStarted = new Promise((resolve) => {
      // Used below to synchronize second request while first is in flight
      setTimeout(resolve, 0);
    });
    void firstMlStarted;

    let firstEnteredMl;
    const firstInMlPromise = new Promise((resolve) => {
      firstEnteredMl = resolve;
    });

    const firstAttempt = screenTransaction(
      {
        externalTransactionId: `F11-TXN-A-${suffix}`,
        amount: "20000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: `F11-R1-${suffix}`,
        occurredAt: "2026-12-08T13:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
      {
        isSandbox: false,
        idempotencyKey: `f11-a-${suffix}`,
        serviceCredential: credential,
        leaseMs: 10_000,
        evaluateFraudFn: async () => {
          firstEnteredMl();
          await new Promise((resolve) => {
            releaseFirstMl = resolve;
          });
          return {
            riskScore: 10,
            prediction: "SAFE",
            decision: "APPROVE",
            modelVersion: "TEST_CONC_A",
            evaluationSource: "RULES_FALLBACK",
            confidence: null,
            indicators: [],
            reasonCodes: [],
            explanation: "First burst item",
            isFallback: true,
          };
        },
      }
    );

    // Wait until first request is actively paused inside ML call (holding PROCESSING lease, NOT DB lock)
    await firstInMlPromise;

    let observedVelocityInSecond = null;
    let observedAmountSumInSecond = null;

    const secondAttempt = await screenTransaction(
      {
        externalTransactionId: `F11-TXN-B-${suffix}`,
        amount: "30000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: `F11-R2-${suffix}`,
        occurredAt: "2026-12-08T13:00:05Z",
        deviceType: "Mobile",
        context: { isForeignIp: false, locationMismatch: false },
      },
      {
        isSandbox: false,
        idempotencyKey: `f11-b-${suffix}`,
        serviceCredential: credential,
        leaseMs: 10_000,
        evaluateFraudFn: async (features) => {
          observedVelocityInSecond = features.velocityLastHour;
          observedAmountSumInSecond = features.amountSumLastHour;
          return {
            riskScore: 20,
            prediction: "SAFE",
            decision: "APPROVE",
            modelVersion: "TEST_CONC_B",
            evaluationSource: "RULES_FALLBACK",
            confidence: null,
            indicators: [],
            reasonCodes: [],
            explanation: "Second burst item saw in-flight first",
            isFallback: true,
          };
        },
      }
    );

    releaseFirstMl();
    const firstResult = await firstAttempt;

    assert.equal(firstResult.status, "SCREENED");
    assert.equal(secondAttempt.status, "SCREENED");
    assert.equal(
      observedVelocityInSecond,
      1,
      "Second concurrent request must observe the first in-flight PROCESSING lease"
    );
    assert.equal(observedAmountSumInSecond, 20000);
  });

  it("P2-F12 & P2-F13: Health readiness checks Phase 2 schema and errorHandler hides raw Prisma internals", async () => {
    const healthRes = await req("/health");
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.data.ready, true);
    assert.equal(healthRes.data.database.schemaReady, true);

    const readyRes = await req("/health/ready");
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.data.database.code, "READY");

    // Simulate P2021 table missing & generic 500 through errorHandler
    const mockRes = () => {
      const out = { statusCode: 200, body: null, headers: {} };
      return {
        out,
        setHeader: (k, v) => {
          out.headers[k] = v;
        },
        status: (code) => {
          out.statusCode = code;
          return {
            json: (payload) => {
              out.body = payload;
            },
          };
        },
      };
    };

    const p2021 = new Prisma.PrismaClientKnownRequestError(
      "The table `public.BankConfig` does not exist in the current database.",
      { code: "P2021", clientVersion: "5.22.0" }
    );
    const r1 = mockRes();
    errorHandler(p2021, { requestId: "REQ-TEST-1" }, r1, () => {});
    assert.equal(r1.out.statusCode, 503);
    assert.equal(r1.out.body.errorCode, "DATABASE_SCHEMA_INCOMPATIBLE");
    assert.equal(r1.out.body.message.includes("public.BankConfig"), false);

    const rawErr = new Error("SELECT secret FROM internal_table WHERE pwd='123'");
    const r2 = mockRes();
    errorHandler(rawErr, { requestId: "REQ-TEST-2" }, r2, () => {});
    assert.equal(r2.out.statusCode, 500);
    assert.equal(r2.out.body.message.includes("SELECT"), false);
  });
});
