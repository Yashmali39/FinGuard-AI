# FinGuard AI — Fraud Detection & Risk Operations Platform

> **Independent AI-powered financial fraud monitoring, real-time transaction screening, risk analytics, and investigation platform.**

> **Phase 1 Status:** Development / Sandbox Platform. The previously bundled dummy banking simulator has been completely decoupled and removed. FinGuard AI now operates independently as a fraud screening and investigation platform. External institution integration (Phase 2), FastAPI ML service migration (Phase 3), and a separate external banking demonstration app (Phase 7) will be implemented in later phases.

---

## Architecture Overview (Post-Phase 1)

FinGuard AI does **not** manage customer bank account balances, execute payments, generate/verify banking OTPs, or settle financial transactions.

```text
  ┌─────────────────────────────────────────────────────────────────────┐
  │           External Banking / Payment Backend (Future Phase 7)       │
  │   Owns customer accounts, balances, OTP challenges, and settlement  │
  └───────────────────────────────┬─────────────────────────────────────┘
                                  │ POST /api/v1/screening/evaluate
                                  │ (Authenticated Sandbox Access in Phase 1)
                                  ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                  FinGuard AI Backend (Node.js / Express)            │
  │   Validation, Velocity Context, Risk Assessment & Case Persistence  │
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
  │ UNKNOWN (caller-owned)│ customer auth/OTP     │ FraudCase           │
  └───────────────────────┴───────────────────────┴─────────────────────┘
```

---

## Key Capabilities (Implemented in Phase 1)

1. **Decoupled Transaction Screening Engine (`/api/v1/screening/evaluate`)**
   - Protected by JWT authentication and role-based authorization (`ADMIN`, `MANAGER`, `ANALYST`) for Phase 1 development/sandbox testing.
   - Computes 60-minute sender velocity and beneficiary novelty context from persisted transaction metadata.
   - Evaluates fraud risk through the Python ML inference service with automatic `RULES_FALLBACK_V1` failover.
   - Returns `screeningDecision` (`APPROVE`, `STEP_UP`, `DECLINE`), `riskScore`, `riskCategory`, `requiresAuth`, indicators, and `paymentOutcome` (`UNKNOWN` unless provided), without generating/verifying banking OTPs or marking approved payments as settled.
   - Automatically opens an `Alert` and `FraudCase` whenever a transaction is declined (`DECLINE`).
2. **Transaction Explorer & Bulk Ingestion (`/api/v1/transactions`)**
   - Search, filter (by risk category, screening decision, monitoring status, payment channel, and date range), paginate, and inspect transactions with masked external account identifiers.
   - CSV batch ingestion (`POST /api/v1/transactions/upload`) for `ADMIN` and `MANAGER` roles.
3. **Fraud Alert Triage & Investigation Cases (`/api/v1/alerts`, `/api/v1/cases`)**
   - Alert severity/status filtering and triage status updates (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `FALSE_POSITIVE`).
   - Case management dossier with priority indicators, status transitions (`OPEN`, `UNDER_INVESTIGATION`, `CONFIRMED_FRAUD`, `CLOSED`), and timestamped analyst investigation notes.
4. **Risk Analytics & Executive Reports (`/api/v1/dashboard`, `/api/v1/reports`)**
   - Dashboard KPI summary, risk score distribution, screening decision mix, and daily flagged-fraud trends with date filtering.
   - Channel vulnerability breakdown, investigator workload table, and client-side CSV report export.
5. **Authentication & RBAC (`/api/v1/auth`, `/api/v1/users`)**
   - JWT authentication with `express-rate-limit` on `/login` and sanitized `/profile` output.
   - Role-based access control across `ADMIN`, `MANAGER`, and `ANALYST` roles.

---

## Technology Stack

- **Frontend:** React 19, Vite, Tailwind CSS v4, Recharts, Axios, React Router
- **Backend:** Node.js, Express.js 5, Prisma ORM, Zod, JWT (`jsonwebtoken`), `bcrypt`, `express-rate-limit`
- **Database:** PostgreSQL
- **Machine Learning:** Python, Scikit-learn, XGBoost, Pandas, Joblib, Python `http.server`

---

## Machine Learning Pipelines & Limitations

The repository preserves two separate machine learning implementations:

1. **Pipeline A — Original IEEE-CIS XGBoost Pipeline (`ml/notebooks/01_data_preparation.ipynb`, `ml/models/final_xgboost_model.json`, `ml/models/threshold.json`):**
   - Original research and preprocessing pipeline developed on the IEEE-CIS Fraud Detection dataset. Preserved unchanged for future enhancement.
2. **Pipeline B — Temporary Synthetic Random Forest Pipeline (`ml/training/train_banking_model.py`, `ml/models/banking_fraud_pipeline.joblib`, `ml/models/banking_feature_meta.json`, `ml/service/app.py`):**
   - Temporary model trained on **synthetic** transaction data for integration and demonstration only.
   - **Limitation:** This temporary model is **not validated for real-world financial fraud decisions** and must not be used in production without real-world validation and FastAPI migration (Phase 3).

---

## Core Project Structure

```text
FinGuard-AI/
├── backend/
│   ├── prisma/
│   │   ├── migrations/          # Preserved Prisma migration history + Phase 1 cleanup migration
│   │   ├── schema.prisma        # User, Transaction, RiskAssessment, Alert, FraudCase, InvestigationNote
│   │   └── seed.js              # Seeds Admin, Analyst, and synthetic fraud-monitoring records
│   ├── src/
│   │   ├── config/              # Environment validation and Prisma client re-export
│   │   ├── middleware/          # verifyToken, authorize, validateRequest, upload, errorHandler
│   │   ├── modules/
│   │   │   ├── alerts/          # Fraud alert listing & triage updates
│   │   │   ├── auth/            # Login & profile endpoints
│   │   │   ├── dashboard/       # Summary KPIs, risk distribution, fraud trends
│   │   │   ├── fraud/           # Python ML bridge & RULES_FALLBACK_V1 heuristic engine
│   │   │   ├── investigation/   # FraudCase dossiers & investigation notes
│   │   │   ├── reports/         # Executive summary, channel breakdown, analyst workload
│   │   │   ├── screening/       # Authenticated transaction screening endpoint
│   │   │   ├── transaction/     # Transaction explorer & CSV bulk ingestion
│   │   │   └── users/           # Admin employee provisioning & activation controls
│   │   └── app.js               # Express app configuration
│   └── tests/
│       └── system.test.js       # Node test suite verifying Phase 1 decoupled behavior
├── frontend/
│   └── src/
│       ├── components/layout/   # AppLayout, Sidebar, Topbar, PageHeader
│       ├── components/ui/       # Reusable MetricCard, ChartCard, DataTable, badges, dialogs
│       ├── context/             # AuthContext & useAuth hook
│       ├── pages/               # Login, Dashboard, Transactions, Alerts, Cases, Reports, Users
│       ├── services/            # Axios API client with JWT interceptor
│       └── utils/               # Currency, date, masking, and explanation formatters
└── ml/                          # Preserved Pipeline A (XGBoost) & Pipeline B (RF + HTTP server)
```

---

## Local Setup Instructions

### 1. Prerequisites
- Node.js (v20+)
- PostgreSQL (v14+)
- Python (3.10+, optional for running the temporary ML HTTP server; backend falls back to `RULES_FALLBACK_V1` if offline)

### 2. Required Environment Variables (`backend/.env`)

Create `backend/.env` with the following keys (do not commit real credentials):

```env
PORT=3000
DATABASE_URL="postgresql://<db_user>:<db_password>@localhost:5432/<db_name>?schema=public"
CLIENT_URL="http://localhost:5173"
JWT_SECRET="<strong-random-secret>"
JWT_EXPIRES_IN="1d"
DEFAULT_ADMIN_EMAIL="<admin-email>"
DEFAULT_ADMIN_PASSWORD="<strong-admin-password>"
ML_SERVICE_URL="http://127.0.0.1:5001"
```

Optional frontend environment variable (`frontend/.env`):
```env
VITE_API_BASE_URL="http://localhost:3000/api/v1"
```

### 3. Database Migration & Seeding
```bash
cd backend
npm install
npx prisma migrate deploy
npx prisma generate
node prisma/seed.js
```

### 4. Start Services

**Temporary ML Inference Server (Optional):**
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

## Authorized Sandbox Screening Usage (Phase 1 Testing)

During Phase 1, `/api/v1/screening/evaluate` requires a valid JWT obtained via `POST /api/v1/auth/login`:

```bash
# 1. Authenticate to obtain JWT
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"<user-email>","password":"<user-password>"}'

# 2. Screen a transaction payload
curl -X POST http://localhost:3000/api/v1/screening/evaluate \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <JWT_TOKEN>" \
  -d '{
    "senderAccountNumber": "EXT-IND-1001",
    "receiverAccountNumber": "EXT-IND-2002",
    "amount": 25000,
    "transactionType": "IMPS",
    "isNewBeneficiary": 1,
    "hour": 2
  }'
```

---

## Automated Verification

Run backend verification tests against an isolated test PostgreSQL database:
```bash
cd backend
DATABASE_URL="postgresql://<user>@localhost:5432/<isolated_test_db>?schema=public" npm test
```

Run frontend lint and production build:
```bash
cd frontend
npm run lint
npm run build
```

---

## Known Limitations (Phase 1)

- Single-tenant schema (multi-tenant `Institution` isolation is deferred to Phase 2).
- Screening endpoint uses user JWT authentication for sandbox testing rather than institution API keys/HMAC signatures (Phase 2).
- ML inference uses the temporary Python `http.server` and synthetic-data Random Forest model (FastAPI migration and model governance belong to Phase 3).
- No webhook delivery or payment-outcome callback ingestion yet (Phase 2).

---

## Development Roadmap

1. **Phase 1 (Completed):** Architecture cleanup, dummy banking removal, database decoupling, and enterprise UI redesign.
2. **Phase 2:** Institution management, multi-tenancy, API credentials, webhooks, and payment outcome / fraud feedback APIs.
3. **Phase 3:** FastAPI ML inference service and configurable risk policy engine.
4. **Phase 4:** Advanced fraud operations, investigation enhancements, and reporting.
5. **Phase 5:** Scalability, asynchronous processing (queues/caching), and reliability.
6. **Phase 6:** Comprehensive CI/CD, observability, monitoring, and deployment.
7. **Phase 7:** Independent external banking demonstration application.
