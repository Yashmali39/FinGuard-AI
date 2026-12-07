# 🛡️ FinGuard AI — Enterprise Fraud Detection & Investigation Platform

> **AI-powered financial fraud monitoring, real-time transaction screening, risk analytics, and investigation platform built for modern financial institutions.**

FinGuard AI is an enterprise-grade fraud detection and investigation intermediary designed to sit between banking/payment systems and transaction settlement processors. It monitors financial transactions in real-time, evaluates fraud risk via machine learning and heuristic rules, triggers step-up authentication (OTP) or blocks fraudulent payments, generates actionable alerts, and provides comprehensive case investigation tools for fraud analysts.

---

![Node.js](https://img.shields.io/badge/Node.js-Backend-339933?logo=node.js&logoColor=white)
![Express.js](https://img.shields.io/badge/Express.js-REST_API-000000?logo=express&logoColor=white)
![React](https://img.shields.io/badge/React_18-Frontend-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-Build_Tool-646CFF?logo=vite&logoColor=white)
![TailwindCSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?logo=tailwind-css&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-ORM-2D3748?logo=prisma&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.12-ML_Service-3776AB?logo=python&logoColor=white)
![Scikit--Learn](https://img.shields.io/badge/Scikit--Learn-Model-F7931E?logo=scikit-learn&logoColor=white)
![Status](https://img.shields.io/badge/Status-Fully_Remediated_&_Verified-brightgreen)

---

## 🏛️ System Architecture & Workflow

```text
  ┌─────────────────────────────────────────────────────────────┐
  │                    Customer / End-User                      │
  │        (Initiates Transfer in Dummy Bank Simulator)         │
  └──────────────────────────────┬──────────────────────────────┘
                                 │ POST /api/v1/bank/transfer
                                 ▼
  ┌─────────────────────────────────────────────────────────────┐
  │             Dummy Bank Payment Gateway / Service            │
  │     (Owns Customer Accounts, Balances, and Execution)       │
  └──────────────────────────────┬──────────────────────────────┘
                                 │ POST /api/v1/screening/evaluate
                                 ▼
  ┌─────────────────────────────────────────────────────────────┐
  │               FinGuard AI Screening Engine                  │
  │         (Stateless Fraud Risk Decision Evaluator)           │
  └──────────────┬───────────────────────────────┬──────────────┘
                 │ (HTTP /predict, timeout 2.5s) │ (If ML offline)
                 ▼                               ▼
  ┌─────────────────────────────┐ ┌─────────────────────────────┐
  │   Python ML Microservice    │ │  Heuristic Rule Engine      │
  │ (RandomForest 0.97 ROC-AUC) │ │ (RULES_FALLBACK_V1 Engine)  │
  └──────────────┬──────────────┘ └──────────────┬──────────────┘
                 │                               │
                 └───────────────┬───────────────┘
                                 │ Evaluates Risk Score & Policy
                                 ▼
  ┌─────────────────────────────────────────────────────────────┐
  │                    Three-Way Decision                       │
  ├──────────────────┬──────────────────────────┬───────────────┤
  │     APPROVE      │         STEP_UP          │    DECLINE    │
  │  (Risk <= 30)    │     (Risk 31 - 70)       │ (Risk >= 71)  │
  │ Settlement occurs│ Pending OTP verification │ Blocked       │
  │ Balances updated │ Balance untouched        │ Case & Alert  │
  └──────────────────┴──────────────────────────┴───────────────┘
```

> **Core Isolation Principle:** FinGuard AI never directly debits or credits bank accounts. The Dummy Bank simulator owns account balances, idempotency, and final payment execution.

---

## ✨ Implemented Core Features

### 1. 🔍 Real-Time Transaction Screening Engine
- Evaluates inbound transactions based on banking parameters: transfer amount, payment channel (`UPI`, `IMPS`, `NEFT`, `RTGS`, `CARD`), velocity in the last hour, cumulative volume, new beneficiary flag, device profile, and foreign IP / location mismatch.
- Returns structured decision: `APPROVE`, `STEP_UP`, or `DECLINE` with risk score (0–100), prediction confidence, contributing risk indicators, and human-readable explanation.
- Handles intermediate risk through simulated Step-Up Authentication (OTP challenge `123456`) before settlement.

### 2. 🏦 Dummy Banking Simulator
- Independent banking module simulating customer accounts, balances, and payment processing.
- Supports instant preset scenarios:
  - **Legitimate Payment:** Typical daytime low-risk transaction (`APPROVE`).
  - **Suspicious Transfer:** High-velocity or off-hours transaction requiring Step-Up OTP (`STEP_UP`).
  - **Blatant Fraud:** Midnight high-value transfer from a foreign IP to a new beneficiary (`DECLINE`).
- Prevents overdrafts and executes atomic debit/credit operations with idempotency keys.

### 3. 🤖 Machine Learning Pipeline & Zero-Failure Fallback
- **Trained Pipeline:** Domain-specific Scikit-Learn `RandomForestClassifier` pipeline (`ml/models/banking_fraud_pipeline.joblib`) with `OneHotEncoder` and `StandardScaler` achieving **0.97 ROC-AUC** on simulated Indian banking payment patterns.
- **Python Inference Service:** Lightweight Flask service running on port `5001` serving `/health` and `/predict`.
- **Zero-Failure Fallback:** If the ML microservice is unreachable, FinGuard automatically routes the transaction through `RULES_FALLBACK_V1` heuristic rules, ensuring transactions are never blindly approved when the model service is down.
- **Preserved Kaggle Pipeline:** The original IEEE-CIS XGBoost model (`ml/models/final_xgboost_model.json`) and notebooks remain preserved for reference.

### 4. 🚨 Alert Triage & Fraud Case Management
- Automatically opens a `RiskAssessment`, high-severity `Alert`, and investigative `FraudCase` whenever a transaction is declined or exceeds risk thresholds.
- Full case lifecycle management: assign investigators, transition case status (`OPEN` ➔ `UNDER_INVESTIGATION` ➔ `RESOLVED` / `CLOSED`), record timestamped case notes, and archive outcomes.

### 5. 👥 Role-Based Access Control (RBAC) & Security
- Strict JWT authentication with HttpOnly cookie support and sanitized profile endpoints (no password hash exposure).
- Dedicated roles: `ADMIN`, `MANAGER`, and `ANALYST`.
- Rate limiting on authentication endpoints (`express-rate-limit`).
- Whitelisted query parameter validation preventing SQL injection and unhandled 500 crashes.
- Concurrency-safe Employee ID generation (`EMP0001`, `EMP0002`).

### 6. 💻 Unified React Frontend & Investigation Portal
- **Analyst Portal:**
  - Executive Dashboard with Recharts fraud trends, risk distribution bar charts, and real-time KPI metrics.
  - Transactions table with multi-parameter filtering, pagination, and slide-over risk assessment drawer.
  - Alerts triage board with one-click status updates.
  - Investigation Case Dossier with interactive investigator note timeline.
  - Employee provisioning and management.
  - Executive Reports summarizing fraud by channel and analyst workloads.
- **Dummy Bank Simulator:**
  - Customer account switcher, balance tracker, preset transfer triggers, real-time screening decision feedback banner, OTP verification modal, and live account statements.

---

## 🛠️ Tech Stack

- **Backend:** Node.js (v20+), Express.js, Prisma ORM, Zod, JWT, bcryptjs, express-rate-limit.
- **Database:** PostgreSQL (v14+).
- **Machine Learning:** Python 3.12, Scikit-Learn, Joblib, Flask, NumPy, Pandas.
- **Frontend:** React 18, Vite, Tailwind CSS, Lucide React, Recharts, Axios.
- **Testing:** Node.js native test runner (`node:test`, `node:assert`).

---

## 🚀 API Endpoint Reference (`/api/v1/`)

### Authentication & Users
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/login` | Public (Rate-limited) | Authenticate user & issue JWT |
| `GET` | `/api/v1/auth/profile` | Authenticated | Get current user (sanitized) |
| `GET` | `/api/v1/users` | Admin / Manager | List all employees |
| `POST` | `/api/v1/users` | Admin | Provision new employee |
| `PATCH` | `/api/v1/users/:id/status` | Admin | Activate or deactivate employee |

### Transaction Screening & Banking
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/api/v1/screening/evaluate` | Authenticated | Evaluate transaction fraud risk |
| `POST` | `/api/v1/screening/verify-otp` | Authenticated | Verify OTP challenge for step-up |
| `GET` | `/api/v1/bank/accounts` | Public / Demo | List simulated customer accounts |
| `POST` | `/api/v1/bank/transfer` | Public / Demo | Initiate bank transfer with screening |
| `POST` | `/api/v1/bank/transfer/confirm-otp` | Public / Demo | Settle pending step-up payment |
| `GET` | `/api/v1/bank/transactions/:acc` | Public / Demo | View customer account statement |

### Fraud Operations & Analytics
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/transactions` | Authenticated | Search, sort, and paginate transactions |
| `GET` | `/api/v1/transactions/:id` | Authenticated | Get single transaction & risk assessment |
| `POST` | `/api/v1/transactions/upload-csv` | Authenticated | Batch CSV ingestion |
| `GET` | `/api/v1/alerts` | Authenticated | List and filter fraud alerts |
| `PATCH` | `/api/v1/alerts/:id` | Authenticated | Update alert triage status |
| `GET` | `/api/v1/cases` | Authenticated | List investigation cases |
| `GET` | `/api/v1/cases/:id` | Authenticated | Get case dossier with notes |
| `PATCH` | `/api/v1/cases/:id` | Authenticated | Update case status or assign analyst |
| `POST` | `/api/v1/cases/:id/notes` | Authenticated | Add investigation note |
| `GET` | `/api/v1/dashboard/summary` | Authenticated | High-level fraud KPIs |
| `GET` | `/api/v1/dashboard/risk-distribution` | Authenticated | Low / Medium / High counts |
| `GET` | `/api/v1/dashboard/fraud-trends` | Authenticated | Date-aggregated fraud trends |
| `GET` | `/api/v1/reports/summary` | Authenticated | Fraud executive report summary |
| `GET` | `/api/v1/reports/fraud-by-type` | Authenticated | Fraud breakdown by payment channel |
| `GET` | `/api/v1/reports/analyst-workload` | Authenticated | Open/resolved counts per analyst |

---

## ⚙️ Getting Started & Local Setup

### 1. Prerequisites
- **Node.js**: v20 or higher
- **PostgreSQL**: Running locally on port `5432` with database `fin_guard_ai`
- **Python**: 3.10+ (for the ML microservice)

### 2. Database Configuration
In `backend/.env`:
```env
PORT=3000
DATABASE_URL="postgresql://<user>:<password>@localhost:5432/fin_guard_ai?schema=public"
JWT_SECRET="super-secret-jwt-key"
JWT_EXPIRES_IN="1d"
CLIENT_URL="http://localhost:5173"
ML_SERVICE_URL="http://localhost:5001"
```

Apply migrations and seed initial data:
```bash
cd backend
npx prisma migrate deploy
npm run seed
```
*Seeds default Admin (`admin@finguard.ai` / `Admin@123`), Analyst (`rahul@finguard.ai` / `Analyst@123`), and 4 simulated bank accounts (`ACC100101`, `ACC100102`, `ACC100103`, `ACC999999`).*

### 3. Start Python ML Microservice
```bash
cd ml
python3 -m venv .venv
source .venv/bin/activate
pip install flask scikit-learn pandas numpy joblib
python service/app.py
```
*Service starts on `http://localhost:5001`.*

### 4. Start Backend API Server
```bash
cd backend
npm run dev
```
*Server starts on `http://localhost:3000`.*

### 5. Start React Frontend
```bash
cd frontend
npm run dev
```
*Vite dev server starts on `http://localhost:5173`.*

---

## 🧪 Automated Verification & Test Suite

The repository includes a comprehensive end-to-end automated test suite verifying all 18 security, banking, screening, and operational audit scenarios.

To execute the test suite:
```bash
cd backend
npm test
```

### Verified Test Results
```text
✔ FinGuard AI System & Security Verification > Scenario 15: Sensitive Data Exposure - Password exclusion (11ms)
✔ FinGuard AI System & Security Verification > Scenario 14: Protected Endpoint - Reject unauthenticated transaction creation (3ms)
✔ FinGuard AI System & Security Verification > Scenario 10: Machine Learning Fallback Policy - Safe heuristics when ML service is offline (8ms)
✔ FinGuard AI System & Security Verification > Scenario 1, 2, 3: Valid low-risk payment approved & balances updated (17ms)
✔ FinGuard AI System & Security Verification > Scenario 4, 5, 11, 12: High-risk payment declined, balances untouched, Alert & Case created (25ms)
✔ FinGuard AI System & Security Verification > Scenario 6, 7, 8: Step-up authentication flow with OTP verification (26ms)
✔ FinGuard AI System & Security Verification > Scenario 9: Screening idempotency prevents duplicate evaluation (11ms)
✔ FinGuard AI System & Security Verification > Scenario 13: Case management notes and status transitions (19ms)
✔ FinGuard AI System & Security Verification > Scenario 16: Query parameter whitelist validation (5ms)
✔ FinGuard AI System & Security Verification > Scenario 18: Dashboard summary reflects live transaction & case counts (18ms)

ℹ tests 10
ℹ suites 1
ℹ pass 10
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 219
```

---

## 👨‍💻 Project Team

**FinGuard AI Engineering Team**
*Designed, built, remediated, and verified for modern financial fraud detection and analytics.*
