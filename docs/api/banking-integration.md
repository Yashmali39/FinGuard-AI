# FinGuard AI — Banking Integration API Guide (v1)

## Environment & Scope Constraints

- **Current Environment:** `SANDBOX` (the temporary Random Forest model in `ml/` is trained on synthetic data and is not validated for production financial decisions).
- **Supported Currency (Phase 2):** `INR` only. Non-INR screening requests are rejected with `400 Bad Request` rather than treating foreign currencies as 1:1 with INR.
- **Strict Timestamp Format:** ISO-8601 timestamps **must** include an explicit UTC (`Z`) or numeric timezone offset (`±HH:MM`), e.g. `2026-12-09T10:15:00Z` or `2026-12-09T15:45:00+05:30`. Ambiguous timestamps without timezone offsets and invalid calendar dates are rejected (`400`), and accepted timestamps are normalized to UTC before fingerprinting and persistence.
- **Hour Derivation Policy:** The ML feature `hour` (`0–23`) is derived deterministically on the server from `occurredAt` in `SCREENING_HOUR_TIMEZONE` (default `Asia/Kolkata`).
- **Rate Limiting:** Enforced per credential identity (post-auth) and per IP (pre-auth) within a single Node.js process (`RateLimit-*` standard headers). Exceeding limits returns `429 Too Many Requests`.

---

## Authentication

External banking backend requests must authenticate with a scoped service credential:

```http
Authorization: Bearer fg_test_<8-char-key-id>_<64-char-secret>
```

Human operator JWTs (`POST /api/v1/auth/login`) are **not** accepted on machine-to-machine integration endpoints, and service credentials cannot access human administrative or investigation routes.

---

## 1. Real-Time Transaction Screening

**Endpoint:** `POST /api/v1/screening/evaluate`

**Required Scope:** `SCREENING_WRITE`

**Integration Gate:** Requires `BankConfig.isEnabled === true`

**Required Headers:**
- `Authorization: Bearer <SERVICE_API_KEY>`
- `Idempotency-Key: <unique-stable-request-id>` (4–128 chars `[A-Za-z0-9._:-]`)
- `Content-Type: application/json`

### Request Schema Mapping

| External Field | Required | Persistence / Usage |
| :--- | :--- | :--- |
| `externalTransactionId` | Yes | Stored in `Transaction.transactionId` (cannot start with `SBX-`) |
| `amount` | Yes | Positive decimal (`<= 1,000,000,000`, max 2 decimals) stored as `Prisma.Decimal` |
| `currency` | Default `INR` | Must be `INR` in Phase 2 |
| `transactionType` | Yes | `UPI \| IMPS \| NEFT \| RTGS \| CARD` |
| `senderToken` | Yes | Tokenized sender identifier stored in `Transaction.senderAccountNumber` |
| `receiverToken` | Yes | Tokenized receiver identifier stored in `Transaction.receiverAccountNumber` |
| `occurredAt` | Yes | ISO-8601 timestamp; drives deterministic ML `hour` |
| `deviceType` | Yes | External API accepts `Mobile \| Desktop \| Tablet`. The frozen Phase 3 RF model supports `ATM \| Mobile \| POS \| Web`; external `Desktop`/`Tablet` requests route cleanly through conservative degraded evaluation (`MODEL_FEATURE_UNSUPPORTED_CATEGORY`) without silent remapping or `0` substitution. |
| `deviceId` | No | Stored as `null` when omitted (never fabricated) |
| `ipAddress` | No | Stored as `null` when omitted |
| `location` | No | `{ city?, state?, country? }`; stored as `null` when omitted |
| `context` | No | `{ isForeignIp?: boolean \| null, locationMismatch?: boolean \| null }`. Missing/`null` values are treated as `UNKNOWN` (never `0`) and trigger `CONSERVATIVE_DEGRADED_RULES`. Caller overrides of server-derived features are rejected. |

**Prohibited Fields:** `paymentOutcome`, `password`, `otp`, `cvv`, `cvc`, `cardNumber`, `pan`, `pin`, `balance`, `accountBalance`, `apiSecret`, `settlementStatus`, `context.isNewBeneficiary`.

**Server-Derived Features & Concurrency Policy:** `velocityLastHour` and `amountSumLastHour` are computed server-side using committed `REALTIME_SCREENING` records (attempted screenings, not settled payments) within the inclusive previous 60-minute event-time window `[occurredAt - 60 minutes, occurredAt]`, excluding the current transaction itself. `isNewBeneficiary` checks all eligible prior `REALTIME_SCREENING` sender-recipient history through the transaction event time (`occurredAt`), excluding the current transaction. All server-derived historical queries strictly exclude `LEGACY_PHASE1`, `HISTORICAL_IMPORT`, and `SANDBOX_PLAYGROUND`. Inside a short read-only `REPEATABLE READ` PostgreSQL snapshot, active non-expired `PROCESSING` idempotency leases for distinct transaction IDs from the same `senderToken` are deduplicated and included (while already-committed transactions are excluded from lease aggregates to prevent double-counting) without holding DB locks across ML calls.

**Fallback & Confidence Semantics:** When `RULES_FALLBACK_V1` or `CONSERVATIVE_DEGRADED_V1` is used, `confidence` is `null` (`confidenceAvailable: false`) instead of an uncalibrated rule probability.

**Reconciliation Eligibility:** `POST /api/v1/transactions/outcome` and `POST /api/v1/transactions/feedback` are restricted strictly to `REALTIME_SCREENING` transactions with a persisted `RiskAssessment` (`isSandbox: false`). Historical imports, legacy Phase 1 rows, and sandbox playground records are rejected with `409 Conflict`.

### Example Request

```bash
curl -X POST "http://localhost:3000/api/v1/screening/evaluate" \
  -H "Authorization: Bearer fg_test_a1b2c3d4_<secret>" \
  -H "Idempotency-Key: idem-upi-10001" \
  -H "Content-Type: application/json" \
  -d '{
    "externalTransactionId": "BANK-TXN-10001",
    "amount": "50000.00",
    "currency": "INR",
    "transactionType": "UPI",
    "senderToken": "CUSTOMER-101",
    "receiverToken": "BENEFICIARY-202",
    "occurredAt": "2026-12-09T10:15:00Z",
    "deviceType": "Mobile",
    "location": { "city": "Mumbai", "state": "Maharashtra", "country": "IN" },
    "context": { "isForeignIp": false, "locationMismatch": false }
  }'
```

### Example Response (`200 OK`)

```json
{
  "success": true,
  "message": "Transaction screened successfully",
  "data": {
    "assessmentId": "cm...",
    "externalTransactionId": "BANK-TXN-10001",
    "referenceNumber": "REF-...",
    "status": "UNDER_REVIEW",
    "decision": "STEP_UP",
    "screeningDecision": "STEP_UP",
    "riskClassification": "SUSPECTED",
    "paymentOutcome": "UNKNOWN",
    "verifiedFraudLabel": "UNKNOWN",
    "riskScore": 48,
    "riskCategory": "SUSPICIOUS",
    "calibratedProbability": false,
    "requiresAuth": true,
    "reasonCodes": ["VERIFICATION_FIRST_STEP_UP", "UNUSUAL_AMOUNT"],
    "indicators": [],
    "explanation": "Automated ML risk screening (SUSPECTED -> STEP_UP): Configured risk policy recommends additional customer verification; Transaction amount exceeds typical baseline thresholds.",
    "modelName": "banking_fraud_rf",
    "modelVersion": "banking_fraud_v1.0",
    "featureSchemaVersion": "banking_features_v1.0",
    "policyVersion": 1,
    "evaluationSource": "ML",
    "explanationStatus": "AVAILABLE",
    "isFallback": false,
    "isSandbox": false,
    "isReplay": false,
    "evaluatedAt": "2026-12-09T10:15:01.020Z",
    "processingTimeMs": 48
  }
}
```

### Phase 3 Hybrid Policy & Degraded Behavior

- **Default Verification-First Policy (`v1`):** `suspicionThreshold = 31`, `scoreBasedDeclineEnabled = false`, `declineThreshold = 71` (inactive decline threshold may also be `null`). ML scores `0–30` classify as `LOW_RISK -> APPROVE`, while `31–100` classify as `SUSPECTED -> STEP_UP` (even high scores such as `95/100` recommend verification rather than automatic decline unless an admin enables score-based decline or a critical deterministic fallback safeguard triggers).
- **Conservative Fallback & Degraded Policy:** Deterministic fallback applies `effectiveSuspicionThreshold = Math.min(31, activePolicy.suspicionThreshold)` so relaxing `suspicionThreshold` (e.g. to `60`) never downgrades fallback scores `>= 31` into `APPROVE` (`CONSERVATIVE_FALLBACK_STEP_UP_FLOOR`). Unconditional score-based fallback decline (`>= 71`) has been removed; fallback `DECLINE` requires one of the three critical safeguards (`amount >= 500000`, `velocityLastHour >= 5`, or `isForeignIp === 1 && isNewBeneficiary === 1 && amount > 50000`), an enabled policy `declineThreshold`, or an authoritative banking control. Missing indicators and unsupported categories (`Desktop`, `Tablet`) require at least `STEP_UP`.
- **External vs Internal Explanations:** External banking API responses (`/api/v1/screening/evaluate` and replays) return safe high-level reason codes and human-readable policy explanations only — omitting internal TreeSHAP contribution vectors, point deltas (`pts`), base values, raw feature vectors, and reconstruction diagnostics. Genuine TreeSHAP explanations are restricted to internal administrative endpoints and the Sandbox Playground.
- **Verified Fraud Independence:** Even when `DECLINE` is issued (`scoreBasedDeclineEnabled = true` or critical fallback safeguard), `verifiedFraudLabel` remains `UNKNOWN` and `riskCategory` uses `SUSPICIOUS` rather than claiming confirmed fraud.
- **ML Readiness (`/health/ready`) vs Degraded Fallback:** Database + active `RiskPolicy` readiness are checked independently from Python FastAPI readiness. When FastAPI is unreachable, times out across headers/body, or returns an incompatible `featureSchemaVersion`, FinGuard falls back safely while retaining the three critical deterministic safeguards (`CRITICAL_FALLBACK_SAFEGUARD`).

### Idempotency & Retry Guidance

- **Identical Retry (same `Idempotency-Key` & equivalent payload):** Returns `200 OK` with `isReplay: true` and the original committed assessment without creating duplicate transactions, alerts, or cases.
- **Conflicting Retry (same `Idempotency-Key` with different payload):** Returns `409 Conflict` (`IDEMPOTENCY_PAYLOAD_CONFLICT`).
- **Repeated `externalTransactionId` with different key:** Replays cleanly if payload matches; returns `409 Conflict` if payload differs or if the existing record is a legacy record lacking a request fingerprint.
- **In-Flight Collision / Lease Expiry:** If an identical request is actively in progress beyond the bounded wait window, returns `409 Conflict` with `Retry-After: 1` (`retryable: true`). Abandoned `PROCESSING` leases expire after `IDEMPOTENCY_LEASE_MS` (default 30s) and allow safe takeover without permitting stale attempts to commit.
- **Degraded ML Behavior:** If the Python ML service is unreachable or times out (`ML_REQUEST_TIMEOUT_MS`, default 2s), FinGuard evaluates `RULES_FALLBACK_V1` (`evaluationSource: "RULES_FALLBACK"`, `isFallback: true`). If no valid assessment can be produced, FinGuard returns `503 Service Unavailable`. The integrating banking backend remains responsible for its own contingency policy when FinGuard is unreachable.

---

## 2. Payment Outcome Reconciliation

**Endpoint:** `POST /api/v1/transactions/outcome`

**Required Scope:** `OUTCOME_WRITE`

**Availability:** Remains available even while screening integration is paused (`BankConfig.isEnabled === false`) so previously screened transactions can be reconciled.

### Allowed Transitions

- `UNKNOWN` -> `PENDING | SETTLED | CANCELLED | DECLINED`
- `PENDING` -> `SETTLED | CANCELLED | DECLINED`
- Terminal states (`SETTLED`, `CANCELLED`, `DECLINED`) reject conflicting transitions with `409 Conflict`.
- Stale events (`occurredAt` earlier than the latest recorded `PaymentOutcomeEvent`) return `409 Conflict`.
- Duplicate `eventId` with identical payload replays idempotently (`200 OK`); different payload returns `409 Conflict`.
- If `SETTLED` is reported after FinGuard recommended `DECLINE` (or `DECLINED` after `APPROVE`), FinGuard preserves the actual reported bank outcome and records `discrepancyFlag: true` for investigation.

```bash
curl -X POST "http://localhost:3000/api/v1/transactions/outcome" \
  -H "Authorization: Bearer fg_test_a1b2c3d4_<secret>" \
  -H "Content-Type: application/json" \
  -d '{
    "eventId": "OUTCOME-10001",
    "externalTransactionId": "BANK-TXN-10001",
    "assessmentId": "cm...",
    "paymentOutcome": "SETTLED",
    "occurredAt": "2026-12-09T10:15:06Z"
  }'
```

---

## 3. Verified Fraud Feedback

**Endpoint:** `POST /api/v1/transactions/feedback`

**Required Scope:** `FEEDBACK_WRITE`

**Labels:** `CONFIRMED_FRAUD | CONFIRMED_LEGITIMATE | INCONCLUSIVE`

- Never overwrites the original `RiskAssessment` or `screeningDecision`.
- Duplicate `eventId` with identical payload replays idempotently (`200 OK`); differing payload returns `409 Conflict`.
- **Conflict Policy (`PRESERVE_EVIDENCE_FLAG_CONFLICT`):** If a conflicting label is reported for the same transaction, all `FraudFeedback` evidence rows are preserved and flagged `hasConflict: true` (`adjudicationRequired: true`) for Phase 4 adjudication rather than silently overwriting prior verified labels.

```bash
curl -X POST "http://localhost:3000/api/v1/transactions/feedback" \
  -H "Authorization: Bearer fg_test_a1b2c3d4_<secret>" \
  -H "Content-Type: application/json" \
  -d '{
    "eventId": "FEEDBACK-10001",
    "externalTransactionId": "BANK-TXN-10001",
    "label": "CONFIRMED_FRAUD",
    "reason": "Customer confirmed unauthorized transaction via dispute workflow",
    "occurredAt": "2026-12-09T12:00:00Z"
  }'
```

---

## Backward Compatibility Notes (Phase 1 -> Phase 2)

- `POST /api/v1/screening/evaluate` now requires a scoped service API credential (`SCREENING_WRITE`) and `Idempotency-Key` header instead of a human JWT.
- Internal browser playground screening for `ADMIN` users has moved to `POST /api/v1/screening/sandbox/evaluate` (human JWT, isolated under `isSandbox = true`).
- `POST /api/v1/transactions` and `POST /api/v1/transactions/upload` are strictly historical import endpoints (`ADMIN` / `MANAGER` only) and no longer accept `status`, `screeningDecision`, or `paymentOutcome`.
