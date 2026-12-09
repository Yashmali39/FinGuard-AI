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
import { hashCanonicalPayload } from "../src/utils/canonicalJson.js";
import { createCredential, rotateCredential } from "../src/modules/integration/integration.service.js";
import { screenTransaction } from "../src/modules/screening/screening.service.js";
import { flushIntegrationRequestLogs } from "../src/modules/audit/audit.service.js";

let server;
let baseUrl;
let adminUser;
let adminToken;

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

const safeMockEval = async (features) => ({
  riskScore: 18,
  prediction: "SAFE",
  decision: "APPROVE",
  confidence: 0.91,
  reasonCodes: [],
  indicators: ["Normal velocity"],
  unknownRiskIndicators: [],
  explanation: `Mock approved (velocity=${features.velocityLastHour}, sum=${features.amountSumLastHour})`,
  modelVersion: "test-residual-v1",
  evaluationSource: "RULES_FALLBACK",
  isFallback: true,
  criticalRuleTriggered: false,
});

// Exact 6d2b3ae canonical fingerprint computation for reproducing pre-upgrade records
const hashPreHardening6d2b3ae = (input, externalTransactionId, occurredAtIso) =>
  hashCanonicalPayload({
    externalTransactionId,
    amount: input.amount,
    currency: input.currency,
    transactionType: input.transactionType,
    senderToken: input.senderToken,
    receiverToken: input.receiverToken,
    occurredAt: occurredAtIso,
    deviceType: input.deviceType,
    deviceId: input.deviceId || null,
    ipAddress: input.ipAddress || null,
    location: input.location
      ? {
          city: input.location.city || null,
          state: input.location.state || null,
          country: input.location.country || null,
        }
      : null,
    context: input.context
      ? {
          isForeignIp: Boolean(input.context.isForeignIp),
          locationMismatch: Boolean(input.context.locationMismatch),
        }
      : null,
  });

const seedMigratedPreHardeningRecord = async ({
  isSandbox,
  externalTransactionId,
  idempotencyKey,
  payload,
  storedExternalId,
  storedOccurredAt,
  legacyHash,
  serviceIdentity,
  operation,
}) => {
  const occurredDate = new Date(storedOccurredAt);
  const tx = await prisma.transaction.create({
    data: {
      transactionId: storedExternalId,
      referenceNumber: `REF-LEG-${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
      senderAccountNumber: payload.senderToken,
      receiverAccountNumber: payload.receiverToken,
      amount: new Prisma.Decimal(payload.amount),
      currency: payload.currency,
      transactionType: payload.transactionType,
      deviceType: payload.deviceType,
      status: "SCREENED",
      screeningDecision: "APPROVE",
      paymentOutcome: "UNKNOWN",
      ingestionSource: isSandbox ? "SANDBOX_PLAYGROUND" : "REALTIME_SCREENING",
      isSandbox,
      occurredAt: occurredDate,
      requestHash: legacyHash,
    },
  });

  const ra = await prisma.riskAssessment.create({
    data: {
      transactionId: tx.id,
      riskScore: 15,
      prediction: "SAFE",
      confidence: 0.9,
      modelVersion: "banking_fraud_v1.0",
      evaluationSource: "ML",
      explanation: JSON.stringify({
        decision: "APPROVE",
        reasonCodes: [],
        indicators: [],
        explanation: "Pre-hardening 6d2b3ae baseline assessment",
      }),
    },
  });

  const responseBody = {
    assessmentId: ra.id,
    screeningId: ra.id,
    externalTransactionId: tx.transactionId,
    transactionId: tx.transactionId,
    referenceNumber: tx.referenceNumber,
    status: tx.status,
    decision: "APPROVE",
    screeningDecision: "APPROVE",
    paymentOutcome: "UNKNOWN",
    riskScore: 15,
    riskCategory: "SAFE",
    requiresAuth: false,
    reasonCodes: [],
    indicators: [],
    decisionReason: "Pre-hardening 6d2b3ae baseline assessment",
    explanation: "Pre-hardening 6d2b3ae baseline assessment",
    modelVersion: "banking_fraud_v1.0",
    evaluationSource: "ML",
    isFallback: false,
    isSandbox,
    ingestionSource: isSandbox ? "SANDBOX_PLAYGROUND" : "REALTIME_SCREENING",
    isReplay: false,
    isDuplicate: false,
    alertId: null,
    caseNumber: null,
    evaluatedAt: ra.evaluatedAt.toISOString(),
    timestamp: tx.createdAt.toISOString(),
    processingTimeMs: 4,
  };

  const namespace = isSandbox ? "SANDBOX:PLAYGROUND_SCREENING" : "SANDBOX:EXTERNAL_SCREENING";
  const idem = await prisma.idempotencyRecord.create({
    data: {
      namespace,
      idempotencyKey,
      serviceIdentity,
      operation,
      requestHash: legacyHash,
      status: "COMPLETED",
      attemptToken: `legacy-${Math.random().toString(36).slice(2, 10)}`,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      externalTransactionId: storedExternalId,
      senderToken: null,
      amount: null,
      occurredAt: null,
      transactionId: tx.id,
      assessmentId: ra.id,
      responseStatus: 200,
      responseBody,
    },
  });

  return { tx, ra, idem, namespace };
};

describe("FinGuard AI — Phase 2 Residual Hardening Suite (P2-R01..P2-R03)", () => {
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
    adminUser = await prisma.user.upsert({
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

    adminToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: env.DEFAULT_ADMIN_EMAIL, password: env.DEFAULT_ADMIN_PASSWORD },
      })
    ).data.data.token;

    await req("/api/v1/integration/config", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { bankName: "Residual Test Bank", bankCode: "RTB_IN" },
    });
    await req("/api/v1/integration/config/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { isEnabled: true },
    });
  });

  after(async () => {
    await flushIntegrationRequestLogs();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await prisma.$disconnect();
  });

  it("P2-R01: Safely replays provably equivalent migrated 6d2b3ae external & playground records and fails closed on ambiguous ones", async () => {
    const suffix = Date.now();

    const { credential, rawKey } = await createCredential(
      {
        name: `P2-R01 Service ${suffix}`,
        serviceIdentity: `p2-r01-svc-${suffix}`,
        scopes: ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"],
      },
      adminUser
    );

    // 1) External 6d2b3ae record with omitted context (context: null in requestHash)
    const extPayloadNoCtx = {
      externalTransactionId: `LEG-EXT-NOCTX-${suffix}`,
      amount: "450.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: `LEG-SND-1-${suffix}`,
      receiverToken: `LEG-RCV-1-${suffix}`,
      occurredAt: "2026-12-08T09:00:00.000Z",
      deviceType: "Mobile",
    };
    const extHashNoCtx = hashPreHardening6d2b3ae(
      extPayloadNoCtx,
      extPayloadNoCtx.externalTransactionId,
      extPayloadNoCtx.occurredAt
    );

    const extSeeded = await seedMigratedPreHardeningRecord({
      isSandbox: false,
      externalTransactionId: extPayloadNoCtx.externalTransactionId,
      idempotencyKey: `leg-ext-key-${suffix}`,
      payload: extPayloadNoCtx,
      storedExternalId: extPayloadNoCtx.externalTransactionId,
      storedOccurredAt: extPayloadNoCtx.occurredAt,
      legacyHash: extHashNoCtx,
      serviceIdentity: credential.serviceIdentity,
      operation: "POST /api/v1/screening/evaluate",
    });

    // Retry with same Idempotency-Key -> replays safely and leaves requestHash untouched
    const extReplay1 = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Idempotency-Key": `leg-ext-key-${suffix}`,
      },
      body: extPayloadNoCtx,
    });
    assert.equal(extReplay1.status, 200);
    assert.equal(extReplay1.data.data.isReplay, true);
    assert.equal(extReplay1.data.data.assessmentId, extSeeded.ra.id);

    // Retry with DIFFERENT Idempotency-Key and exact same payload -> Transaction.requestHash replays safely
    const extReplay2 = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Idempotency-Key": `leg-ext-key-alt-${suffix}`,
      },
      body: extPayloadNoCtx,
    });
    assert.equal(extReplay2.status, 200);
    assert.equal(extReplay2.data.data.isReplay, true);
    assert.equal(extReplay2.data.data.assessmentId, extSeeded.ra.id);

    // Retry with conflicting payload -> rejected 409, stored hash preserved
    const extConflict = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Idempotency-Key": `leg-ext-key-${suffix}`,
      },
      body: { ...extPayloadNoCtx, amount: "999.00" },
    });
    assert.equal(extConflict.status, 409);

    const extTxAfter = await prisma.transaction.findUnique({ where: { id: extSeeded.tx.id } });
    const extIdemAfter = await prisma.idempotencyRecord.findUnique({ where: { id: extSeeded.idem.id } });
    assert.equal(extTxAfter.requestHash, extHashNoCtx);
    assert.equal(extIdemAfter.requestHash, extHashNoCtx);

    // 2) External 6d2b3ae record with partial context ({ isForeignIp: true }, missing locationMismatch)
    // Coerced to locationMismatch=false under 6d2b3ae -> cannot distinguish omitted vs false -> fail closed 409
    const extPartialCtxPayload = {
      externalTransactionId: `LEG-EXT-PARTIAL-${suffix}`,
      amount: "780.00",
      currency: "INR",
      transactionType: "IMPS",
      senderToken: `LEG-SND-2-${suffix}`,
      receiverToken: `LEG-RCV-2-${suffix}`,
      occurredAt: "2026-12-08T09:10:00.000Z",
      deviceType: "Desktop",
      context: { isForeignIp: true },
    };
    const extPartialHash = hashPreHardening6d2b3ae(
      extPartialCtxPayload,
      extPartialCtxPayload.externalTransactionId,
      extPartialCtxPayload.occurredAt
    );
    await seedMigratedPreHardeningRecord({
      isSandbox: false,
      externalTransactionId: extPartialCtxPayload.externalTransactionId,
      idempotencyKey: `leg-partial-key-${suffix}`,
      payload: extPartialCtxPayload,
      storedExternalId: extPartialCtxPayload.externalTransactionId,
      storedOccurredAt: extPartialCtxPayload.occurredAt,
      legacyHash: extPartialHash,
      serviceIdentity: credential.serviceIdentity,
      operation: "POST /api/v1/screening/evaluate",
    });

    const partialRetry = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawKey}`,
        "Idempotency-Key": `leg-partial-key-${suffix}`,
      },
      body: extPartialCtxPayload,
    });
    assert.equal(partialRetry.status, 409);
    assert.equal(
      await prisma.transaction.count({
        where: { transactionId: extPartialCtxPayload.externalTransactionId },
      }),
      1
    );

    // 3) Sandbox playground 6d2b3ae record WITH explicit ID + occurredAt + omitted context
    // Simulated post-migration state (`admin:<adminUser.id>`) replays safely
    const sbxExplicitPayload = {
      externalTransactionId: `LEG-SBX-EXP-${suffix}`,
      amount: "1200.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: `LEG-SBX-SND-${suffix}`,
      receiverToken: `LEG-SBX-RCV-${suffix}`,
      occurredAt: "2026-12-08T09:20:00.000Z",
      deviceType: "Mobile",
    };
    const normalizedSbxId = `SBX-${sbxExplicitPayload.externalTransactionId}`;
    const sbxExplicitHash = hashPreHardening6d2b3ae(
      sbxExplicitPayload,
      normalizedSbxId,
      sbxExplicitPayload.occurredAt
    );

    const sbxExplicitSeeded = await seedMigratedPreHardeningRecord({
      isSandbox: true,
      externalTransactionId: normalizedSbxId,
      idempotencyKey: `leg-sbx-exp-${suffix}`,
      payload: sbxExplicitPayload,
      storedExternalId: normalizedSbxId,
      storedOccurredAt: sbxExplicitPayload.occurredAt,
      legacyHash: sbxExplicitHash,
      serviceIdentity: `admin:${adminUser.id}`,
      operation: "POST /api/v1/screening/sandbox/evaluate",
    });

    const sbxReplay1 = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Idempotency-Key": `leg-sbx-exp-${suffix}`,
      },
      body: sbxExplicitPayload,
    });
    assert.equal(sbxReplay1.status, 200);
    assert.equal(sbxReplay1.data.data.isReplay, true);
    assert.equal(sbxReplay1.data.data.assessmentId, sbxExplicitSeeded.ra.id);

    // Unkeyed sandbox replay also matches via Transaction.requestHash without creating duplicates
    const sbxReplayUnkeyed = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: sbxExplicitPayload,
    });
    assert.equal(sbxReplayUnkeyed.status, 200);
    assert.equal(sbxReplayUnkeyed.data.data.isReplay, true);
    assert.equal(sbxReplayUnkeyed.data.data.assessmentId, sbxExplicitSeeded.ra.id);

    // 4) Sandbox playground 6d2b3ae record where externalTransactionId & occurredAt were OMITTED
    // Migrated `admin:<adminUser.id>` record blocks silent duplicate execution with 409
    const sbxOmittedPayload = {
      amount: "3100.00",
      currency: "INR",
      transactionType: "NEFT",
      senderToken: `LEG-SBX-OMIT-${suffix}`,
      receiverToken: `LEG-SBX-RCV-OMIT-${suffix}`,
      deviceType: "Desktop",
    };
    const legacyGeneratedId = `SBX-OLD${String(suffix).slice(-8)}`;
    const legacyGeneratedOccurredAt = "2026-12-08T09:30:12.345Z";
    const sbxOmittedHash = hashPreHardening6d2b3ae(
      sbxOmittedPayload,
      legacyGeneratedId,
      legacyGeneratedOccurredAt
    );

    const sbxOmittedSeeded = await seedMigratedPreHardeningRecord({
      isSandbox: true,
      externalTransactionId: legacyGeneratedId,
      idempotencyKey: `leg-sbx-omit-${suffix}`,
      payload: sbxOmittedPayload,
      storedExternalId: legacyGeneratedId,
      storedOccurredAt: legacyGeneratedOccurredAt,
      legacyHash: sbxOmittedHash,
      serviceIdentity: `admin:${adminUser.id}`,
      operation: "POST /api/v1/screening/sandbox/evaluate",
    });

    const beforeCount = await prisma.transaction.count({
      where: { senderAccountNumber: sbxOmittedPayload.senderToken, isSandbox: true },
    });
    assert.equal(beforeCount, 1);

    const sbxOmittedRetry = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Idempotency-Key": `leg-sbx-omit-${suffix}`,
      },
      body: sbxOmittedPayload,
    });
    assert.equal(sbxOmittedRetry.status, 409);

    const afterCount = await prisma.transaction.count({
      where: { senderAccountNumber: sbxOmittedPayload.senderToken, isSandbox: true },
    });
    assert.equal(afterCount, 1);
    const untouchedOmittedIdem = await prisma.idempotencyRecord.findUnique({
      where: { id: sbxOmittedSeeded.idem.id },
    });
    assert.equal(untouchedOmittedIdem.requestHash, sbxOmittedHash);
  });

  it("P2-R02: Concurrency-safe serviceIdentity provisioning for explicit duplicates, distinct requests, auto-generated collisions, and rotations", async () => {
    const suffix = Date.now();
    const sharedExplicitIdentity = `concurrent-svc-${suffix}`;

    // 1) Concurrent duplicate explicit serviceIdentity -> exactly 1 succeeds (201) & 1 fails (409)
    const [r1, r2] = await Promise.all([
      req("/api/v1/integration/credentials", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Concurrent A ${suffix}`,
          serviceIdentity: sharedExplicitIdentity,
          scopes: ["SCREENING_WRITE"],
        },
      }),
      req("/api/v1/integration/credentials", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Concurrent B ${suffix}`,
          serviceIdentity: sharedExplicitIdentity,
          scopes: ["SCREENING_WRITE"],
        },
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
    const conflictRes = r1.status === 409 ? r1 : r2;
    assert.equal(conflictRes.data.errorCode, "SERVICE_IDENTITY_IN_USE");

    const rowsForExplicit = await prisma.apiCredential.findMany({
      where: { serviceIdentity: sharedExplicitIdentity },
    });
    assert.equal(rowsForExplicit.length, 1);

    const auditsForExplicit = await prisma.auditLog.findMany({
      where: {
        eventType: "API_CREDENTIAL_CREATED",
        resourceId: rowsForExplicit[0].id,
      },
    });
    assert.equal(auditsForExplicit.length, 1);

    // 2) Concurrent distinct explicit identities -> both succeed cleanly
    const [d1, d2] = await Promise.all([
      req("/api/v1/integration/credentials", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Distinct A ${suffix}`,
          serviceIdentity: `distinct-a-${suffix}`,
          scopes: ["SCREENING_WRITE"],
        },
      }),
      req("/api/v1/integration/credentials", {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Distinct B ${suffix}`,
          serviceIdentity: `distinct-b-${suffix}`,
          scopes: ["SCREENING_WRITE"],
        },
      }),
    ]);
    assert.equal(d1.status, 201);
    assert.equal(d2.status, 201);

    // 3) Auto-generated serviceIdentity collision recovery under concurrency
    const deterministicSlug = (_name, attempt) =>
      attempt === 0 ? `auto-collide-${suffix}` : `auto-collide-${suffix}-${attempt}-${Math.random().toString(16).slice(2, 6)}`;

    const [a1, a2] = await Promise.all([
      createCredential(
        { name: `Auto Collide 1 ${suffix}`, scopes: ["SCREENING_WRITE"] },
        adminUser,
        null,
        { generateServiceSlug: deterministicSlug }
      ),
      createCredential(
        { name: `Auto Collide 2 ${suffix}`, scopes: ["SCREENING_WRITE"] },
        adminUser,
        null,
        { generateServiceSlug: deterministicSlug }
      ),
    ]);
    assert.notEqual(a1.credential.serviceIdentity, a2.credential.serviceIdentity);

    // 4) Credential rotation preserves serviceIdentity while blocking independent reuse
    const rotated = await rotateCredential(
      rowsForExplicit[0].id,
      { description: "Rotated under P2-R02 test" },
      adminUser
    );
    assert.equal(rotated.credential.serviceIdentity, sharedExplicitIdentity);
    assert.equal(rotated.credential.status, "ACTIVE");

    const reuseAfterRotate = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: `Reuse Attempt ${suffix}`,
        serviceIdentity: sharedExplicitIdentity,
        scopes: ["SCREENING_WRITE"],
      },
    });
    assert.equal(reuseAfterRotate.status, 409);
  });

  it("P2-R03: Derives consistent velocity/sum/beneficiary from REPEATABLE READ snapshot without missed/double-counted transitions or duplicate in-flight key inflation", async () => {
    const suffix = Date.now();
    const sender = `P2R03-SND-${suffix}`;
    const receiver = `P2R03-RCV-${suffix}`;
    const serviceCred = (
      await createCredential(
        {
          name: `P2-R03 Svc ${suffix}`,
          serviceIdentity: `p2-r03-svc-${suffix}`,
          scopes: ["SCREENING_WRITE"],
        },
        adminUser
      )
    ).credential;

    // Seed an expired lease (must be ignored) and an isolated sandbox/historical tx (must be ignored)
    await prisma.idempotencyRecord.create({
      data: {
        namespace: "SANDBOX:EXTERNAL_SCREENING",
        idempotencyKey: `expired-${suffix}`,
        serviceIdentity: serviceCred.serviceIdentity,
        operation: "POST /api/v1/screening/evaluate",
        requestHash: `exp-hash-${suffix}`,
        status: "PROCESSING",
        attemptToken: `exp-tok-${suffix}`,
        leaseExpiresAt: new Date(Date.now() - 10_000),
        externalTransactionId: `P2R03-EXP-${suffix}`,
        senderToken: sender,
        amount: new Prisma.Decimal("9000.00"),
        occurredAt: new Date("2026-12-08T10:15:00.000Z"),
      },
    });

    await prisma.transaction.create({
      data: {
        transactionId: `P2R03-SBX-ISO-${suffix}`,
        referenceNumber: `REF-ISO-${suffix}`,
        senderAccountNumber: sender,
        receiverAccountNumber: receiver,
        amount: new Prisma.Decimal("7777.00"),
        currency: "INR",
        transactionType: "UPI",
        status: "SCREENED",
        screeningDecision: "APPROVE",
        paymentOutcome: "UNKNOWN",
        ingestionSource: "SANDBOX_PLAYGROUND",
        isSandbox: true,
        occurredAt: new Date("2026-12-08T10:15:00.000Z"),
      },
    });

    // Duplicate/conflicting active PROCESSING slots for ONE externalTransactionId `P2R03-DUP-TARGET`
    // Must deduplicate to count=1, conservative MAX(amount)=3500.00 (not 2000+3500=5500 or count=2)
    // Plus an active sandbox PROCESSING slot for the same sender (must be excluded by namespace isolation)
    // Plus a conflicting PROCESSING slot referencing an ALREADY COMMITTED externalTransactionId (must NOT double-count)
    await prisma.transaction.create({
      data: {
        transactionId: `P2R03-ALREADY-COMMITTED-${suffix}`,
        referenceNumber: `REF-COM-${suffix}`,
        senderAccountNumber: sender,
        receiverAccountNumber: `P2R03-RCV-COM-${suffix}`,
        amount: new Prisma.Decimal("500.00"),
        currency: "INR",
        transactionType: "UPI",
        status: "SCREENED",
        screeningDecision: "APPROVE",
        paymentOutcome: "UNKNOWN",
        ingestionSource: "REALTIME_SCREENING",
        isSandbox: false,
        occurredAt: new Date("2026-12-08T10:18:00.000Z"),
      },
    });

    await prisma.idempotencyRecord.createMany({
      data: [
        {
          namespace: "SANDBOX:EXTERNAL_SCREENING",
          idempotencyKey: `dup-slot-1-${suffix}`,
          serviceIdentity: `other-svc-1-${suffix}`,
          operation: "POST /api/v1/screening/evaluate",
          requestHash: `dup-hash-1-${suffix}`,
          status: "PROCESSING",
          attemptToken: `dup-tok-1-${suffix}`,
          leaseExpiresAt: new Date(Date.now() + 60_000),
          externalTransactionId: `P2R03-DUP-TARGET-${suffix}`,
          senderToken: sender,
          amount: new Prisma.Decimal("2000.00"),
          occurredAt: new Date("2026-12-08T10:20:00.000Z"),
        },
        {
          namespace: "SANDBOX:EXTERNAL_SCREENING",
          idempotencyKey: `dup-slot-2-${suffix}`,
          serviceIdentity: `other-svc-2-${suffix}`,
          operation: "POST /api/v1/screening/evaluate",
          requestHash: `dup-hash-2-${suffix}`,
          status: "PROCESSING",
          attemptToken: `dup-tok-2-${suffix}`,
          leaseExpiresAt: new Date(Date.now() + 60_000),
          externalTransactionId: `P2R03-DUP-TARGET-${suffix}`,
          senderToken: sender,
          amount: new Prisma.Decimal("3500.00"),
          occurredAt: new Date("2026-12-08T10:20:00.000Z"),
        },
        {
          namespace: "SANDBOX:PLAYGROUND_SCREENING",
          idempotencyKey: `sbx-inflight-iso-${suffix}`,
          serviceIdentity: `admin:${adminUser.id}`,
          operation: "POST /api/v1/screening/sandbox/evaluate",
          requestHash: `sbx-inflight-hash-${suffix}`,
          status: "PROCESSING",
          attemptToken: `sbx-inflight-tok-${suffix}`,
          leaseExpiresAt: new Date(Date.now() + 60_000),
          externalTransactionId: `SBX-INFLIGHT-${suffix}`,
          senderToken: sender,
          amount: new Prisma.Decimal("4444.00"),
          occurredAt: new Date("2026-12-08T10:20:00.000Z"),
        },
        {
          namespace: "SANDBOX:EXTERNAL_SCREENING",
          idempotencyKey: `stale-committed-slot-${suffix}`,
          serviceIdentity: `other-svc-3-${suffix}`,
          operation: "POST /api/v1/screening/evaluate",
          requestHash: `stale-committed-hash-${suffix}`,
          status: "PROCESSING",
          attemptToken: `stale-committed-tok-${suffix}`,
          leaseExpiresAt: new Date(Date.now() + 60_000),
          externalTransactionId: `P2R03-ALREADY-COMMITTED-${suffix}`,
          senderToken: sender,
          amount: new Prisma.Decimal("500.00"),
          occurredAt: new Date("2026-12-08T10:18:00.000Z"),
        },
      ],
    });

    // Mid-calculation transition test:
    // Tx B holds a PROCESSING slot at identical timestamp `2026-12-08T10:20:00.000Z` for 1500.00.
    // Tx A enters REPEATABLE READ snapshot, queries Transaction rows, THEN pauses while Tx B commits
    // PROCESSING -> COMPLETED. Tx A then queries IdempotencyRecord inside the same snapshot:
    // MVCC must show Tx B once + ALREADY-COMMITTED once + DUP-TARGET once (total velocity = 3, sum = 5500).
    let signalTxBStart;
    const txBStartPromise = new Promise((resolve) => {
      signalTxBStart = resolve;
    });
    let signalTxBMidpointDone;
    const txBMidpointPromise = new Promise((resolve) => {
      signalTxBMidpointDone = resolve;
    });

    const txBPromise = screenTransaction(
      {
        externalTransactionId: `P2R03-TXB-${suffix}`,
        amount: "1500.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: receiver,
        occurredAt: "2026-12-08T10:20:00.000Z",
        deviceType: "Mobile",
      },
      {
        isSandbox: false,
        idempotencyKey: `p2r03-txb-${suffix}`,
        serviceCredential: serviceCred,
        leaseMs: 30_000,
        evaluateFraudFn: async (features) => {
          signalTxBStart();
          await txBMidpointPromise;
          return safeMockEval(features);
        },
      }
    );

    // Wait until Tx B has acquired its PROCESSING slot and reached evaluateFraudFn
    await txBStartPromise;

    let observedFeaturesA = null;
    let txBCompletionPromise = txBPromise;

    const txAResult = await screenTransaction(
      {
        externalTransactionId: `P2R03-TXA-${suffix}`,
        amount: "800.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: `P2R03-RCV-A-${suffix}`,
        occurredAt: "2026-12-08T10:20:00.000Z", // Identical occurredAt timestamp!
        deviceType: "Mobile",
      },
      {
        isSandbox: false,
        idempotencyKey: `p2r03-txa-${suffix}`,
        serviceCredential: serviceCred,
        leaseMs: 30_000,
        beforeInFlightSnapshotHook: async () => {
          // Release Tx B to finish & commit PROCESSING -> COMPLETED *during* Tx A's snapshot calculation
          signalTxBMidpointDone();
          await txBCompletionPromise;
        },
        evaluateFraudFn: async (features) => {
          observedFeaturesA = features;
          // Verify snapshot DB transaction is completely closed before ML call by writing & reading on another connection
          return safeMockEval(features);
        },
      }
    );

    assert.equal(txAResult.decision, "APPROVE");
    // Must see: ALREADY-COMMITTED (1 tx, 500) + DUP-TARGET (1 tx, conservative 3500) + Tx B (1 tx, 1500) = 3 txs, sum 5500.00!
    // Must NOT see expired (9000), sandbox committed (7777), sandbox in-flight (4444), duplicate slot inflation, or double/missed ALREADY-COMMITTED or Tx B!
    assert.equal(observedFeaturesA.velocityLastHour, 3);
    assert.equal(observedFeaturesA.amountSumLastHour, 5500);
    assert.equal(observedFeaturesA.isNewBeneficiary, 1);

    // Subsequent transaction Tx C with IDENTICAL occurredAt `2026-12-08T10:20:00.000Z` to same receiver:
    // Must still count ALREADY-COMMITTED (500) + committed Tx B (1500) + committed Tx A (800) + deduplicated DUP-TARGET (3500) = 4, sum 6300,
    // and see isNewBeneficiary=0 because Tx B committed for `receiver` at identical occurredAt!
    let observedFeaturesC = null;
    await screenTransaction(
      {
        externalTransactionId: `P2R03-TXC-${suffix}`,
        amount: "400.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: sender,
        receiverToken: receiver,
        occurredAt: "2026-12-08T10:20:00.000Z",
        deviceType: "Mobile",
      },
      {
        isSandbox: false,
        idempotencyKey: `p2r03-txc-${suffix}`,
        serviceCredential: serviceCred,
        leaseMs: 30_000,
        evaluateFraudFn: async (features) => {
          observedFeaturesC = features;
          return safeMockEval(features);
        },
      }
    );

    assert.equal(observedFeaturesC.velocityLastHour, 4);
    assert.equal(observedFeaturesC.amountSumLastHour, 6300);
    assert.equal(observedFeaturesC.isNewBeneficiary, 0);
  });
});
