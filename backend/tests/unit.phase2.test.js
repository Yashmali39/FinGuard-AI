import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// Ensure required non-DB env defaults exist when running unit tests standalone
process.env.JWT_SECRET = process.env.JWT_SECRET || "unit-test-jwt-secret-placeholder-123456";
process.env.DATABASE_URL =
  process.env.DATABASE_URL || "postgresql://user:pass@localhost:5432/fin_guard_ai_dev";
process.env.DEFAULT_ADMIN_EMAIL = process.env.DEFAULT_ADMIN_EMAIL || "admin@finguard.ai";
process.env.DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD || "Admin@123";
process.env.API_KEY_PEPPER =
  process.env.API_KEY_PEPPER || "unit-test-pepper-at-least-32-characters-long-1234";

import {
  generateApiCredentialSecret,
  parseApiKeyFormat,
  hashApiKey,
  verifyApiKeyDigest,
} from "../src/utils/crypto.js";
import { hashCanonicalPayload } from "../src/utils/canonicalJson.js";
import { generateCaseNumber } from "../src/utils/caseNumber.js";
import { redactSensitiveString, sanitizeForLogging } from "../src/utils/sanitizer.js";
import {
  externalScreeningSchema,
  validateIdempotencyHeader,
} from "../src/modules/screening/screening.validation.js";
import {
  bankConfigUpsertSchema,
  createCredentialSchema,
} from "../src/modules/integration/integration.validation.js";
import {
  paymentOutcomeSchema,
  fraudFeedbackSchema,
  createTransactionSchema,
} from "../src/modules/transaction/transaction.validation.js";
import { deriveHourInTimezone } from "../src/modules/screening/screening.service.js";
import {
  scoreWithFallbackRules,
  evaluateTransactionFraud,
} from "../src/modules/fraud/fraud.service.js";
import { assertSafeTestEnvironment } from "./helpers/testDbGuard.js";
import app from "../src/app.js";

describe("Phase 2 Unit & Security Verification (No DB Required)", () => {
  it("1. Generates high-entropy API keys and verifies HMAC-SHA256 digests in constant time", () => {
    const generated = generateApiCredentialSecret();
    assert.match(generated.rawKey, /^fg_test_[0-9a-f]{8}_[0-9a-f]{64}$/);
    assert.equal(generated.keyHash.length, 64);

    const parsed = parseApiKeyFormat(generated.rawKey);
    assert.ok(parsed);
    assert.equal(parsed.keyPrefix, generated.keyPrefix);
    assert.equal(verifyApiKeyDigest(generated.rawKey, generated.keyHash), true);
    const tamperedLast = generated.rawKey.endsWith("0") ? "1" : "0";
    assert.equal(
      verifyApiKeyDigest(`${generated.rawKey.slice(0, -1)}${tamperedLast}`, generated.keyHash),
      false
    );
    assert.equal(parseApiKeyFormat("fg_test_bad_format"), null);
  });

  it("2. Requires explicitly configured API_KEY_PEPPER without silent fallback", () => {
    const original = process.env.API_KEY_PEPPER;
    process.env.API_KEY_PEPPER = "too-short";
    assert.throws(() => hashApiKey("fg_test_12345678_" + "a".repeat(64)), /API_KEY_PEPPER/);
    process.env.API_KEY_PEPPER = original;
  });

  it("3. Canonical payload hashing ignores key ordering and detects value mutations", () => {
    const a = hashCanonicalPayload({ b: 2, a: 1, nested: { z: true, y: "x" } });
    const b = hashCanonicalPayload({ a: 1, nested: { y: "x", z: true }, b: 2 });
    const c = hashCanonicalPayload({ a: 1, nested: { y: "changed", z: true }, b: 2 });
    assert.equal(a, b);
    assert.notEqual(a, c);
  });

  it("4. Case numbers are collision-resistant UUID identifiers", () => {
    const set = new Set(Array.from({ length: 500 }, () => generateCaseNumber()));
    assert.equal(set.size, 500);
    for (const num of set) {
      assert.match(num, /^CASE-[0-9A-F-]{36}$/);
    }
  });

  it("5. Sensitive data redaction strips API keys, Bearer tokens, passwords, and OTPs", () => {
    const rawKey = "fg_test_abcdef12_" + "9".repeat(64);
    const text = `Authorization: Bearer ${rawKey} failed`;
    const redacted = redactSensitiveString(text);
    assert.equal(redacted.includes(rawKey), false);

    const obj = sanitizeForLogging({
      authorization: `Bearer ${rawKey}`,
      password: "Password@123",
      otp: "123456",
      safeField: "ok",
    });
    assert.equal(obj.authorization, "[REDACTED]");
    assert.equal(obj.password, "[REDACTED]");
    assert.equal(obj.otp, "[REDACTED]");
    assert.equal(obj.safeField, "ok");
  });

  it("6. Screening validation enforces INR, positive decimals, SBX- reservation, and prohibits paymentOutcome", () => {
    const valid = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-TXN-1001",
      amount: "1250.50",
      currency: "INR",
      transactionType: "UPI",
      senderToken: "CUST-1",
      receiverToken: "BENEF-2",
      occurredAt: "2026-12-08T16:00:00Z",
      deviceType: "Mobile",
    });
    assert.equal(valid.success, true);
    assert.equal(valid.data.amount, "1250.50");

    const withOutcome = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-TXN-1002",
      amount: 100,
      currency: "INR",
      transactionType: "UPI",
      senderToken: "CUST-1",
      receiverToken: "BENEF-2",
      occurredAt: "2026-12-08T16:00:00Z",
      deviceType: "Mobile",
      paymentOutcome: "SETTLED",
    });
    assert.equal(withOutcome.success, false);

    const nonInr = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-TXN-1003",
      amount: 100,
      currency: "USD",
      transactionType: "CARD",
      senderToken: "CUST-1",
      receiverToken: "BENEF-2",
      occurredAt: "2026-12-08T16:00:00Z",
      deviceType: "Desktop",
    });
    assert.equal(nonInr.success, false);

    const reservedSbx = externalScreeningSchema.safeParse({
      externalTransactionId: "SBX-1004",
      amount: 100,
      currency: "INR",
      transactionType: "UPI",
      senderToken: "CUST-1",
      receiverToken: "BENEF-2",
      occurredAt: "2026-12-08T16:00:00Z",
      deviceType: "Mobile",
    });
    assert.equal(reservedSbx.success, false);

    assert.equal(validateIdempotencyHeader("idem-key-1001"), "idem-key-1001");
    assert.equal(validateIdempotencyHeader("bad key with spaces"), null);
  });

  it("7. BankConfig, Credential, Outcome, Feedback, and Historical schemas enforce strict controls", () => {
    const prodAttempt = bankConfigUpsertSchema.safeParse({
      bankName: "Bank A",
      bankCode: "BANKA",
      technicalContactName: "Eng",
      technicalContactEmail: "eng@banka.example",
      environment: "PRODUCTION",
    });
    assert.equal(prodAttempt.success, false);

    const embeddedCredsUrl = bankConfigUpsertSchema.safeParse({
      bankName: "Bank A",
      bankCode: "BANKA",
      technicalContactName: "Eng",
      technicalContactEmail: "eng@banka.example",
      notificationEndpoint: "https://user:secret@webhook.banka.example/hook",
    });
    assert.equal(embeddedCredsUrl.success, false);

    const validCred = createCredentialSchema.safeParse({
      name: "UPI Service",
      scopes: ["SCREENING_WRITE"],
      expiresInDays: 30,
    });
    assert.equal(validCred.success, true);

    const invalidOutcome = paymentOutcomeSchema.safeParse({
      eventId: "EVT-1",
      externalTransactionId: "BANK-1",
      paymentOutcome: "UNKNOWN",
      occurredAt: "2026-12-08T16:00:00Z",
    });
    assert.equal(invalidOutcome.success, false);

    const validFeedback = fraudFeedbackSchema.safeParse({
      eventId: "FB-1",
      externalTransactionId: "BANK-1",
      label: "CONFIRMED_FRAUD",
      reason: "Confirmed by customer dispute",
      occurredAt: "2026-12-08T16:00:00Z",
    });
    assert.equal(validFeedback.success, true);

    const historicalDefaults = createTransactionSchema.parse({
      transactionId: "HIST-1",
      referenceNumber: "REF-H1",
      senderAccountNumber: "ACC-1",
      receiverAccountNumber: "ACC-2",
      amount: 500,
      transactionType: "NEFT",
    });
    // F06: Must not fabricate Mumbai/Maharashtra/India/Mobile defaults
    assert.equal(historicalDefaults.city, undefined);
    assert.equal(historicalDefaults.country, undefined);
    assert.equal(historicalDefaults.deviceType, undefined);
  });

  it("8. Derives ML hour deterministically in configured timezone regardless of host locale", () => {
    // 2026-12-08T18:30:00Z is 00:00 in Asia/Kolkata (+05:30)
    assert.equal(deriveHourInTimezone(new Date("2026-12-08T18:30:00Z"), "Asia/Kolkata"), 0);
    // 2026-12-08T10:15:00Z is 15:45 -> hour 15 in Asia/Kolkata
    assert.equal(deriveHourInTimezone(new Date("2026-12-08T10:15:00Z"), "Asia/Kolkata"), 15);
  });

  it("9. Fallback rules and ML bridge handle offline & malformed ML responses safely", async () => {
    const scored = scoreWithFallbackRules({
      amount: 600000,
      velocityLastHour: 6,
      hour: 3,
      isNewBeneficiary: 1,
      isForeignIp: 1,
      locationMismatch: 1,
    });
    assert.equal(scored.decision, "DECLINE");
    assert.equal(scored.evaluationSource, "RULES_FALLBACK");
    assert.equal(scored.isFallback, true);
    assert.equal(scored.confidence, null);
    assert.equal(scored.confidenceAvailable, false);

    // P2-F05: Missing risk indicators trigger conservative degraded rules without fabricating 0s
    const missingCtx = await evaluateTransactionFraud(
      {
        amount: 1000,
        transactionType: "UPI",
        hour: 14,
        velocityLastHour: 0,
        isNewBeneficiary: 0,
        isForeignIp: null,
        locationMismatch: null,
      },
      { allowFallback: true, mlServiceUrl: "http://127.0.0.1:1" }
    );
    assert.equal(missingCtx.evaluationSource, "CONSERVATIVE_DEGRADED_RULES");
    assert.equal(missingCtx.decision, "STEP_UP");
    assert.equal(missingCtx.confidence, null);
    assert.deepEqual(missingCtx.unknownRiskIndicators, ["isForeignIp", "locationMismatch"]);

    // Deterministic offline test regardless of whether port 5001 ML service is running
    await assert.rejects(
      () =>
        evaluateTransactionFraud(
          {
            amount: 1500,
            transactionType: "UPI",
            deviceType: "Mobile",
            hour: 12,
            isForeignIp: 0,
            locationMismatch: 0,
          },
          { allowFallback: false, mlServiceUrl: "http://127.0.0.1:1" }
        ),
      /unavailable/i
    );

    // Malformed ML server response must engage fallback safely rather than crashing
    const badMlServer = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: true, riskScore: "bad" }));
    });
    await new Promise((resolve) => badMlServer.listen(0, "127.0.0.1", resolve));
    try {
      const badPort = badMlServer.address().port;
      const fallbackResult = await evaluateTransactionFraud(
        {
          amount: 1500,
          transactionType: "UPI",
          deviceType: "Mobile",
          hour: 12,
          velocityLastHour: 0,
          isNewBeneficiary: 0,
          isForeignIp: 0,
          locationMismatch: 0,
        },
        { allowFallback: true, mlServiceUrl: `http://127.0.0.1:${badPort}` }
      );
      assert.equal(fallbackResult.isFallback, true);
      assert.equal(fallbackResult.evaluationSource, "RULES_FALLBACK");
      assert.equal(fallbackResult.confidence, null);
    } finally {
      badMlServer.close();
    }
  });

  it("10. Test database guard rejects missing TEST_DATABASE_URL, dev, and Phase 1/2 DBs while permitting fin_guard_ai_phase3_test", () => {
    const prevTestUrl = process.env.TEST_DATABASE_URL;
    const prevPhase3Url = process.env.PHASE3_TEST_DATABASE_URL;
    delete process.env.TEST_DATABASE_URL;
    delete process.env.PHASE3_TEST_DATABASE_URL;
    assert.throws(() => assertSafeTestEnvironment(), /TEST_DATABASE_URL is required/);

    process.env.TEST_DATABASE_URL = "postgresql://yashravindramali@127.0.0.1:5432/fin_guard_ai_dev";
    assert.throws(() => assertSafeTestEnvironment(), /Unsafe test database target/);

    process.env.TEST_DATABASE_URL =
      "postgresql://yashravindramali@127.0.0.1:5432/fin_guard_ai_phase2_test";
    assert.throws(() => assertSafeTestEnvironment(), /Unsafe test database target/);

    process.env.TEST_DATABASE_URL =
      "postgresql://yashravindramali@127.0.0.1:5432/fin_guard_ai_phase3_test";
    assert.equal(assertSafeTestEnvironment(), "fin_guard_ai_phase3_test");

    if (prevTestUrl === undefined) delete process.env.TEST_DATABASE_URL;
    else process.env.TEST_DATABASE_URL = prevTestUrl;
    if (prevPhase3Url === undefined) delete process.env.PHASE3_TEST_DATABASE_URL;
    else process.env.PHASE3_TEST_DATABASE_URL = prevPhase3Url;
  });

  it("11. Strict CORS rejects unrecognized browser origins and allows configured origins & non-browser callers", async () => {
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    try {
      const badOriginRes = await fetch(`http://127.0.0.1:${port}/`, {
        headers: { Origin: "https://evil-phishing.example" },
      });
      assert.equal(badOriginRes.status, 403);
      const badData = await badOriginRes.json();
      assert.equal(badData.errorCode, "CORS_ORIGIN_DENIED");

      const allowedOriginRes = await fetch(`http://127.0.0.1:${port}/`, {
        headers: { Origin: "http://localhost:5173" },
      });
      assert.equal(allowedOriginRes.status, 200);
      assert.equal(
        allowedOriginRes.headers.get("access-control-allow-origin"),
        "http://localhost:5173"
      );

      const noOriginRes = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(noOriginRes.status, 200);
    } finally {
      server.close();
    }
  });

  it("12. Strict timestamp validation requires timezone offset, rejects calendar rollovers, and normalizes to UTC", () => {
    const missingTz = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-TS-1",
      amount: "100.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: "S1",
      receiverToken: "R1",
      occurredAt: "2026-12-08T10:00:00",
      deviceType: "Mobile",
    });
    assert.equal(missingTz.success, false);

    const rollover = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-TS-2",
      amount: "100.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: "S1",
      receiverToken: "R1",
      occurredAt: "2026-02-30T10:00:00Z",
      deviceType: "Mobile",
    });
    assert.equal(rollover.success, false);

    const istNormalized = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-TS-3",
      amount: "100.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: "S1",
      receiverToken: "R1",
      occurredAt: "2026-12-08T15:30:00+05:30",
      deviceType: "Mobile",
    });
    assert.equal(istNormalized.success, true);
    assert.equal(istNormalized.data.occurredAt, "2026-12-08T10:00:00.000Z");

    // P2-F05: Caller cannot override server-derived isNewBeneficiary via context
    const overrideAttempt = externalScreeningSchema.safeParse({
      externalTransactionId: "BANK-CTX-1",
      amount: "100.00",
      currency: "INR",
      transactionType: "UPI",
      senderToken: "S1",
      receiverToken: "R1",
      occurredAt: "2026-12-08T10:00:00Z",
      deviceType: "Mobile",
      context: { isNewBeneficiary: false, isForeignIp: false, locationMismatch: false },
    });
    assert.equal(overrideAttempt.success, false);
  });
});
