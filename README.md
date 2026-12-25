<div align="center">

# FinGuard AI

**Transaction screening and fraud investigation for a single bank**

[How it works](#how-it-works) · [Run locally](#run-locally) · [Try a screening](#try-a-screening) · [Banking API](docs/api/banking-integration.md) · [Tests](#tests)

</div>

FinGuard AI screens an INR payment before the bank processes it. It returns a recommendation, a risk score and the reasons behind the decision. The bank handles customer authentication and payment execution. Investigators can review alerts, trace the policy applied to a transaction and compare recommendations with verified feedback.

> [!IMPORTANT]
> **Sandbox only.** The active Random Forest was trained on synthetic data. A score of 85 is a risk signal, not an 85% probability of fraud. The model has not been validated for live financial decisions.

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

Each assessment retains its policy version. Restoring a policy creates a new version, and replaying an earlier request returns its original assessment.

### Inside the console

| Workspace | What you can do |
| --- | --- |
| Transactions | Inspect scores, reason codes, evaluation sources and TreeSHAP feature contributions when available. |
| Alerts and investigations | Triage alerts, review assigned cases and record investigation notes. Cases under investigation remain in the open backlog. |
| Risk policy | Preview threshold changes, activate a policy with an audit reason and restore a historical configuration. |
| Reports | Compare screening decisions with payment outcomes. Classification metrics use eligible ML assessments with verified, non-conflicting feedback. |
| Bank integration | Manage scoped credentials, review request and audit logs, and submit isolated playground requests. |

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

## Integrate a bank service

A deployment serves one bank. Each payment channel can use its own credential. Enable the bank integration and grant each credential only the scopes it needs. Keep service secrets on the bank backend.

| Endpoint | Required scope | Purpose |
| --- | --- | --- |
| `POST /api/v1/screening/evaluate` | `SCREENING_WRITE` | Screen a payment before execution. Include an `Idempotency-Key`. |
| `POST /api/v1/transactions/outcome` | `OUTCOME_WRITE` | Report what happened to the payment. |
| `POST /api/v1/transactions/feedback` | `FEEDBACK_WRITE` | Submit verified fraud or legitimacy evidence. |

<details>
<summary>Example screening response · selected fields</summary>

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

</details>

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
