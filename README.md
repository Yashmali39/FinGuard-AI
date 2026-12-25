<h1 align="center"><img src="docs/images/shield.svg" width="38" alt=""> FinGuard AI</h1>

<p align="center"><strong>Explainable transaction screening and fraud investigation for banking teams</strong></p>

<p align="center">
  <a href="https://github.com/Yashmali39/FinGuard-AI/tags"><img alt="Version 0.4.0" src="https://img.shields.io/badge/version-0.4.0-801d21"></a>
  <a href="#try-a-screening"><img alt="Environment sandbox" src="https://img.shields.io/badge/environment-sandbox-B45309"></a>
  <a href="docs/api/openapi.yaml"><img alt="OpenAPI specification" src="https://img.shields.io/badge/API-OpenAPI-13795B"></a>
  <a href="ml/service"><img alt="Model Random Forest" src="https://img.shields.io/badge/model-Random%20Forest-2563A6"></a>
  <a href="#how-it-works"><img alt="Explanations TreeSHAP" src="https://img.shields.io/badge/explanations-TreeSHAP-7353A2"></a>
</p>

**FinGuard AI** screens payments for a single bank and recommends approval, extra verification or a decline. FinGuard combines a machine learning score with the bank’s risk policy and saves the reasons for each decision. The bank handles customer authentication and payment execution. Investigators can follow a flagged payment from its first screening through case review and verified feedback.

<p align="center">
  <strong><a href="#run-locally">Run locally</a> &nbsp;·&nbsp; <a href="#try-a-screening">Screen a payment</a> &nbsp;·&nbsp; <a href="docs/api/banking-integration.md">Explore the API</a> &nbsp;·&nbsp; <a href="#how-it-works">See the architecture</a></strong>
</p>

![A sandbox UPI request for ₹45,000 and the resulting 88 out of 100 score with a step-up recommendation](docs/images/screening.svg)

*In this sandbox example, the bank receives a request for additional verification. The payment outcome and fraud label remain unknown.*

> [!IMPORTANT]
> **Sandbox only.** The Random Forest was trained on synthetic data. Its score measures suspicion on a 0–100 scale and cannot be interpreted as a calibrated probability of fraud. The model has not been validated for live payments.

## Start here

| I want to… | Start with |
| --- | --- |
| Explore the console on my laptop | [Local setup](#run-locally) |
| Send a payment and retry it safely | [API Playground walkthrough](#try-a-screening) |
| Understand why a high score can trigger verification | [Compare risk policies](#what-a-score-of-85-means) |
| Connect a payment service | [Banking API](#integrate-a-bank-service) · [Credential rotation](docs/security/api-credentials.md) |
| Trace a decision through the code | [Repository guide](#repository-guide) |
| Check the API, model and frontend | [Test commands](#tests) |

## Why FinGuard AI?

| Question | How FinGuard handles it |
| --- | --- |
| **Why was a payment flagged?** | Investigators can inspect reason codes and, when available, TreeSHAP contributions showing which features raised or lowered the model score. |
| **What if a request times out?** | A retry with the same key and payload returns the saved assessment. Reusing the key with a changed payload returns HTTP `409`. |
| **What if the model goes offline?** | The backend applies deterministic rules and marks the assessment as a fallback. The readiness endpoint reports degraded operation. |
| **Which policy made the decision?** | Administrators can preview thresholds, activate a policy with an audit reason and restore an earlier configuration. Each assessment retains its original policy version. |
| **What still needs investigation?** | Analysts can triage alerts and add case notes. Both the dashboard and reports count cases under investigation as open. |
| **How is accuracy measured?** | Reports use eligible ML assessments with verified, non-conflicting feedback. A declined payment alone cannot establish fraud. |

## Run locally

Use **Node.js** `^20.19.0` or `>=22.12.0`, **PostgreSQL 17+** and **Python 3.13** for ML inference. You can run the API and console without Python to explore fallback behavior.

Run each command block from the repository root in a Bash or Zsh terminal.

### 1. Configure the environment

On a fresh checkout, create local configuration files without overwriting existing ones.

```bash
cp -n backend/.env.example backend/.env
cp -n frontend/.env.example frontend/.env
```

In `backend/.env`, replace the database and admin placeholders. Generate separate random values for `JWT_SECRET` and `API_KEY_PEPPER` by running `openssl rand -hex 32` twice. Keep both environment files out of Git.

- Set `DATABASE_URL` to your local development database and `TEST_DATABASE_URL` to the separate local test database named in [the backend template](backend/.env.example). Create both databases with your PostgreSQL role if needed.
- Set `HOST=127.0.0.1` for local use. Leave `ML_INTERNAL_TOKEN` empty for an unauthenticated loopback setup. For a non-loopback ML host, configure the same secret in the API and ML processes.
- The frontend uses `VITE_API_BASE_URL=http://localhost:3000/api/v1` by default.

### 2. Install dependencies and initialize the development database

Check that `DATABASE_URL` points to the intended local database before applying migrations. The seed creates demo users and sample records. Keep the seeded instance private.

```bash
(cd backend && npm ci && npx prisma migrate deploy && npx prisma generate && node prisma/seed.js)
(cd frontend && npm ci)
```

### 3. Start the services

Use a separate terminal for each service. Start the optional ML service first for model-backed screening.

**ML inference** · [Readiness](http://127.0.0.1:5001/health/ready)

```bash
python3 -m venv ml/.venv
ml/.venv/bin/pip install -r ml/requirements.txt
PYTHONPATH=. ML_HOST=127.0.0.1 ML_PORT=5001 ml/.venv/bin/python -m ml.service.app
```

**Backend API** · [Readiness](http://127.0.0.1:3000/health/ready)

```bash
cd backend && npm run dev
```

**Web console** · [Open localhost:5173](http://localhost:5173)

```bash
cd frontend && npm run dev
```

The backend can report `ready: true` and `degradedMode: true` together. Check the `ml` section of its readiness response to see whether model inference is available.

## Try a screening

1. Sign in with the admin email and password configured before seeding. Open **Administration → API Playground**.
2. Use the generated transaction ID and idempotency key. Enter ₹1,500, select **UPI** and **Mobile**, and submit the sandbox screening.
3. Inspect the recommendation, policy version and evaluation source. With ML online, look for the features that raised or lowered the score.
4. Submit the identical request again. The replay should return the same assessment ID. Change only the amount and reuse the key to see an HTTP `409` conflict.

Playground records stay separate from operational dashboard totals and bank transaction velocity. The playground uses the admin session, so you can try it without issuing a service key.

## How it works

A bank submits a payment using a scoped API key and an idempotency key. The backend derives features such as recent transaction activity, requests a score from the model and applies the active risk policy. If the model is unreachable or returns an incompatible result, deterministic rules take over.

```mermaid
flowchart TD
    Bank["Bank payment service"] -->|Screen payment| API["Node.js · Express API"]
    API -->|Request score| ML["FastAPI · Random Forest"]
    ML -->|Score and explanation| Policy["Versioned risk policy"]
    API -->|ML unavailable or incompatible| Rules["Fallback rules"]
    Rules --> Policy
    Policy -->|Recommendation| Bank
    Policy -->|Save assessment| DB[("PostgreSQL")]
    Bank -->|Outcome and verified feedback| API
    API -->|Reconcile records| DB
    UI["React investigation console"] <-->|Review and triage| API
```

### What a score of 85 means

The default policy asks the bank to verify a suspicious payment. An administrator can enable score-based declines and choose a threshold. The same score can therefore lead to different recommendations.

| Risk score | Default policy | With declines enabled at 71 |
| --- | --- | --- |
| 0–30 | `APPROVE` | `APPROVE` |
| 31–70 | `STEP_UP` | `STEP_UP` |
| 71–100 | `STEP_UP` | `DECLINE` |

A critical fallback safeguard can also recommend a decline. **A decline does not confirm fraud.** The screening recommendation, bank-reported payment outcome and verified fraud label are recorded separately.

For example, a score of **85** triggers `STEP_UP` under the default policy and `DECLINE` under the stricter policy. Restoring the default creates a new version. Replaying a request screened under the stricter policy still returns its original decline.

## Integrate a bank service

A deployment serves one bank. Each payment channel can use its own credential. Enable the bank integration and grant each credential only the scopes it needs. Keep service secrets on the bank backend.

| Endpoint | Required scope | Purpose |
| --- | --- | --- |
| `POST /api/v1/screening/evaluate` | `SCREENING_WRITE` | Screen a payment before execution. Include an `Idempotency-Key`. |
| `POST /api/v1/transactions/outcome` | `OUTCOME_WRITE` | Report what happened to the payment. |
| `POST /api/v1/transactions/feedback` | `FEEDBACK_WRITE` | Submit verified fraud or legitimacy evidence. |

### Example response

Selected fields from a request that needs extra authentication.

```json
{
  "success": true,
  "data": {
    "riskScore": 48,
    "riskClassification": "SUSPECTED",
    "screeningDecision": "STEP_UP",
    "requiresAuth": true,
    "paymentOutcome": "UNKNOWN",
    "verifiedFraudLabel": "UNKNOWN",
    "calibratedProbability": false
  }
}
```

The bank can request additional authentication while the payment outcome and fraud label remain unknown.

[Request examples and retries](docs/api/banking-integration.md) · [OpenAPI specification](docs/api/openapi.yaml) · [Credential rotation](docs/security/api-credentials.md)

## Repository guide

| Directory | Implementation |
| --- | --- |
| [frontend/src](frontend/src) | React, Vite, Tailwind CSS and Recharts. Start with the [routes](frontend/src/App.jsx). |
| [backend/src/modules](backend/src/modules) | Express services for screening, policy evaluation, investigations and reporting. |
| [backend/prisma](backend/prisma) | PostgreSQL schema, migrations and development seed. |
| [ml/service](ml/service) | FastAPI inference, model adapters, feature validation and TreeSHAP explanations. |
| [ml/training](ml/training) | Training code for the synthetic banking model. The IEEE-CIS XGBoost research model is inactive. |

The ML service verifies model artifacts against trusted checksums before loading them. The banking API accepts `Desktop` and `Tablet`, but those categories are outside the active model’s vocabulary and trigger conservative rules. Rate limits apply within a single backend process.

## Tests

**Backend unit tests and frontend checks**

```bash
(cd backend && npm run test:unit)
(cd frontend && npm run lint && npm run build)
```

**ML service**

```bash
PYTHONPATH=. ml/.venv/bin/pytest -v ml/tests/test_ml_service.py
ml/.venv/bin/pip check
```

**Database-backed integration tests**

> [!WARNING]
> Use only the isolated local test database in [backend/.env.example](backend/.env.example). Never run integration tests against `fin_guard_ai_dev`. Prisma reads `DATABASE_URL` for migrations.

The subshell below validates the test database with the repository’s [database guard](backend/tests/helpers/testDbGuard.js) before running Prisma. The override ends when the subshell exits.

```bash
(
  set -e
  cd backend
  test_url=$(DOTENV_CONFIG_QUIET=true node --input-type=module -e '
    import { assertSafeTestEnvironment } from "./tests/helpers/testDbGuard.js";
    assertSafeTestEnvironment();
    process.stdout.write(process.env.TEST_DATABASE_URL);
  ')
  test -n "$test_url"
  export DATABASE_URL="$test_url" TEST_DATABASE_URL="$test_url"
  npx prisma migrate deploy
  npx prisma generate
  npm test
)
```

---

<p align="center"><strong><a href="docs/api/banking-integration.md">Banking API guide</a> &nbsp;·&nbsp; <a href="https://github.com/Yashmali39/FinGuard-AI/releases">Releases</a> &nbsp;·&nbsp; <a href="#start-here">Back to start</a></strong></p>
