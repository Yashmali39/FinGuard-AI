# FinGuard AI — Enterprise Fraud Detection & Risk Operations Platform

> **Self-hosted, single-tenant AI-powered transaction screening, risk analytics, fraud investigation, and secure banking integration platform.**

> **Phase 3 Status (SANDBOX):** FinGuard AI separates Python FastAPI ML inference (`BankingRandomForestAdapter`, TreeSHAP explanations, artifact SHA-256 verification, versioned feature contract) from the Node.js verification-first hybrid `RiskPolicy` decision engine and verified-feedback model performance reporting. The deployment environment remains locked to **SANDBOX**; the temporary synthetic Random Forest model is not validated for production financial decisions.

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
                  │ HTTP FastAPI /predict (2s, 16 │ Fallback if offline/
                  │ max concurrent, TreeSHAP)     │ degraded/unsupported
                  ▼                                 ▼
  ┌───────────────────────────────┐ ┌───────────────────────────────────┐
  │ FastAPI ML Inference Service  │ │ Deterministic & Conservative Rules│
  │ (RandomForestAdapter v1.0)    │ │ (RULES_FALLBACK_V1 / DEGRADED_V1) │
  └───────────────┬───────────────┘ └───────────────┬───────────────────┘
                  │ Continuous score + TreeSHAP     │ Rules score
                  └────────────────┬────────────────┘
                                   ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │        Node.js Versioned Hybrid RiskPolicy Decision Engine          │
  │  Default SANDBOX Verification-First Policy (v1: Susp >= 31,         │
  │  scoreBasedDeclineEnabled=false, DeclineThreshold=71):              │
  ├───────────────────────┬───────────────────────┬─────────────────────┤
  │  LOW_RISK -> APPROVE  │ SUSPECTED -> STEP_UP  │ Optional / Critical │
  │     (Score 0–30)      │    (Score 31–100)     │ Safeguard -> DECLINE│
  │ Status: SCREENED      │ Status: UNDER_REVIEW  │ Status: REJECTED    │
  │ PaymentOutcome:       │ External bank handles │ Opens Alert & Case; │
  │ UNKNOWN (bank-owned)  │ customer auth/OTP     │ Fraud label=UNKNOWN │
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
   - Strict Zod contract (INR-only in Phase 2, deterministic `hour` derivation in `SCREENING_HOUR_TIMEZONE`, server-derived velocity over inclusive `[occurredAt - 60m, occurredAt]` snapshot excluding self and committed duplicates, `null` for omitted optional metadata, prohibited sensitive/outcome fields).
   - Lease-backed PostgreSQL `IdempotencyRecord` preventing duplicate transactions/assessments/alerts/cases across concurrent retries, credential rotation, and abandoned processing lease takeovers.
4. **Payment Outcome & Verified Fraud Feedback (`/api/v1/transactions/outcome`, `/api/v1/transactions/feedback`)**
   - Row-locked (`FOR UPDATE`) outcome state transitions with `PaymentOutcomeEvent` history, stale-event rejection, and discrepancy detection.
   - Verified `FraudFeedback` persistence preserving original ML predictions and flagging conflicting labels (`hasConflict = true`) for Phase 4 adjudication.
5. **Sandbox Playground, Telemetry, Audit Trail & Security Hardening**
   - Isolated `ADMIN`-only sandbox playground (`POST /api/v1/screening/sandbox/evaluate`, `SBX-` prefix, `isSandbox = true`).
   - Immutable `AuditLog` (`/api/v1/audit-logs`) and sanitized `IntegrationRequestLog` (`/api/v1/integration/logs`).
   - Strict configurable CORS (`ALLOWED_ORIGINS`), single-process rate limiting (`express-rate-limit`), historical CSV import isolation (`HISTORICAL_IMPORT`), UUID-based `FraudCase` identifiers, accurate F07 dashboard metrics, and `TEST_DATABASE_URL` test database safety guard.

### Phase 3 (Implemented)
1. **FastAPI + Uvicorn ML Inference Microservice (`ml/service/`)**
   - Lifespan startup loading via pluggable `BaseModelAdapter` (`BankingRandomForestAdapter`) with mandatory pre-deserialization SHA-256 verification against a trusted manifest.
   - Internal endpoints: `GET /health`, `GET /health/live`, `GET /health/ready`, `GET /model/info`, `POST /predict` (localhost-bound by default, bounded concurrency semaphore, Pydantic strict schema, optional `X-ML-Internal-Token` trust header).
   - Preserves both protected ML pipelines (`ml/notebooks/01_data_preparation.ipynb`, `ml/models/final_xgboost_model.json`, `ml/models/threshold.json`, `ml/models/banking_fraud_pipeline.joblib`, `ml/models/banking_feature_meta.json`, `ml/training/train_banking_model.py`) unchanged.
2. **Versioned Feature Contract (`banking_features_v1.0`) & Vocabulary Safeguards**
   - Documents all 9 features, ownership, bounds, and exact trained categorical vocabularies (`transactionType`: `CARD, IMPS, NEFT, RTGS, UPI`; `deviceType`: `ATM, Mobile, POS, Web`).
   - Preserves existing external API `deviceType` values (`Mobile, Desktop, Tablet`) and routes unsupported model categories (`Desktop`, `Tablet`) through conservative degraded evaluation (`MODEL_FEATURE_UNSUPPORTED_CATEGORY`) without remapping or fabricating values.
3. **Node.js Versioned Hybrid RiskPolicy Engine (`/api/v1/policies`, Risk Policy UI)**
   - PostgreSQL-backed immutable policy versions + singleton active-policy state (`RiskPolicyState` + DB triggers & `CHECK` constraints), `ADMIN`-only updates/restorations, and per-screening policy snapshots.
   - Verification-first SANDBOX default (`suspicionThreshold=31`, `scoreBasedDeclineEnabled=false`, `declineThreshold=71`): ML scores `0–30` classify as `LOW_RISK` (`APPROVE`), and `31–100` classify as `SUSPECTED` (`STEP_UP`). Optional score-based `DECLINE` never auto-labels confirmed fraud (`verifiedFraudLabel: UNKNOWN`).
4. **Genuine TreeSHAP Explainability & Model Performance Monitoring**
   - Computes class-1 TreeSHAP feature attributions mapped back from one-hot encoded columns to source features for internal UI inspection (`Transactions`, `ApiPlayground`) while isolating explanation failures from valid predictions and omitting granular SHAP arrays from external banking responses.
   - New `GET /api/v1/reports/model-performance` endpoint and Reports panel computing classification metrics strictly from non-conflicting verified `FraudFeedback` on operational `REALTIME_SCREENING` ML assessments.

---

## Technology Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, Recharts, Axios, React Router
- **Backend:** Node.js, Express.js 5, Prisma ORM, Zod, JWT (`jsonwebtoken`), `bcrypt`, `express-rate-limit`
- **Database:** PostgreSQL
- **Machine Learning:** Python 3.13, FastAPI, Uvicorn, Pydantic v2, Scikit-learn, SHAP (`TreeExplainer`), XGBoost, Pandas, Joblib

---

## Machine Learning Pipelines & Limitations

Both ML pipelines under `ml/` remain preserved unchanged:

1. **Pipeline A — Original IEEE-CIS XGBoost Pipeline (`ml/notebooks/01_data_preparation.ipynb`, `ml/models/final_xgboost_model.json`, `ml/models/threshold.json`):** Original research pipeline preserved unchanged and inactive.
2. **Pipeline B — Temporary Synthetic Random Forest Pipeline (`ml/training/train_banking_model.py`, `ml/models/banking_fraud_pipeline.joblib`, `ml/models/banking_feature_meta.json`, served via `ml/service/app.py`):**
   - **Limitation:** Trained on synthetic data for integration demonstration only; **not validated for real-world financial fraud decisions**. Raw `fraudProbability` outputs are uncalibrated synthetic tree probabilities (`calibratedProbability: false`).
   - **Adding Future Replaceable Models:** Implement a subclass of `BaseModelAdapter` in `ml/service/adapters/`, register its trusted artifact checksums in `ml/service/config.py`, and activate via `ML_ACTIVE_MODEL`.

---

## Documentation Index

- [Single-Bank & Phase 3 Hybrid Architecture](docs/architecture/phase-2-integration.md)
- [Banking Integration API Guide](docs/api/banking-integration.md)
- [OpenAPI 3.0 Specification](docs/api/openapi.yaml)
- [API Credential Security & Rotation](docs/security/api-credentials.md)

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js (`^20.19.0` or `>=22.12.0`, per Vite `8.1.5` engine requirement in `frontend/package-lock.json`)
- PostgreSQL (v17+)
- Python (3.13+, optional for running the FastAPI ML server; backend falls back safely to deterministic rules when offline)

### 2. Environment Configuration
From the repository root, copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`, supplying strong unique secrets for `JWT_SECRET`, `API_KEY_PEPPER` (minimum 32 characters), optional `ML_INTERNAL_TOKEN` (mandatory if `ML_HOST` is non-loopback), and database credentials. Do not commit `.env` files.

### 3. Database Migration & Seeding (Development DB)
```bash
# Run from repository root:
cd backend
npm install
npx prisma migrate deploy
npx prisma generate
node prisma/seed.js
```

### 4. Start Services

**FastAPI ML Inference Server (`http://127.0.0.1:5001`, Optional):**
```bash
# Run all commands below from repository root so ml.service imports resolve:
python3 -m venv ml/.venv
ml/.venv/bin/pip install -r ml/requirements.txt

# Start FastAPI server:
PYTHONPATH=. ML_HOST=127.0.0.1 ML_PORT=5001 ml/.venv/bin/python -m ml.service.app
# Stop cleanly with Ctrl+C (SIGINT/SIGTERM)
```

**Backend API Server:**
```bash
# From repository root:
cd backend
npm run dev
```

**Frontend Application:**
```bash
# From repository root:
cd frontend
npm install
npm run dev
```

---

## Testing & Verification

1. **Python FastAPI ML Tests (`pytest`):**
   ```bash
   # From repository root:
   PYTHONPATH=. ml/.venv/bin/pytest -v -o cache_dir=/tmp/finguard_pytest_cache ml/tests/test_ml_service.py
   ```
2. **Unit & Non-DB Security Tests:**
   ```bash
   # From repository root:
   cd backend
   npm run test:unit
   ```
3. **Database-Backed Integration, Policy & Concurrency Tests (Isolated Phase 3 DB Only):**
   - **Important:** `npx prisma migrate deploy` reads `DATABASE_URL` from `backend/prisma/schema.prisma`, so setting `TEST_DATABASE_URL` alone does not override `backend/.env` as the migration target.
   - **Never** run automated integration tests against `fin_guard_ai_dev` (`backend/tests/helpers/testDbGuard.js` blocks development and earlier-phase test databases).
   - Use a shell subshell `( ... )` from the repository root so all overrides stay scoped to the test run and cannot persist in your normal shell:
   ```bash
   # From repository root (creates no persistent env/directory changes in your active shell):
   (
     cd backend && \
     export DATABASE_URL="postgresql://<db_user>:<db_password>@127.0.0.1:5432/fin_guard_ai_phase3_test?schema=public" && \
     export TEST_DATABASE_URL="$DATABASE_URL" && \
     export PHASE3_TEST_DATABASE_URL="$DATABASE_URL" && \
     npx prisma migrate deploy && \
     npx prisma generate && \
     npm test
   )
   ```
4. **Frontend Lint & Production Build:**
   ```bash
   # From repository root:
   cd frontend
   npm run lint
   npm run build
   ```

---

## Known Limitations (Phase 3)

- **Environment Locked to SANDBOX:** The temporary Random Forest model (`banking_fraud_rf`) is trained on synthetic data and produces uncalibrated probabilities (`calibratedProbability: false`); production banking deployment remains disabled.
- **Device Vocabulary Mismatch (`Desktop` / `Tablet`):** External API callers may pass `Desktop` or `Tablet`, which are outside the frozen model's trained categories (`ATM`, `Mobile`, `POS`, `Web`) and therefore route cleanly through conservative degraded evaluation (`MODEL_FEATURE_UNSUPPORTED_CATEGORY`) until a retrained future model adapter supports them.
- **Single-Process Rate Limiting & Deferred Webhooks:** Phase 5 will introduce Redis-backed distributed rate limiting, transactional outbox, and durable webhook delivery.
- **Feedback Bias & Investigation State Machine:** Supervised model performance metrics depend on incomplete/selectively investigated feedback (`Insufficient verified feedback` displayed when undefined); Phase 4 covers advanced investigation state-transition enforcement and conflict adjudication UI.

---

## Development Roadmap

1. **Phase 1 (Completed):** Architecture cleanup, dummy banking removal, database decoupling, and UI redesign.
2. **Phase 2 (Completed):** Single-bank configuration, scoped API credentials, lease-backed idempotency, payment outcomes, fraud feedback, and audit/integration logging.
3. **Phase 3 (Implemented):** FastAPI ML microservice, model adapter & versioned feature contract, TreeSHAP explanations, configurable hybrid `RiskPolicy`, and verified-feedback performance monitoring.
4. **Phase 4 (Planned):** Advanced fraud investigation state-transition policies, feedback adjudication UI, and reporting enhancements.
5. **Phase 5 (Planned):** Redis, BullMQ, transactional outbox, durable webhook delivery, distributed rate limiting, and containerization.
6. **Phase 6 (Planned):** CI/CD, versioned Docker releases, container registry distribution, and deployment verification.
7. **Phase 7 (Planned):** Separate external dummy banking demonstration application consuming FinGuard AI's packaged release.
