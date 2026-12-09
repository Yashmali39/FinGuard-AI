# FinGuard AI — Enterprise Fraud Detection & Risk Operations Platform

> **Self-hosted, single-tenant AI-powered transaction screening, risk analytics, fraud investigation, and secure banking integration platform.**

> **Phase 2 Status (SANDBOX):** FinGuard AI implements single-bank integration configuration, scoped service-to-service API credentials, concurrency-safe lease-backed PostgreSQL idempotency, payment outcome reconciliation, verified fraud feedback, and administrative audit/integration logging. The deployment environment remains locked to **SANDBOX** because the temporary ML model is trained on synthetic data and is not validated for production financial decisions.

---

## Product & Deployment Architecture (Single-Bank per Deployment)

FinGuard AI is designed as reusable enterprise software where **each customer bank operates its own independent FinGuard AI deployment** (frontend, backend API, PostgreSQL database, and ML inference service) inside its own infrastructure.

- **One Bank per Deployment:** No multi-tenant `Institution` table, cross-tenant partitioning, or central FinGuard SaaS server is required or implemented.
- **Multiple Internal Services Supported:** A single bank deployment can issue separate scoped `ApiCredential` records for internal channels such as its UPI Payment Service, Card Processing Service, Mobile Banking, and Internet Banking.
- **Not a Banking Application:** FinGuard AI never maintains customer bank balances, opens bank accounts, authenticates banking customers, generates/verifies banking OTPs, or executes/settles payments.

```text
  ┌─────────────────────────────────────────────────────────────────────┐
  │            Customer Bank Internal Payment Services                  │
  │   (UPI Switch, Card Gateway, Mobile Banking, Internet Banking)      │
  └──────────┬────────────────────────┬──────────────────────┬──────────┘
             │ POST /api/v1/          │ POST /api/v1/        │ POST /api/v1/
             │ screening/evaluate     │ transactions/outcome │ transactions/feedback
             │ (SCREENING_WRITE +     │ (OUTCOME_WRITE)      │ (FEEDBACK_WRITE)
             │  Idempotency-Key)      │                      │
             ▼                        ▼                      ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │               FinGuard AI Backend (Node.js / Express)               │
  │  Scoped Service Auth (HMAC-SHA256) · Single-Process Rate Limiters   │
  │  Lease-Backed PostgreSQL Idempotency · Audit & Request Telemetry    │
  └───────────────┬─────────────────────────────────┬───────────────────┘
                  │ HTTP /predict (timeout 2s)      │ Fallback if offline
                  ▼                                 ▼
  ┌───────────────────────────────┐ ┌───────────────────────────────────┐
  │  Python ML Inference Service  │ │    Heuristic Fallback Engine      │
  │  (Temporary RandomForest RF)  │ │       (RULES_FALLBACK_V1)         │
  └───────────────┬───────────────┘ └───────────────┬───────────────────┘
                  │                                 │
                  └────────────────┬────────────────┘
                                   ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │             Three-Way Screening Decision (Decoupled from Settlement)│
  ├───────────────────────┬───────────────────────┬─────────────────────┤
  │        APPROVE        │        STEP_UP        │       DECLINE       │
  │     (Score 0–30)      │     (Score 31–70)     │ (Score 71+ / Rule)  │
  │ Status: SCREENED      │ Status: UNDER_REVIEW  │ Status: REJECTED    │
  │ PaymentOutcome:       │ External bank handles │ Opens Alert &       │
  │ UNKNOWN (bank-owned)  │ customer auth/OTP     │ FraudCase           │
  └───────────────────────┴───────────────────────┴─────────────────────┘
```

---

## Implemented Capabilities

### Phase 1 (Completed)
- Removal of bundled dummy banking application, `BankAccount` table, and OTP simulation.
- Decoupled transaction lifecycle separating `ScreeningDecision`, `TransactionStatus`, and `PaymentOutcome`.
- Fraud alert triage (`/api/v1/alerts`), investigation cases and analyst notes (`/api/v1/cases`), reports (`/api/v1/reports`), and employee RBAC (`ADMIN`, `MANAGER`, `ANALYST`).

### Phase 2 (Implemented)
1. **Single-Bank Configuration (`/api/v1/integration/config`)**
   - PostgreSQL-enforced singleton `BankConfig` (`UNIQUE` + `CHECK("singletonKey" = 'DEFAULT')`) managed exclusively by `ADMIN`.
   - Locked `SANDBOX` environment and explicit activation/deactivation controls (pausing screening blocks new `/screening/evaluate` calls while preserving outcome/feedback reconciliation).
   - Validated optional `notificationEndpoint` field explicitly marked deferred & inactive in Phase 2 (zero outbound HTTP requests).
2. **Service-to-Service API Credentials (`/api/v1/integration/credentials`)**
   - High-entropy `fg_test_<keyId>_<secret>` credentials stored strictly as keyed **HMAC-SHA256** digests (`API_KEY_PEPPER`) and verified in constant time.
   - Least-privilege scopes: `SCREENING_WRITE`, `OUTCOME_WRITE`, `FEEDBACK_WRITE`.
   - One-time secret reveal on creation/rotation, immediate invalidation on rotation/revocation, and complete separation from human JWT auth.
3. **Standardized Screening & Concurrency-Safe Idempotency (`POST /api/v1/screening/evaluate`)**
   - Strict Zod contract (INR-only in Phase 2, deterministic `hour` derivation in `SCREENING_HOUR_TIMEZONE`, server-derived velocity, `null` for omitted optional metadata, prohibited sensitive/outcome fields).
   - Lease-backed PostgreSQL `IdempotencyRecord` preventing duplicate transactions/assessments/alerts/cases across concurrent retries, credential rotation, and abandoned processing lease takeovers.
4. **Payment Outcome & Verified Fraud Feedback (`/api/v1/transactions/outcome`, `/api/v1/transactions/feedback`)**
   - Row-locked (`FOR UPDATE`) outcome state transitions with `PaymentOutcomeEvent` history, stale-event rejection, and discrepancy detection.
   - Verified `FraudFeedback` persistence preserving original ML predictions and flagging conflicting labels (`hasConflict = true`) for Phase 4 adjudication.
5. **Sandbox Playground, Telemetry, Audit Trail & Security Hardening**
   - Isolated `ADMIN`-only sandbox playground (`POST /api/v1/screening/sandbox/evaluate`, `SBX-` prefix, `isSandbox = true`).
   - Immutable `AuditLog` (`/api/v1/audit-logs`) and sanitized `IntegrationRequestLog` (`/api/v1/integration/logs`).
   - Strict configurable CORS (`ALLOWED_ORIGINS`), single-process rate limiting (`express-rate-limit`), historical CSV import isolation (`HISTORICAL_IMPORT`), UUID-based `FraudCase` identifiers, accurate F07 dashboard metrics, and `TEST_DATABASE_URL` test database safety guard.

---

## Technology Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, Recharts, Axios, React Router
- **Backend:** Node.js, Express.js 5, Prisma ORM, Zod, JWT (`jsonwebtoken`), `bcrypt`, `express-rate-limit`
- **Database:** PostgreSQL
- **Machine Learning:** Python, Scikit-learn, XGBoost, Pandas, Joblib, Python `http.server`

---

## Machine Learning Pipelines & Limitations

Both ML pipelines under `ml/` are preserved unchanged during Phase 2:

1. **Pipeline A — Original IEEE-CIS XGBoost Pipeline (`ml/notebooks/01_data_preparation.ipynb`, `ml/models/final_xgboost_model.json`, `ml/models/threshold.json`):** Original research pipeline preserved for future development.
2. **Pipeline B — Temporary Synthetic Random Forest Pipeline (`ml/training/train_banking_model.py`, `ml/models/banking_fraud_pipeline.joblib`, `ml/models/banking_feature_meta.json`, `ml/service/app.py`):**
   - **Limitation:** Trained on synthetic data for integration demonstration only; **not validated for real-world financial fraud decisions**.
   - FastAPI migration and model adapter architecture are planned for Phase 3.

---

## Documentation Index

- [Phase 2 Single-Bank Architecture](docs/architecture/phase-2-integration.md)
- [Banking Integration API Guide](docs/api/banking-integration.md)
- [OpenAPI 3.0 Specification](docs/api/openapi.yaml)
- [API Credential Security & Rotation](docs/security/api-credentials.md)

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js (v20+)
- PostgreSQL (v14+)
- Python (3.10+, optional for running the existing ML HTTP server; backend falls back to `RULES_FALLBACK_V1` when offline)

### 2. Environment Configuration
Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`, supplying strong unique secrets for `JWT_SECRET`, `API_KEY_PEPPER` (minimum 32 characters), and database credentials. Do not commit `.env` files.

### 3. Database Migration & Seeding
```bash
cd backend
npm install
npx prisma migrate deploy
npx prisma generate
node prisma/seed.js
```

### 4. Start Services

**Existing ML Inference Server (Optional):**
```bash
cd ml
source .venv/bin/activate
python service/app.py
```

**Backend API Server:**
```bash
cd backend
npm run dev
```

**Frontend Application:**
```bash
cd frontend
npm install
npm run dev
```

---

## Testing & Verification

1. **Unit & Non-DB Security Tests:**
   ```bash
   cd backend
   npm run test:unit
   ```
2. **Database-Backed Integration & Concurrency Tests (Isolated DB Only):**
   ```bash
   cd backend
   TEST_DATABASE_URL="postgresql://<db_user>:<db_password>@localhost:5432/fin_guard_ai_phase2_test?schema=public" \
     npx prisma migrate deploy
   TEST_DATABASE_URL="postgresql://<db_user>:<db_password>@localhost:5432/fin_guard_ai_phase2_test?schema=public" \
     npm test
   ```
3. **Frontend Lint & Production Build:**
   ```bash
   cd frontend
   npm run lint
   npm run build
   ```

---

## Known Limitations (Phase 2)

- **Environment Locked to SANDBOX:** Real-world model validation and production mode remain unavailable until Phase 3.
- **Single-Process Rate Limiting:** Phase 2 rate limits operate in memory per Node.js process; Redis-backed distributed rate limiting is deferred to Phase 5.
- **Deferred Webhook Delivery:** `BankConfig.notificationEndpoint` is stored and validated only; asynchronous webhook delivery workers belong to Phase 5.
- **Investigation State Machine & Adjudication UI:** Advanced investigation transition enforcement (F08) and conflicting feedback adjudication UI belong to Phase 4.

---

## Development Roadmap

1. **Phase 1 (Completed):** Architecture cleanup, dummy banking removal, database decoupling, and UI redesign.
2. **Phase 2 (Completed):** Single-bank configuration, scoped API credentials, lease-backed idempotency, payment outcomes, fraud feedback, and audit/integration logging.
3. **Phase 3 (Planned):** FastAPI inference service, stable model adapters, feature contracts, and configurable risk policy engine.
4. **Phase 4 (Planned):** Advanced fraud investigation state-transition policies, feedback adjudication UI, and reporting enhancements.
5. **Phase 5 (Planned):** Redis, BullMQ, transactional outbox, durable webhook delivery, distributed rate limiting, and containerization.
6. **Phase 6 (Planned):** CI/CD, versioned Docker releases, container registry distribution, and deployment verification.
7. **Phase 7 (Planned):** Separate external dummy banking demonstration application consuming FinGuard AI's packaged release.
