# FinGuard AI — API Credential Security & Rotation Guide

## Credential Format

```text
fg_test_<8-hex-key-id>_<64-hex-secret>
```

- `keyPrefix` (`fg_test_<8-hex-key-id>`): Non-secret indexed lookup identifier stored in `ApiCredential.keyPrefix`.
- `<64-hex-secret>`: 256-bit cryptographically random secret generated via `crypto.randomBytes(32)`.

## Keyed Digest Storage (`API_KEY_PEPPER`)

FinGuard **never** stores raw API keys in PostgreSQL, logs, or frontend storage.

- Every credential is hashed using **HMAC-SHA256** keyed by `API_KEY_PEPPER` (minimum 32 characters, required explicitly in environment configuration with zero unkeyed fallback).
- Verification uses `crypto.timingSafeEqual` over equal-length digest buffers.

### `API_KEY_PEPPER` Rotation Implications

- Because `ApiCredential.keyHash` stores `HMAC-SHA256(API_KEY_PEPPER, rawKey)`, changing `API_KEY_PEPPER` invalidates all previously issued credentials immediately.
- Before rotating `API_KEY_PEPPER` in an operational environment, coordinate a maintenance window to update `API_KEY_PEPPER`, restart the backend, and issue fresh credentials for each internal banking service.

## Credential Lifecycle & Least Privilege

- **One-Time Display:** The plaintext `rawKey` is returned once in the `POST /api/v1/integration/credentials` or `POST /api/v1/integration/credentials/:id/rotate` response and must never be persisted in browser `localStorage`.
- **Immediate Replacement on Rotation (Row-Locked):** Rotating an `ACTIVE` credential acquires a `FOR UPDATE` row lock, conditionally transitions the previous record `ACTIVE -> ROTATED` (`revokedAt = now()`), creates a linked successor preserving `serviceIdentity` and `scopes`, and logs `API_CREDENTIAL_ROTATED` in `AuditLog`. Competing rotation and revocation calls cannot both succeed.
- **In-Flight Request Policy:** Credentials are verified at request entry in `verifyServiceCredential`. Any HTTP request that has already passed entry authentication completes its current operation, while all subsequent requests or retries using the rotated or revoked key immediately receive `401 Unauthorized`.
- **Service Identity Isolation:** Independently provisioned services receive distinct `serviceIdentity` values (enforced unique on manual entry or auto-suffixed when derived from `name`), which scope `IdempotencyRecord` keys by `(namespace, serviceIdentity, operation, idempotencyKey)` and survive credential rotation.
- **Scopes:**
  - `SCREENING_WRITE`: `POST /api/v1/screening/evaluate`
  - `OUTCOME_WRITE`: `POST /api/v1/transactions/outcome`
  - `FEEDBACK_WRITE`: `POST /api/v1/transactions/feedback`
- **No Cross-Boundary Access:** Service credentials cannot access `/api/v1/users`, `/api/v1/cases`, `/api/v1/integration/*`, or `/api/v1/audit-logs`. Human JWTs cannot authenticate to external service endpoints.
