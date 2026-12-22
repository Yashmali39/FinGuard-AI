# FinGuard AI — Phase 2 Single-Bank Integration Architecture

## Overview

FinGuard AI is a **self-hosted, single-tenant** fraud detection and risk management platform. Each customer bank operates its own independent deployment (frontend, backend API, PostgreSQL database, and ML inference service) inside its own infrastructure.

FinGuard AI is **not** a banking application:
- It never maintains customer account balances.
- It never authenticates banking customers or generates/verifies banking OTPs.
- It never executes or settles payments.

Multiple internal banking channels (such as a UPI Payment Service, Card Processing Service, Internet Banking Service, and Mobile Banking Service) within the same bank can each hold their own scoped `ApiCredential` while sharing the bank's single `BankConfig` singleton.

## Architecture Diagram

```text
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 Customer Bank Internal Services                     │
  │  (UPI Switch / Card Gateway / Mobile Banking / Internet Banking)    │
  └──────────┬────────────────────────┬──────────────────────┬──────────┘
             │ POST /screening/       │ POST /transactions/  │ POST /transactions/
             │ evaluate               │ outcome              │ feedback
             │ (SCREENING_WRITE +     │ (OUTCOME_WRITE)      │ (FEEDBACK_WRITE)
             │  Idempotency-Key)      │                      │
             ▼                        ▼                      ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │            Service Authentication & Rate Limiting Layer             │
  │  Bearer fg_test_<keyId>_<secret> -> HMAC-SHA256(API_KEY_PEPPER)     │
  │  Single-process rate limiters + BankConfig.isEnabled enforcement    │
  └──────────┬────────────────────────┬──────────────────────┬──────────┘
             ▼                        ▼                      ▼
  ┌─────────────────────────┐  ┌───────────────────┐  ┌─────────────────┐
  │ Lease-Backed PostgreSQL │  │ Outcome State     │  │ Fraud Feedback  │
  │ Idempotency & Screening │  │ Machine (FOR      │  │ Evidence Store  │
  │ Engine                  │  │ UPDATE Row Lock)  │  │ (Conflict Flag) │
  └──────────┬──────────────┘  └─────────┬─────────┘  └────────┬────────┘
             │ HTTP /predict (2s)        │                     │
             ▼                           │                     │
  ┌─────────────────────────┐            │                     │
  │ Existing ML Service     │            │                     │
  │ (or RULES_FALLBACK_V1)  │            │                     │
  └──────────┬──────────────┘            │                     │
             ▼                           ▼                     ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 PostgreSQL (Single-Bank Deployment)                 │
  │  BankConfig (singleton CHECK) · ApiCredential · IdempotencyRecord   │
  │  Transaction · RiskAssessment · Alert · FraudCase · AuditLog        │
  │  PaymentOutcomeEvent · FraudFeedback · IntegrationRequestLog        │
  └─────────────────────────────────────────────────────────────────────┘
                                         ▲
                                         │ Human JWT (ADMIN / MANAGER / ANALYST)
  ┌──────────────────────────────────────┴──────────────────────────────┐
  │               FinGuard AI React Administration & Ops UI             │
  │  Monitoring · Bank Integration · API Credentials · Sandbox          │
  │  Playground · Integration Logs · Audit Logs                         │
  └─────────────────────────────────────────────────────────────────────┘
```

## Key Design Boundaries

1. **Singleton Bank Configuration (`BankConfig`):** Enforced at the PostgreSQL layer via `UNIQUE("singletonKey")` + `CHECK("singletonKey" = 'DEFAULT')`, `CHECK("environment" = 'SANDBOX')`, and `CHECK("notificationDeliveryEnabled" = false)`.
2. **Sandbox vs. Operational Isolation:** Admin playground evaluations (`POST /api/v1/screening/sandbox/evaluate`) use human ADMIN JWT, reserve the `SBX-` transaction prefix, and store `isSandbox = true` so they never contaminate operational velocity calculations, dashboards, alerts, cases, or reports.
3. **Historical Import Isolation:** Manual (`POST /api/v1/transactions`) and CSV (`POST /api/v1/transactions/upload`) imports are stored with `ingestionSource = HISTORICAL_IMPORT`, `status = PENDING`, `screeningDecision = null`, and `paymentOutcome = UNKNOWN`, and cannot forge decisions or settlement outcomes.
4. **Phase 3 Hybrid Extension:** FastAPI ML inference service (`ml/service/`), pluggable `BaseModelAdapter`, versioned feature contracts, TreeSHAP feature attributions, PostgreSQL-backed immutable `RiskPolicy` + `RiskPolicyState` singleton, and `GET /api/v1/reports/model-performance` verified-feedback metrics are active in `SANDBOX` mode. Outbound webhooks and distributed rate limiting remain deferred to Phase 5, and advanced investigation workflows to Phase 4.
