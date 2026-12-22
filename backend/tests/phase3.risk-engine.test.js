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
  process.env.API_KEY_PEPPER || "phase3-test-pepper-at-least-32-characters-long-1234";

import app from "../src/app.js";
import prisma from "../src/lib/prisma.js";
import env from "../src/config/env.js";
import {
  evaluateTransactionFraud,
  scoreWithFallbackRules,
  checkMlServiceHealth,
  SUPPORTED_ML_FEATURE_SCHEMA_VERSIONS,
} from "../src/modules/fraud/fraud.service.js";
import { computeConfusionMetrics } from "../src/modules/reports/report.service.js";
import {
  activateNewRiskPolicy,
  evaluateHybridRiskDecision,
  getActiveRiskPolicy,
} from "../src/modules/policy/policy.service.js";
import { screenTransaction } from "../src/modules/screening/screening.service.js";
import { flushIntegrationRequestLogs } from "../src/modules/audit/audit.service.js";

let server;
let baseUrl;
let adminUser;
let adminToken;
let analystToken;
let managerToken;
let serviceCredential;
let serviceApiKey;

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

describe("FinGuard AI — Phase 3 ML Architecture, FastAPI & Hybrid Policy Verification", () => {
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
    const staffHash = await bcrypt.hash("Staff@1234", 10);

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

    await prisma.user.upsert({
      where: { email: "phase3-analyst@finguard.ai" },
      update: { password: staffHash, isActive: true, role: "ANALYST" },
      create: {
        userId: "EMP3001",
        name: "Phase3 Analyst",
        email: "phase3-analyst@finguard.ai",
        password: staffHash,
        role: "ANALYST",
        department: "FRAUD_INVESTIGATION",
        isActive: true,
      },
    });

    await prisma.user.upsert({
      where: { email: "phase3-manager@finguard.ai" },
      update: { password: staffHash, isActive: true, role: "MANAGER" },
      create: {
        userId: "EMP3002",
        name: "Phase3 Manager",
        email: "phase3-manager@finguard.ai",
        password: staffHash,
        role: "MANAGER",
        department: "RISK_MANAGEMENT",
        isActive: true,
      },
    });

    adminToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: env.DEFAULT_ADMIN_EMAIL, password: env.DEFAULT_ADMIN_PASSWORD },
      })
    ).data.data.token;

    analystToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: "phase3-analyst@finguard.ai", password: "Staff@1234" },
      })
    ).data.data.token;

    managerToken = (
      await req("/api/v1/auth/login", {
        method: "POST",
        body: { email: "phase3-manager@finguard.ai", password: "Staff@1234" },
      })
    ).data.data.token;

    await req("/api/v1/integration/config", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        bankName: "Phase 3 Verification Bank",
        bankCode: "P3VB_IN",
        technicalContactName: "Bank Architecture",
        technicalContactEmail: "arch@p3vb.example",
      },
    });
    await req("/api/v1/integration/config/status", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { isEnabled: true },
    });

    const credRes = await req("/api/v1/integration/credentials", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: `Phase3 Service ${Date.now()}`,
        scopes: ["SCREENING_WRITE", "OUTCOME_WRITE", "FEEDBACK_WRITE"],
      },
    });
    serviceCredential = credRes.data.data.credential;
    serviceApiKey = credRes.data.data.rawKey;

    // Ensure clean starting policy matching default SANDBOX verification-first defaults
    const active = await getActiveRiskPolicy();
    if (
      active.suspicionThreshold !== 31 ||
      active.scoreBasedDeclineEnabled !== false ||
      active.declineThreshold !== 71
    ) {
      await activateNewRiskPolicy(
        {
          name: "Default Sandbox Verification-First Policy",
          suspicionThreshold: 31,
          scoreBasedDeclineEnabled: false,
          declineThreshold: 71,
          changeReason: "Reset to Phase 3 default policy for test suite start",
        },
        adminUser
      );
    }
  });

  after(async () => {
    const active = await getActiveRiskPolicy().catch(() => null);
    if (
      active &&
      (active.suspicionThreshold !== 31 ||
        active.scoreBasedDeclineEnabled !== false ||
        active.declineThreshold !== 71)
    ) {
      await activateNewRiskPolicy(
        {
          name: "Default Sandbox Verification-First Policy",
          suspicionThreshold: 31,
          scoreBasedDeclineEnabled: false,
          declineThreshold: 71,
          changeReason: "Restore Phase 3 default policy after suite completion",
        },
        adminUser
      );
    }
    await flushIntegrationRequestLogs();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await prisma.$disconnect();
  });

  it("P3-1: Hybrid decision boundaries prevent premature rounding errors and verify default verification-first vs enabled score-decline", () => {
    const defaultPolicy = {
      suspicionThreshold: 31,
      scoreBasedDeclineEnabled: false,
      declineThreshold: 71,
    };
    const declinePolicy = {
      suspicionThreshold: 31,
      scoreBasedDeclineEnabled: true,
      declineThreshold: 71,
    };

    // Continuous 30.6 < 31 stays APPROVE (integer clamped to 30, not pre-rounded to 31 STEP_UP)
    const belowContinuous = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 30.6, riskScore: 31, isFallback: false, reasonCodes: [] },
      policy: defaultPolicy,
    });
    assert.equal(belowContinuous.decision, "APPROVE");
    assert.equal(belowContinuous.riskClassification, "LOW_RISK");
    assert.equal(belowContinuous.prediction, "SAFE");
    assert.equal(belowContinuous.riskScore, 30);

    // Exact suspicion threshold (31) -> SUSPECTED -> STEP_UP
    const atSuspicion = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 31.0, riskScore: 31, isFallback: false, reasonCodes: [] },
      policy: defaultPolicy,
    });
    assert.equal(atSuspicion.decision, "STEP_UP");
    assert.equal(atSuspicion.riskClassification, "SUSPECTED");
    assert.equal(atSuspicion.prediction, "SUSPICIOUS");

    // Score 100 with scoreBasedDeclineEnabled=false stays STEP_UP (never auto-DECLINE)
    const score100 = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 100.0, riskScore: 100, isFallback: false, reasonCodes: [] },
      policy: defaultPolicy,
    });
    assert.equal(score100.decision, "STEP_UP");
    assert.equal(score100.riskClassification, "SUSPECTED");
    assert.equal(score100.prediction, "SUSPICIOUS");
    assert.equal(score100.verifiedFraudLabel, "UNKNOWN");

    // Continuous 70.6 < 71 stays STEP_UP (integer clamped to 70, not pre-rounded to 71 DECLINE)
    const belowDecline = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 70.6, riskScore: 71, isFallback: false, reasonCodes: [] },
      policy: declinePolicy,
    });
    assert.equal(belowDecline.decision, "STEP_UP");
    assert.equal(belowDecline.riskClassification, "SUSPECTED");
    assert.equal(belowDecline.riskScore, 70);

    // Exact declineThreshold (71) when enabled -> DECLINE, classification=SUSPECTED, prediction=SUSPICIOUS (NOT FRAUD)
    const atDecline = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 71.0, riskScore: 71, isFallback: false, reasonCodes: [] },
      policy: declinePolicy,
    });
    assert.equal(atDecline.decision, "DECLINE");
    assert.equal(atDecline.riskClassification, "SUSPECTED");
    assert.equal(atDecline.prediction, "SUSPICIOUS");
    assert.equal(atDecline.verifiedFraudLabel, "UNKNOWN");

    // Degraded missing indicators / unsupported category NEVER auto-APPROVE even under high suspicionThreshold=90
    const degradedFloor = evaluateHybridRiskDecision({
      scoreInfo: {
        rawRiskScore: 35,
        riskScore: 35,
        isFallback: true,
        unsupportedCategory: true,
        reasonCodes: ["MODEL_FEATURE_UNSUPPORTED_CATEGORY"],
      },
      policy: { suspicionThreshold: 90, scoreBasedDeclineEnabled: false, declineThreshold: 95 },
    });
    assert.equal(degradedFloor.decision, "STEP_UP");
    assert.equal(degradedFloor.riskClassification, "SUSPECTED");
  });

  it("P3-2: Device category vocabulary routes Desktop/Tablet via conservative degraded rules while supporting ATM/POS/Web/Mobile cleanly", async () => {
    for (const unsupported of ["Desktop", "Tablet"]) {
      const degraded = await evaluateTransactionFraud(
        {
          amount: 1200,
          transactionType: "UPI",
          hour: 13,
          velocityLastHour: 0,
          amountSumLastHour: 0,
          isNewBeneficiary: 0,
          deviceType: unsupported,
          isForeignIp: 0,
          locationMismatch: 0,
        },
        { allowFallback: true }
      );
      assert.equal(degraded.isFallback, true);
      assert.equal(degraded.evaluationSource, "CONSERVATIVE_DEGRADED_RULES");
      assert.equal(degraded.unsupportedCategory, true);
      assert.equal(degraded.confidence, null);
      assert.ok(degraded.reasonCodes.includes("MODEL_FEATURE_UNSUPPORTED_CATEGORY"));
    }

    // Strict mode (allowFallback=false) explicitly rejects unsupported category rather than remapping
    await assert.rejects(
      () =>
        evaluateTransactionFraud(
          {
            amount: 1200,
            transactionType: "UPI",
            hour: 13,
            velocityLastHour: 0,
            amountSumLastHour: 0,
            isNewBeneficiary: 0,
            deviceType: "Desktop",
            isForeignIp: 0,
            locationMismatch: 0,
          },
          { allowFallback: false }
        ),
      /Unsupported model category/i
    );

    // Mock FastAPI ML server verifying exact trained categories ('ATM', 'POS', 'Web', 'Mobile') pass through cleanly
    const receivedDevices = [];
    const mockFastApi = http.createServer((req, res) => {
      if (req.url === "/predict") {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          const parsed = JSON.parse(body);
          receivedDevices.push(parsed.deviceType);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              success: true,
              riskScore: 88,
              rawRiskScore: 88.25,
              fraudProbability: 0.8825,
              modelName: "banking_fraud_rf",
              modelVersion: "banking_fraud_v1.0",
              featureSchemaVersion: "banking_features_v1.0",
              evaluationSource: "ML",
              explanationStatus: "AVAILABLE",
              explanations: {
                method: "TREESHAP",
                outputScale: "PROBABILITY_CONTRIBUTION_RELATIVE_TO_BASELINE",
                baseValue: 0.5,
                reconstructedProbability: 0.8825,
                reconstructionError: 0.0,
                latencyMs: 2.1,
                topContributors: [
                  {
                    feature: "amount",
                    value: parsed.amount,
                    contribution: 0.3825,
                    scorePointsContribution: 38.25,
                    direction: "INCREASES_RISK",
                  },
                ],
              },
              evaluationMetadata: {
                adapterId: "banking_rf_v1",
                calibratedProbability: false,
                featureOrdering: [
                  "amount",
                  "transactionType",
                  "hour",
                  "velocityLastHour",
                  "amountSumLastHour",
                  "isNewBeneficiary",
                  "deviceType",
                  "isForeignIp",
                  "locationMismatch",
                ],
              },
              calibratedProbability: false,
            })
          );
        });
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise((r) => mockFastApi.listen(0, "127.0.0.1", r));

    try {
      const port = mockFastApi.address().port;
      for (const dev of ["ATM", "Mobile", "POS", "Web"]) {
        const res = await evaluateTransactionFraud(
          {
            amount: 5000,
            transactionType: "CARD",
            hour: 14,
            velocityLastHour: 1,
            amountSumLastHour: 5000,
            isNewBeneficiary: 0,
            deviceType: dev,
            isForeignIp: 0,
            locationMismatch: 0,
          },
          { mlServiceUrl: `http://127.0.0.1:${port}` }
        );
        assert.equal(res.isFallback, false);
        assert.equal(res.evaluationSource, "ML");
        assert.equal(res.rawRiskScore, 88.25);
        assert.equal(res.explanationStatus, "AVAILABLE");
      }
      assert.deepEqual(receivedDevices, ["ATM", "Mobile", "POS", "Web"]);
    } finally {
      await new Promise((r) => mockFastApi.close(r));
    }
  });

  it("P3-3: Policy RBAC, invalid threshold validation, DB immutability triggers, concurrent activations, and restoration", async () => {
    const suffix = Date.now();

    // Non-ADMIN roles cannot mutate or restore policies or read history
    for (const nonAdminTok of [analystToken, managerToken]) {
      const getHist = await req("/api/v1/policies", {
        headers: { Authorization: `Bearer ${nonAdminTok}` },
      });
      assert.equal(getHist.status, 403);

      const putPol = await req("/api/v1/policies/active", {
        method: "PUT",
        headers: { Authorization: `Bearer ${nonAdminTok}` },
        body: {
          suspicionThreshold: 40,
          scoreBasedDeclineEnabled: false,
          changeReason: "Unauthorized update",
        },
      });
      assert.equal(putPol.status, 403);
    }

    // Invalid threshold combinations rejected (400)
    const badOrder = await req("/api/v1/policies/active", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        suspicionThreshold: 70,
        scoreBasedDeclineEnabled: true,
        declineThreshold: 70,
        changeReason: "Invalid equal decline threshold",
      },
    });
    assert.equal(badOrder.status, 400);

    const missingDecline = await req("/api/v1/policies/active", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        suspicionThreshold: 30,
        scoreBasedDeclineEnabled: true,
        declineThreshold: null,
        changeReason: "Missing decline threshold",
      },
    });
    assert.equal(missingDecline.status, 400);

    // Database check constraints reject invalid direct inserts and triggers block history mutations & active deletion
    await assert.rejects(() =>
      prisma.$executeRaw`
        INSERT INTO "RiskPolicy" ("id", "version", "suspicionThreshold", "scoreBasedDeclineEnabled", "declineThreshold", "isActive", "isSystemInit", "changeReason")
        VALUES ('bad-pol', 99999, 80, true, 70, false, true, 'Invalid ordering')
      `
    );

    const currActive = await getActiveRiskPolicy();
    await assert.rejects(() =>
      prisma.$executeRaw`DELETE FROM "RiskPolicy" WHERE "id" = ${currActive.id}`
    );
    await assert.rejects(() =>
      prisma.$executeRaw`
        UPDATE "RiskPolicy" SET "suspicionThreshold" = 99 WHERE "id" = ${currActive.id}
      `
    );
    await assert.rejects(() =>
      prisma.$executeRaw`DELETE FROM "RiskPolicyState" WHERE "singletonKey" = 'DEFAULT'`
    );

    // Concurrent simultaneous policy activations produce monotonic versions and exactly one active row
    const [pA, pB] = await Promise.all([
      req("/api/v1/policies/active", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Conc A ${suffix}`,
          suspicionThreshold: 35,
          scoreBasedDeclineEnabled: false,
          declineThreshold: 75,
          changeReason: `Concurrent activation A ${suffix}`,
        },
      }),
      req("/api/v1/policies/active", {
        method: "PUT",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: {
          name: `Conc B ${suffix}`,
          suspicionThreshold: 40,
          scoreBasedDeclineEnabled: true,
          declineThreshold: 80,
          changeReason: `Concurrent activation B ${suffix}`,
        },
      }),
    ]);

    assert.equal(pA.status, 201);
    assert.equal(pB.status, 201);
    assert.notEqual(pA.data.data.version, pB.data.data.version);

    const activeCount = await prisma.riskPolicy.count({ where: { isActive: true } });
    assert.equal(activeCount, 1);

    // Policy restoration creates a new audited version rather than mutating historical rows
    const restored = await req(`/api/v1/policies/${currActive.id}/restore`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { changeReason: `Restore baseline verification-first policy ${suffix}` },
    });
    assert.equal(restored.status, 201);
    assert.ok(restored.data.data.version > Math.max(pA.data.data.version, pB.data.data.version));
    assert.equal(restored.data.data.restoredFromPolicyId, currActive.id);
    assert.equal(restored.data.data.suspicionThreshold, currActive.suspicionThreshold);
    assert.equal(restored.data.data.scoreBasedDeclineEnabled, currActive.scoreBasedDeclineEnabled);
  });

  it("P3-4: Mid-screening policy update preserves snapshot isolation, idempotent replay invariance, external redaction, and abandoned recovery", async () => {
    const suffix = Date.now();
    // Ensure policy starts at verification-first (suspicion=31, scoreBasedDeclineEnabled=false)
    const startPolicy = await activateNewRiskPolicy(
      {
        name: `Snap Start ${suffix}`,
        suspicionThreshold: 31,
        scoreBasedDeclineEnabled: false,
        declineThreshold: 71,
        changeReason: `Snapshot baseline ${suffix}`,
      },
      adminUser
    );

    let signalInMl;
    const reachedMlPromise = new Promise((r) => (signalInMl = r));
    let releaseMl;
    const waitMlPromise = new Promise((r) => (releaseMl = r));

    // Start in-flight screening capturing startPolicy snapshot
    const inFlightScreening = screenTransaction(
      {
        externalTransactionId: `P3-SNAP-${suffix}`,
        amount: "45000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `P3-SND-${suffix}`,
        receiverToken: `P3-RCV-${suffix}`,
        occurredAt: "2026-12-10T10:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: true, locationMismatch: false },
      },
      {
        isSandbox: false,
        idempotencyKey: `p3-snap-key-${suffix}`,
        serviceCredential,
        evaluateFraudFn: async () => {
          signalInMl();
          await waitMlPromise;
          return {
            success: true,
            riskScore: 95,
            rawRiskScore: 95.0,
            fraudProbability: 0.95,
            modelName: "banking_fraud_rf",
            modelVersion: "banking_fraud_v1.0",
            featureSchemaVersion: "banking_features_v1.0",
            evaluationSource: "ML",
            explanationStatus: "AVAILABLE",
            explanations: {
              method: "TREESHAP",
              outputScale: "PROBABILITY_CONTRIBUTION_RELATIVE_TO_BASELINE",
              baseValue: 0.5,
              reconstructedProbability: 0.95,
              reconstructionError: 0.0,
              latencyMs: 1.5,
              topContributors: [
                {
                  feature: "isForeignIp",
                  value: 1,
                  contribution: 0.45,
                  scorePointsContribution: 45,
                  direction: "INCREASES_RISK",
                },
              ],
            },
            isFallback: false,
            reasonCodes: ["FOREIGN_IP_RISK"],
            indicators: ["Foreign IP context"],
            explanation: "Top ML risk drivers: isForeignIp (+45 pts)",
          };
        },
      }
    );

    await reachedMlPromise;

    // Activate score-based decline policy while first screening is paused inside ML call
    const policyDuringMl = await activateNewRiskPolicy(
      {
        name: `Snap Decline Enabled ${suffix}`,
        suspicionThreshold: 31,
        scoreBasedDeclineEnabled: true,
        declineThreshold: 71,
        changeReason: `Enable score decline while in-flight ${suffix}`,
      },
      adminUser
    );

    releaseMl();
    const firstResult = await inFlightScreening;

    // Must use startPolicy snapshot (STEP_UP with riskScore 95, NOT DECLINE from policyDuringMl)
    assert.equal(firstResult.policyVersion, startPolicy.version);
    assert.equal(firstResult.decision, "STEP_UP");
    assert.equal(firstResult.riskClassification, "SUSPECTED");
    assert.equal(firstResult.riskCategory, "SUSPICIOUS");
    assert.equal(firstResult.verifiedFraudLabel, "UNKNOWN");
    // External API must NOT expose detailed TreeSHAP array unnecessarily
    assert.equal(firstResult.mlExplanations, undefined);

    // No Alert/FraudCase auto-created for STEP_UP
    const alertsForStepUp = await prisma.alert.count({
      where: { transaction: { transactionId: `P3-SNAP-${suffix}` } },
    });
    assert.equal(alertsForStepUp, 0);

    // Internal transaction detail route DOES expose sanitized mlExplanations
    const internalTx = await prisma.transaction.findUnique({
      where: { transactionId: `P3-SNAP-${suffix}` },
    });
    const detailRes = await req(`/api/v1/transactions/${internalTx.id}`, {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.data.riskAssessment.policyVersion, startPolicy.version);
    assert.equal(detailRes.data.data.riskAssessment.mlExplanations.method, "TREESHAP");

    // Change policy again and replay exact same external request -> must return ORIGINAL snapshot/policyVersion
    await activateNewRiskPolicy(
      {
        name: `Snap Replay Test ${suffix}`,
        suspicionThreshold: 10,
        scoreBasedDeclineEnabled: true,
        declineThreshold: 50,
        changeReason: `Change policy before replay check ${suffix}`,
      },
      adminUser
    );

    const replaySameKey = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceApiKey}`,
        "Idempotency-Key": `p3-snap-key-${suffix}`,
      },
      body: {
        externalTransactionId: `P3-SNAP-${suffix}`,
        amount: "45000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `P3-SND-${suffix}`,
        receiverToken: `P3-RCV-${suffix}`,
        occurredAt: "2026-12-10T10:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: true, locationMismatch: false },
      },
    });
    assert.equal(replaySameKey.status, 200);
    assert.equal(replaySameKey.data.data.isReplay, true);
    assert.equal(replaySameKey.data.data.policyVersion, startPolicy.version);
    assert.equal(replaySameKey.data.data.decision, "STEP_UP");
    assert.equal(replaySameKey.data.data.assessmentId, firstResult.assessmentId);

    // Abandoned PROCESSING slot recovered after policy change evaluates cleanly under the NEW active policy
    const abandonedBody = {
      externalTransactionId: `P3-ABAND-${suffix}`,
      amount: "55000.00",
      currency: "INR",
      transactionType: "IMPS",
      senderToken: `P3-SND-AB-${suffix}`,
      receiverToken: `P3-RCV-AB-${suffix}`,
      occurredAt: "2026-12-10T10:05:00Z",
      deviceType: "Mobile",
      context: { isForeignIp: true, locationMismatch: false },
    };

    // Induce short lease failure leaving FAILED/expired PROCESSING record while policyDuringMl or latest was not finalized
    await assert.rejects(() =>
      screenTransaction(abandonedBody, {
        isSandbox: false,
        idempotencyKey: `p3-aband-key-${suffix}`,
        serviceCredential,
        evaluateFraudFn: async () => {
          throw new Error("Simulated crash mid-ML");
        },
      })
    );

    const recovered = await screenTransaction(abandonedBody, {
      isSandbox: false,
      idempotencyKey: `p3-aband-key-${suffix}`,
      serviceCredential,
      evaluateFraudFn: async () => ({
        success: true,
        riskScore: 60,
        rawRiskScore: 60.0,
        fraudProbability: 0.6,
        modelName: "banking_fraud_rf",
        modelVersion: "banking_fraud_v2.0-sim",
        featureSchemaVersion: "banking_features_v1.0",
        evaluationSource: "ML",
        explanationStatus: "UNAVAILABLE",
        explanations: null,
        isFallback: false,
        reasonCodes: [],
        indicators: [],
        explanation: "Recovered under active policy",
      }),
    });
    assert.equal(recovered.decision, "DECLINE");
    assert.equal(recovered.policyVersion, policyDuringMl.version + 1);
    assert.equal(recovered.prediction, undefined); // formatted external API exposes riskCategory, not raw prisma prop
    assert.equal(recovered.riskCategory, "SUSPICIOUS");
    assert.equal(recovered.riskClassification, "SUSPECTED");
  });

  it("P3-5: Model performance monitoring strictly uses non-conflicting verified feedback on REALTIME_SCREENING ML assessments & /health/ready distinguishes DB vs ML", async () => {
    const suffix = Date.now();
    const policy = await getActiveRiskPolicy();

    // Check readiness endpoint shape
    const readyRes = await req("/health/ready");
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.data.ready, true);
    assert.equal(readyRes.data.database.code, "READY");
    assert.equal(readyRes.data.database.activePolicyReady, true);
    assert.equal(typeof readyRes.data.ml.reachable, "boolean");
    assert.equal(typeof readyRes.data.ml.degradedMode, "boolean");

    const mv = `perf-model-${suffix}`;
    const createPerfTx = async ({ tag, isSandbox = false, ingestionSource = "REALTIME_SCREENING", evalSource = "ML", classification = "SUSPECTED", prediction = "SUSPICIOUS", decision = "STEP_UP", paymentOutcome = "UNKNOWN", feedbacks = [] }) => {
      const tx = await prisma.transaction.create({
        data: {
          transactionId: `PERF-${tag}-${suffix}`,
          referenceNumber: `REF-PERF-${tag}-${suffix}`,
          senderAccountNumber: `PS-${suffix}`,
          receiverAccountNumber: `PR-${suffix}`,
          amount: new Prisma.Decimal("1000.00"),
          currency: "INR",
          transactionType: "UPI",
          deviceType: "Mobile",
          status: "SCREENED",
          screeningDecision: decision,
          paymentOutcome,
          ingestionSource,
          isSandbox,
          occurredAt: new Date("2026-12-10T11:00:00Z"),
        },
      });
      await prisma.riskAssessment.create({
        data: {
          transactionId: tx.id,
          riskScore: classification === "SUSPECTED" ? 75 : 15,
          prediction,
          riskClassification: classification,
          modelName: evalSource === "ML" ? "banking_fraud_rf" : "deterministic_fallback_rules",
          modelVersion: mv,
          featureSchemaVersion: "banking_features_v1.0",
          policyId: policy.id,
          policyVersion: policy.version,
          evaluationSource: evalSource,
          explanationStatus: "UNAVAILABLE",
          explanation: "Performance metric fixture",
        },
      });
      for (let i = 0; i < feedbacks.length; i += 1) {
        await prisma.fraudFeedback.create({
          data: {
            eventId: `FB-${tag}-${i}-${suffix}`,
            requestHash: `fh-${tag}-${i}-${suffix}`,
            transactionId: tx.id,
            label: feedbacks[i].label,
            reason: "Fixture",
            hasConflict: Boolean(feedbacks[i].hasConflict),
            occurredAt: new Date("2026-12-10T12:00:00Z"),
          },
        });
      }
      return tx;
    };

    // 1) TP: SUSPECTED + CONFIRMED_FRAUD (with duplicate event -> still counted ONCE)
    await createPerfTx({
      tag: "TP",
      feedbacks: [{ label: "CONFIRMED_FRAUD" }, { label: "CONFIRMED_FRAUD" }],
    });
    // 2) FP: SUSPECTED + CONFIRMED_LEGITIMATE
    await createPerfTx({
      tag: "FP",
      decision: "DECLINE",
      feedbacks: [{ label: "CONFIRMED_LEGITIMATE" }],
    });
    // 3) FN: LOW_RISK + CONFIRMED_FRAUD
    await createPerfTx({
      tag: "FN",
      classification: "LOW_RISK",
      prediction: "SAFE",
      decision: "APPROVE",
      feedbacks: [{ label: "CONFIRMED_FRAUD" }],
    });
    // 4) TN: LOW_RISK + CONFIRMED_LEGITIMATE
    await createPerfTx({
      tag: "TN",
      classification: "LOW_RISK",
      prediction: "SAFE",
      decision: "APPROVE",
      feedbacks: [{ label: "CONFIRMED_LEGITIMATE" }],
    });
    // Excluded fixtures: conflicting feedback, inconclusive, fallback, sandbox, settled-without-feedback
    await createPerfTx({
      tag: "CONF",
      feedbacks: [
        { label: "CONFIRMED_FRAUD", hasConflict: true },
        { label: "CONFIRMED_LEGITIMATE", hasConflict: true },
      ],
    });
    await createPerfTx({
      tag: "INC",
      feedbacks: [{ label: "INCONCLUSIVE" }],
    });
    await createPerfTx({
      tag: "FBK",
      evalSource: "RULES_FALLBACK",
      feedbacks: [{ label: "CONFIRMED_FRAUD" }],
    });
    await createPerfTx({
      tag: "SBX",
      isSandbox: true,
      ingestionSource: "SANDBOX_PLAYGROUND",
      feedbacks: [{ label: "CONFIRMED_FRAUD" }],
    });
    await createPerfTx({
      tag: "SETTLED_NO_FB",
      classification: "LOW_RISK",
      prediction: "SAFE",
      decision: "APPROVE",
      paymentOutcome: "SETTLED",
      feedbacks: [],
    });

    const perfRes = await req(`/api/v1/reports/model-performance?modelVersion=${mv}`, {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(perfRes.status, 200);
    const d = perfRes.data.data;

    // Excluded SBX; 8 operational fixtures remain (7 ML + 1 fallback)
    assert.equal(d.totalEligibleAssessments, 8);
    assert.equal(d.mlAssessments, 7);
    assert.equal(d.fallbackAssessments, 1);
    assert.equal(d.verifiedFeedbackCount, 4);
    assert.equal(d.excludedConflictingFeedbackCount, 1);
    assert.equal(d.excludedInconclusiveFeedbackCount, 1);
    assert.deepEqual(
      {
        tp: d.confusionMatrix.truePositives,
        fp: d.confusionMatrix.falsePositives,
        fn: d.confusionMatrix.falseNegatives,
        tn: d.confusionMatrix.trueNegatives,
      },
      { tp: 1, fp: 1, fn: 1, tn: 1 }
    );
    assert.equal(d.modelClassificationMetrics.precision, 50);
    assert.equal(d.modelClassificationMetrics.recall, 50);
    assert.equal(d.modelClassificationMetrics.f1Score, 50);
    assert.equal(d.modelClassificationMetrics.falsePositiveRate, 50);
    assert.equal(d.paymentOutcomes.SETTLED, 1);

    // Non-existent model filter returns undefined metrics & "Insufficient verified feedback"
    const emptyPerf = await req(
      `/api/v1/reports/model-performance?modelVersion=nonexistent-${suffix}`,
      { headers: { Authorization: `Bearer ${analystToken}` } }
    );
    assert.equal(emptyPerf.status, 200);
    assert.equal(emptyPerf.data.data.modelClassificationMetrics.precision, null);
    assert.equal(
      emptyPerf.data.data.modelClassificationMetrics.statusMessage,
      "Insufficient verified feedback"
    );
  });

  it("P3-6: Live /api/v1/screening/evaluate & sandbox evaluate behave consistently with FastAPI readiness (ML online SHAP vs offline fallback)", async () => {
    const suffix = Date.now();
    const readyRes = await req("/health/ready");
    assert.equal(readyRes.status, 200);
    const mlOnline = Boolean(readyRes.data.ml?.ready);

    // Ensure default policy (suspicionThreshold=31, scoreBasedDeclineEnabled=false)
    await activateNewRiskPolicy(
      {
        name: "Default Sandbox Verification-First Policy",
        suspicionThreshold: 31,
        scoreBasedDeclineEnabled: false,
        declineThreshold: 71,
        changeReason: `P3-6 verification ${suffix}`,
      },
      adminUser
    );

    const extPayload = {
      externalTransactionId: `P3-LIVE-EXT-${suffix}`,
      amount: "250000.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: `P3-LIVE-S-${suffix}`,
      receiverToken: `P3-LIVE-R-${suffix}`,
      occurredAt: "2026-12-10T02:00:00Z",
      deviceType: "Mobile",
      context: { isForeignIp: true, locationMismatch: true },
    };

    const extRes = await req("/api/v1/screening/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceApiKey}`,
        "Idempotency-Key": `p3-live-ext-${suffix}`,
      },
      body: extPayload,
    });
    assert.equal(extRes.status, 200);
    assert.equal(extRes.data.data.verifiedFraudLabel, "UNKNOWN");
    assert.equal(extRes.data.data.mlExplanations, undefined);

    if (mlOnline) {
      assert.equal(extRes.data.data.evaluationSource, "ML");
      assert.equal(extRes.data.data.modelName, "banking_fraud_rf");
      assert.equal(extRes.data.data.modelVersion, "banking_fraud_v1.0");
      assert.equal(extRes.data.data.featureSchemaVersion, "banking_features_v1.0");
      assert.equal(extRes.data.data.explanationStatus, "AVAILABLE");
      assert.equal(extRes.data.data.decision, "STEP_UP");
      assert.equal(extRes.data.data.riskClassification, "SUSPECTED");
    } else {
      assert.equal(extRes.data.data.evaluationSource, "RULES_FALLBACK");
      assert.equal(extRes.data.data.isFallback, true);
      assert.equal(extRes.data.data.confidence, null);
    }

    // Sandbox playground DOES return sanitized mlExplanations when ML is online
    const sbxRes = await req("/api/v1/screening/sandbox/evaluate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${adminToken}`,
        "Idempotency-Key": `p3-live-sbx-${suffix}`,
      },
      body: {
        ...extPayload,
        externalTransactionId: `P3-LIVE-SBX-${suffix}`,
      },
    });
    assert.equal(sbxRes.status, 200);
    if (mlOnline) {
      assert.equal(sbxRes.data.data.evaluationSource, "ML");
      assert.equal(sbxRes.data.data.mlExplanations?.method, "TREESHAP");
      assert.equal(Array.isArray(sbxRes.data.data.mlExplanations?.topContributors), true);
    }
  });

  it("P3-A01 & P3-A02: Conservative fallback floor, no unconditional score>=71 decline, and exact decision precedence (cases A-J & critical boundaries)", async () => {
    const defaultPol = {
      suspicionThreshold: 31,
      scoreBasedDeclineEnabled: false,
      declineThreshold: 71,
    };

    // Case A: Fallback score 75, no critical safeguard, score-based decline disabled -> STEP_UP
    const caseA = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 75, riskScore: 75, isFallback: true, criticalRuleTriggered: false, reasonCodes: [] },
      policy: defaultPol,
    });
    assert.equal(caseA.decision, "STEP_UP");
    assert.equal(caseA.riskClassification, "SUSPECTED");
    assert.equal(caseA.prediction, "SUSPICIOUS");

    // Case B: Fallback score 75, no critical safeguard, decline enabled at 90 -> STEP_UP
    const caseB = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 75, riskScore: 75, isFallback: true, criticalRuleTriggered: false, reasonCodes: [] },
      policy: { suspicionThreshold: 31, scoreBasedDeclineEnabled: true, declineThreshold: 90 },
    });
    assert.equal(caseB.decision, "STEP_UP");

    // Case C: Fallback score 75, no critical safeguard, decline enabled at 71 -> DECLINE
    const caseC = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 75, riskScore: 75, isFallback: true, criticalRuleTriggered: false, reasonCodes: [] },
      policy: { suspicionThreshold: 31, scoreBasedDeclineEnabled: true, declineThreshold: 71 },
    });
    assert.equal(caseC.decision, "DECLINE");
    assert.equal(caseC.prediction, "SUSPICIOUS");
    assert.equal(caseC.verifiedFraudLabel, "UNKNOWN");

    // Case D: Fallback score 35, suspicionThreshold 60 -> STEP_UP (preserves score 35 without inflation)
    const fallback35 = scoreWithFallbackRules(
      {
        amount: 150000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        amountSumLastHour: 0,
        isNewBeneficiary: 0,
        deviceType: "Mobile",
        isForeignIp: 0,
        locationMismatch: 0,
      },
      { policy: { suspicionThreshold: 60, scoreBasedDeclineEnabled: false, declineThreshold: null } }
    );
    assert.equal(fallback35.riskScore, 35);
    assert.equal(fallback35.decision, "STEP_UP");
    assert.ok(fallback35.policyReasonCodes.includes("CONSERVATIVE_FALLBACK_STEP_UP_FLOOR"));

    // Case E: Fallback score 20, suspicionThreshold 15 -> STEP_UP
    const caseE = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 20, riskScore: 20, isFallback: true, criticalRuleTriggered: false, reasonCodes: [] },
      policy: { suspicionThreshold: 15, scoreBasedDeclineEnabled: false, declineThreshold: null },
    });
    assert.equal(caseE.decision, "STEP_UP");

    // Case F: Fallback score 20, suspicionThreshold 60, complete supported risk context -> APPROVE
    const caseF = scoreWithFallbackRules(
      {
        amount: 5000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        amountSumLastHour: 0,
        isNewBeneficiary: 0,
        deviceType: "Mobile",
        isForeignIp: 0,
        locationMismatch: 0,
      },
      { policy: { suspicionThreshold: 60, scoreBasedDeclineEnabled: false, declineThreshold: null } }
    );
    assert.equal(caseF.riskScore, 5);
    assert.equal(caseF.decision, "APPROVE");
    assert.equal(caseF.riskClassification, "LOW_RISK");

    // Case G: Critical fallback condition triggered, score-based decline disabled -> DECLINE
    const caseG = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 55, riskScore: 55, isFallback: true, criticalRuleTriggered: true, reasonCodes: ["CRITICAL_AMOUNT"] },
      policy: defaultPol,
    });
    assert.equal(caseG.decision, "DECLINE");
    assert.ok(caseG.policyReasonCodes.includes("CRITICAL_FALLBACK_SAFEGUARD"));

    // Case H: Successful ML score 95, score-based decline disabled -> STEP_UP
    const caseH = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 95, riskScore: 95, isFallback: false, reasonCodes: [] },
      policy: defaultPol,
    });
    assert.equal(caseH.decision, "STEP_UP");

    // Case I: Successful ML score 95, score-based decline enabled at 90 -> DECLINE
    const caseI = evaluateHybridRiskDecision({
      scoreInfo: { rawRiskScore: 95, riskScore: 95, isFallback: false, reasonCodes: [] },
      policy: { suspicionThreshold: 31, scoreBasedDeclineEnabled: true, declineThreshold: 90 },
    });
    assert.equal(caseI.decision, "DECLINE");

    // Case J: Unsupported category or missing context, suspicionThreshold 90 and no critical safeguard -> STEP_UP
    const caseJ = scoreWithFallbackRules(
      {
        amount: 2000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        amountSumLastHour: 0,
        isNewBeneficiary: 0,
        deviceType: "Desktop",
        isForeignIp: 0,
        locationMismatch: 0,
      },
      {
        unsupportedCategoryFields: ["deviceType"],
        policy: { suspicionThreshold: 90, scoreBasedDeclineEnabled: false, declineThreshold: null },
      }
    );
    assert.equal(caseJ.decision, "STEP_UP");

    // Exact boundaries for the 3 deterministic critical safeguards (unconditional score >= 71 removed)
    // Score > 71 without any of the 3 safeguards stays STEP_UP under verification-first default:
    const highScoreNoCritical = scoreWithFallbackRules({
      amount: 150000, // +30
      velocityLastHour: 3, // +25
      hour: 3, // +25 (amount > 20k)
      isNewBeneficiary: 0,
      deviceType: "Mobile",
      isForeignIp: 0,
      locationMismatch: 1, // +20 -> score 100, NO critical rule
    });
    assert.equal(highScoreNoCritical.riskScore, 100);
    assert.equal(highScoreNoCritical.criticalRuleTriggered, false);
    assert.equal(highScoreNoCritical.decision, "STEP_UP");

    // 1) amount boundary: 499999.99 vs 500000
    assert.equal(
      scoreWithFallbackRules({
        amount: 499999.99,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        isNewBeneficiary: 0,
        isForeignIp: 0,
        locationMismatch: 0,
      }).criticalRuleTriggered,
      false
    );
    assert.equal(
      scoreWithFallbackRules({
        amount: 500000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        isNewBeneficiary: 0,
        isForeignIp: 0,
        locationMismatch: 0,
      }).decision,
      "DECLINE"
    );

    // 2) velocityLastHour boundary: 4 vs 5
    assert.equal(
      scoreWithFallbackRules({
        amount: 1000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 4,
        isNewBeneficiary: 0,
        isForeignIp: 0,
        locationMismatch: 0,
      }).criticalRuleTriggered,
      false
    );
    assert.equal(
      scoreWithFallbackRules({
        amount: 1000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 5,
        isNewBeneficiary: 0,
        isForeignIp: 0,
        locationMismatch: 0,
      }).decision,
      "DECLINE"
    );

    // 3) isForeignIp && isNewBeneficiary && amount > 50000 boundary: 50000 vs 50000.01
    assert.equal(
      scoreWithFallbackRules({
        amount: 50000,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        isNewBeneficiary: 1,
        isForeignIp: 1,
        locationMismatch: 0,
      }).criticalRuleTriggered,
      false
    );
    assert.equal(
      scoreWithFallbackRules({
        amount: 50000.01,
        transactionType: "UPI",
        hour: 12,
        velocityLastHour: 0,
        isNewBeneficiary: 1,
        isForeignIp: 1,
        locationMismatch: 0,
      }).decision,
      "DECLINE"
    );
  });

  it("P3-A03: External responses strip SHAP diagnostics across fresh requests, same-key replays, secondary key replays, and legacy cached bodies", async () => {
    const suffix = Date.now();
    await activateNewRiskPolicy(
      {
        name: "Default Sandbox Verification-First Policy",
        suspicionThreshold: 31,
        scoreBasedDeclineEnabled: false,
        declineThreshold: 71,
        changeReason: `P3-A03 check ${suffix}`,
      },
      adminUser
    );

    const mockMl = http.createServer((req, res) => {
      if (req.url === "/predict") {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
          const parsed = JSON.parse(raw);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              success: true,
              riskScore: 68,
              rawRiskScore: 68.12,
              fraudProbability: 0.6812,
              modelName: "banking_fraud_rf",
              modelVersion: "banking_fraud_v1.0",
              featureSchemaVersion: "banking_features_v1.0",
              evaluationSource: "ML",
              explanationStatus: "AVAILABLE",
              explanations: {
                method: "TREESHAP",
                outputScale: "PROBABILITY_CONTRIBUTION_RELATIVE_TO_BASELINE",
                baseValue: 0.500074,
                reconstructedProbability: 0.6812,
                reconstructionError: 0.0,
                latencyMs: 2.0,
                topContributors: [
                  {
                    feature: "amount",
                    value: parsed.amount,
                    contribution: 0.181126,
                    scorePointsContribution: 18.11,
                    direction: "INCREASES_RISK",
                  },
                ],
              },
              evaluationMetadata: {
                adapterId: "banking_rf_v1",
                calibratedProbability: false,
                featureOrdering: [
                  "amount",
                  "transactionType",
                  "hour",
                  "velocityLastHour",
                  "amountSumLastHour",
                  "isNewBeneficiary",
                  "deviceType",
                  "isForeignIp",
                  "locationMismatch",
                ],
              },
              calibratedProbability: false,
            })
          );
        });
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise((r) => mockMl.listen(0, "127.0.0.1", r));

    try {
      const mlUrl = `http://127.0.0.1:${mockMl.address().port}`;
      const extBody = {
        externalTransactionId: `P3-A03-EXT-${suffix}`,
        amount: "250000.00",
        currency: "INR",
        transactionType: "UPI",
        senderToken: `P3-A03-S-${suffix}`,
        receiverToken: `P3-A03-R-${suffix}`,
        occurredAt: "2026-12-10T02:00:00Z",
        deviceType: "Mobile",
        context: { isForeignIp: true, locationMismatch: true },
      };

      const assertNoShapLeak = (data) => {
        assert.equal(data.mlExplanations, undefined);
        assert.equal(data.explanations, undefined);
        assert.equal(data.featuresUsed, undefined);
        assert.equal(data.rawRiskScore, undefined);
        assert.ok(typeof data.explanation === "string" && data.explanation.length > 0);
        assert.equal(data.explanation.includes("Top ML risk drivers"), false);
        assert.equal(data.decisionReason.includes("Top ML risk drivers"), false);
        assert.equal(/\(\+?-?\d+(\.\d+)?\s*pts\)/i.test(data.explanation), false);
        assert.equal(/baseValue/i.test(data.explanation), false);
      };

      const cred = await prisma.apiCredential.findFirst({
        where: { status: "ACTIVE" },
      });

      // 1) Fresh external call through screenTransaction with live ML mock
      const fresh = await screenTransaction(extBody, {
        isSandbox: false,
        idempotencyKey: `a03-key1-${suffix}`,
        serviceCredential: cred,
        evaluateFraudFn: (feats, opts) =>
          evaluateTransactionFraud(feats, { ...opts, mlServiceUrl: mlUrl }),
      });
      assert.equal(fresh.evaluationSource, "ML");
      assertNoShapLeak(fresh);

      // 2) Same-key idempotency replay (inject legacy dirty cached explanation/mlExplanations into DB cache to test legacy cache sanitization)
      const storedRecord = await prisma.idempotencyRecord.findFirst({
        where: { externalTransactionId: extBody.externalTransactionId },
      });
      assert.ok(storedRecord);
      await prisma.idempotencyRecord.update({
        where: { id: storedRecord.id },
        data: {
          responseBody: {
            ...storedRecord.responseBody,
            explanation: "Top ML risk drivers: amount (+18.11 pts)",
            decisionReason: "Top ML risk drivers: amount (+18.11 pts)",
            mlExplanations: { method: "TREESHAP", baseValue: 0.5 },
          },
        },
      });

      const replaySameKey = await screenTransaction(extBody, {
        isSandbox: false,
        idempotencyKey: `a03-key1-${suffix}`,
        serviceCredential: cred,
      });
      assert.equal(replaySameKey.isReplay, true);
      assert.equal(replaySameKey.assessmentId, fresh.assessmentId);
      assert.equal(replaySameKey.riskScore, fresh.riskScore);
      assert.equal(replaySameKey.decision, fresh.decision);
      assertNoShapLeak(replaySameKey);

      // 3) Secondary key replay for same externalTransactionId
      const replaySecondKey = await screenTransaction(extBody, {
        isSandbox: false,
        idempotencyKey: `a03-key2-${suffix}`,
        serviceCredential: cred,
      });
      assert.equal(replaySecondKey.isReplay, true);
      assert.equal(replaySecondKey.assessmentId, fresh.assessmentId);
      assertNoShapLeak(replaySecondKey);

      // 4) Stored DB RiskAssessment retains genuine SHAP for internal UI inspection
      const savedRa = await prisma.riskAssessment.findUnique({
        where: { id: fresh.assessmentId },
      });
      assert.equal(savedRa.mlExplanations?.method, "TREESHAP");

      // 5) Sandbox Playground still receives full internal SHAP explanations
      const sbxRes = await screenTransaction(
        {
          ...extBody,
          externalTransactionId: `SBX-A03-${suffix}`,
        },
        {
          isSandbox: true,
          idempotencyKey: `a03-sbx-${suffix}`,
          adminUser,
          evaluateFraudFn: (feats, opts) =>
            evaluateTransactionFraud(feats, { ...opts, mlServiceUrl: mlUrl }),
        }
      );
      assert.equal(sbxRes.mlExplanations?.method, "TREESHAP");
      assert.ok(Array.isArray(sbxRes.mlExplanations?.topContributors));
    } finally {
      mockMl.close();
    }
  });

  it("P3-A04: F1 score handles TP=0 with non-zero FP/FN, returns null only when denominator is zero, and matches API report", async () => {
    const c1 = computeConfusionMetrics({ tp: 0, fp: 1, fn: 1, tn: 1 });
    assert.equal(c1.precision, 0);
    assert.equal(c1.recall, 0);
    assert.equal(c1.f1Score, 0);

    const c2 = computeConfusionMetrics({ tp: 1, fp: 0, fn: 0, tn: 1 });
    assert.equal(c2.f1Score, 100);

    const c3 = computeConfusionMetrics({ tp: 1, fp: 0, fn: 1, tn: 0 });
    assert.equal(c3.f1Score, 66.67);

    const c4 = computeConfusionMetrics({ tp: 0, fp: 0, fn: 0, tn: 10 });
    assert.equal(c4.f1Score, null);

    const c5 = computeConfusionMetrics({ tp: 0, fp: 0, fn: 0, tn: 0 });
    assert.equal(c5.f1Score, null);

    // End-to-end DB + API check with isolated unique modelVersion containing TP=0, FP=1, FN=1, TN=1
    const mv = `a04_rf_f1_zero_${Date.now()}`;
    const policy = await getActiveRiskPolicy();

    const insertFixture = async (tag, classification, pred, label) => {
      const tx = await prisma.transaction.create({
        data: {
          transactionId: `A04-${tag}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          referenceNumber: `REF-A04-${tag}-${Date.now().toString(36).toUpperCase()}`,
          senderAccountNumber: `A04-S-${Date.now()}`,
          receiverAccountNumber: `A04-R-${Date.now()}`,
          amount: new Prisma.Decimal("1500.00"),
          currency: "INR",
          transactionType: "UPI",
          deviceType: "Mobile",
          status: "SCREENED",
          screeningDecision: classification === "SUSPECTED" ? "STEP_UP" : "APPROVE",
          paymentOutcome: "UNKNOWN",
          ingestionSource: "REALTIME_SCREENING",
          isSandbox: false,
          occurredAt: new Date(),
        },
      });
      await prisma.riskAssessment.create({
        data: {
          transactionId: tx.id,
          riskScore: classification === "SUSPECTED" ? 45 : 15,
          prediction: pred,
          riskClassification: classification,
          modelName: "banking_fraud_rf",
          modelVersion: mv,
          featureSchemaVersion: "banking_features_v1.0",
          policyId: policy.id,
          policyVersion: policy.version,
          evaluationSource: "ML",
          explanationStatus: "UNAVAILABLE",
          explanation: "A04 fixture",
        },
      });
      await prisma.fraudFeedback.create({
        data: {
          eventId: `fb-a04-${tag}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          transactionId: tx.id,
          label,
          reason: "A04 ground truth",
          occurredAt: new Date(),
          requestHash: `h-${tag}-${Date.now()}-${Math.random()}`,
        },
      });
    };

    await insertFixture("FP", "SUSPECTED", "SUSPICIOUS", "CONFIRMED_LEGITIMATE");
    await insertFixture("FN", "LOW_RISK", "SAFE", "CONFIRMED_FRAUD");
    await insertFixture("TN", "LOW_RISK", "SAFE", "CONFIRMED_LEGITIMATE");

    const repRes = await req(`/api/v1/reports/model-performance?modelVersion=${encodeURIComponent(mv)}`, {
      headers: { Authorization: `Bearer ${analystToken}` },
    });
    assert.equal(repRes.status, 200);
    const metrics = repRes.data.data.modelClassificationMetrics;
    assert.equal(metrics.precision, 0);
    assert.equal(metrics.recall, 0);
    assert.equal(metrics.f1Score, 0);
    assert.equal(repRes.data.data.byVersion[0].modelClassificationMetrics.f1Score, 0);
  });

  it("P3-A05 & P3-A06: Enforces ML contract compatibility and complete timeout protection including delayed response body", async () => {
    const validBasePayload = {
      success: true,
      riskScore: 42,
      rawRiskScore: 42.15,
      fraudProbability: 0.4215,
      modelName: "banking_fraud_rf",
      modelVersion: "banking_fraud_v1.0",
      featureSchemaVersion: "banking_features_v1.0",
      evaluationSource: "ML",
      explanationStatus: "FAILED",
      explanations: null,
      evaluationMetadata: {
        adapterId: "banking_rf_v1",
        featureOrdering: [
          "amount",
          "transactionType",
          "hour",
          "velocityLastHour",
          "amountSumLastHour",
          "isNewBeneficiary",
          "deviceType",
          "isForeignIp",
          "locationMismatch",
        ],
      },
    };

    let mode = "valid_no_shap";
    const mockServer = http.createServer((req, res) => {
      if (req.url === "/health/ready") {
        if (mode === "health_bad_schema") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ready: true, modelName: "banking_fraud_rf", modelVersion: "v1", featureSchemaVersion: "banking_features_v9.9" }));
        } else if (mode === "health_missing_schema") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ready: true, modelName: "banking_fraud_rf", modelVersion: "v1" }));
        } else if (mode === "health_delayed_body") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.write('{"ready":');
          setTimeout(() => {
            if (!res.writableEnded) res.end('true,"modelName":"a","modelVersion":"b","featureSchemaVersion":"banking_features_v1.0"}');
          }, 250);
        } else {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ready: true, modelName: "banking_fraud_rf", modelVersion: "banking_fraud_v1.0", featureSchemaVersion: "banking_features_v1.0", explanationAvailable: true }));
        }
        return;
      }

      if (req.url === "/predict") {
        req.resume();
        req.on("end", () => {
          if (mode === "valid_no_shap") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(validBasePayload));
          } else if (mode === "bad_schema") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ...validBasePayload, featureSchemaVersion: "banking_features_v2.0" }));
          } else if (mode === "inconsistent_prob") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ...validBasePayload, fraudProbability: 0.99 }));
          } else if (mode === "delayed_body") {
            // Sends headers immediately, stalls response body past 60ms timeout
            res.writeHead(200, { "Content-Type": "application/json" });
            res.write('{"success":true,');
            setTimeout(() => {
              if (!res.writableEnded) res.end('"late":true}');
            }, 250);
          } else if (mode === "delayed_headers") {
            setTimeout(() => {
              if (!res.writableEnded) {
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify(validBasePayload));
              }
            }, 250);
          } else if (mode === "invalid_json") {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end("{not-valid-json");
          }
        });
      }
    });
    await new Promise((r) => mockServer.listen(0, "127.0.0.1", r));

    const feats = {
      amount: 1500,
      transactionType: "UPI",
      hour: 13,
      velocityLastHour: 0,
      amountSumLastHour: 0,
      isNewBeneficiary: 0,
      deviceType: "Mobile",
      isForeignIp: 0,
      locationMismatch: 0,
    };

    try {
      const mlUrl = `http://127.0.0.1:${mockServer.address().port}`;

      assert.ok(SUPPORTED_ML_FEATURE_SCHEMA_VERSIONS.has("banking_features_v1.0"));

      // Valid inference even when SHAP explanation FAILED
      mode = "valid_no_shap";
      const ok = await evaluateTransactionFraud(feats, { mlServiceUrl: mlUrl, allowFallback: false });
      assert.equal(ok.evaluationSource, "ML");
      assert.equal(ok.explanationStatus, "FAILED");
      assert.equal(ok.riskScore, 42);

      // Incompatible featureSchemaVersion triggers fallback (or 503 if disabled)
      mode = "bad_schema";
      const badSchemaFallback = await evaluateTransactionFraud(feats, { mlServiceUrl: mlUrl, allowFallback: true });
      assert.equal(badSchemaFallback.evaluationSource, "RULES_FALLBACK");
      assert.ok(badSchemaFallback.reasonCodes.includes("ML_INCOMPATIBLE_CONTRACT"));

      // Inconsistent fraudProbability vs rawRiskScore rejected cleanly
      mode = "inconsistent_prob";
      const badProbFallback = await evaluateTransactionFraud(feats, { mlServiceUrl: mlUrl, allowFallback: true });
      assert.equal(badProbFallback.evaluationSource, "RULES_FALLBACK");

      // Delayed body after immediate 200 headers must trigger full timeout!
      mode = "delayed_body";
      const delayedBodyFallback = await evaluateTransactionFraud(feats, {
        mlServiceUrl: mlUrl,
        allowFallback: true,
        mlRequestTimeoutMs: 60,
      });
      assert.equal(delayedBodyFallback.evaluationSource, "RULES_FALLBACK");
      assert.ok(delayedBodyFallback.reasonCodes.includes("ML_TIMEOUT"));

      // Delayed headers must trigger full timeout
      mode = "delayed_headers";
      const delayedHdrFallback = await evaluateTransactionFraud(feats, {
        mlServiceUrl: mlUrl,
        allowFallback: true,
        mlRequestTimeoutMs: 60,
      });
      assert.equal(delayedHdrFallback.evaluationSource, "RULES_FALLBACK");
      assert.ok(delayedHdrFallback.reasonCodes.includes("ML_TIMEOUT"));

      // Invalid JSON
      mode = "invalid_json";
      const invalidJson = await evaluateTransactionFraud(feats, { mlServiceUrl: mlUrl, allowFallback: true });
      assert.equal(invalidJson.evaluationSource, "RULES_FALLBACK");

      // Readiness check rejects missing/incompatible schema & respects body timeout
      mode = "health_missing_schema";
      const missingH = await checkMlServiceHealth(mlUrl);
      assert.equal(missingH.ready, false);
      assert.equal(missingH.status, "incompatible_schema");

      mode = "health_bad_schema";
      const badH = await checkMlServiceHealth(mlUrl);
      assert.equal(badH.ready, false);

      mode = "health_delayed_body";
      const timeoutH = await checkMlServiceHealth(mlUrl, { timeoutMs: 60 });
      assert.equal(timeoutH.ready, false);
      assert.equal(timeoutH.status, "timeout");
    } finally {
      mockServer.close();
    }
  });

  it("P3-A08: Supports activating policy with suspicionThreshold=80 and 100 when scoreBasedDeclineEnabled=false and declineThreshold=null", async () => {
    const res80 = await req("/api/v1/policies/active", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "Relaxed Verification Policy 80",
        suspicionThreshold: 80,
        scoreBasedDeclineEnabled: false,
        declineThreshold: null,
        changeReason: "Verify disabled decline with null threshold at 80",
      },
    });
    assert.equal(res80.status, 201);
    assert.equal(res80.data.data.suspicionThreshold, 80);
    assert.equal(res80.data.data.scoreBasedDeclineEnabled, false);
    assert.equal(res80.data.data.declineThreshold, null);

    const res100 = await req("/api/v1/policies/active", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "Max Suspicion Threshold Policy 100",
        suspicionThreshold: 100,
        scoreBasedDeclineEnabled: false,
        declineThreshold: null,
        changeReason: "Verify suspicionThreshold=100 with disabled decline",
      },
    });
    assert.equal(res100.status, 201);
    assert.equal(res100.data.data.suspicionThreshold, 100);
    assert.equal(res100.data.data.declineThreshold, null);

    // Restore clean default verification-first policy at end of test
    const restoreDefault = await req("/api/v1/policies/active", {
      method: "PUT",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        name: "Default Sandbox Verification-First Policy",
        suspicionThreshold: 31,
        scoreBasedDeclineEnabled: false,
        declineThreshold: 71,
        changeReason: "Restore clean default verification-first policy after P3-A08 test",
      },
    });
    assert.equal(restoreDefault.status, 201);
  });
});
