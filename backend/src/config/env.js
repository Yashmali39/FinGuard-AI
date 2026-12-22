import dotenv from "dotenv";

dotenv.config();

const requiredEnv = [
  "JWT_SECRET",
  "DATABASE_URL",
  "DEFAULT_ADMIN_EMAIL",
  "DEFAULT_ADMIN_PASSWORD",
];

for (const key of requiredEnv) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parseAllowedOrigins = () => {
  const configured = [];
  if (process.env.ALLOWED_ORIGINS) {
    for (const origin of process.env.ALLOWED_ORIGINS.split(",")) {
      const trimmed = origin.trim();
      if (trimmed) configured.push(trimmed);
    }
  }
  if (process.env.CLIENT_URL) {
    const trimmed = process.env.CLIENT_URL.trim();
    if (trimmed && !configured.includes(trimmed)) {
      configured.push(trimmed);
    }
  }
  if (configured.length === 0 && process.env.NODE_ENV !== "production") {
    return ["http://localhost:5173", "http://127.0.0.1:5173"];
  }
  return configured;
};

export const getApiKeyPepper = () => {
  const pepper = process.env.API_KEY_PEPPER;
  if (!pepper || pepper.trim().length < 32) {
    throw new Error(
      "API_KEY_PEPPER must be explicitly configured with at least 32 characters for HMAC-SHA256 API key hashing."
    );
  }
  return pepper;
};

const port = parsePositiveInt(process.env.PORT, 3000);

const env = {
  NODE_ENV: process.env.NODE_ENV || "development",
  HOST: process.env.HOST || "0.0.0.0",
  PORT: port,
  DATABASE_URL: process.env.DATABASE_URL,
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL || null,
  CLIENT_URL: process.env.CLIENT_URL || "",
  ALLOWED_ORIGINS: parseAllowedOrigins(),
  PUBLIC_API_BASE_URL:
    (process.env.PUBLIC_API_BASE_URL || "").replace(/\/+$/, "") ||
    (process.env.NODE_ENV !== "production" ? `http://localhost:${port}/api/v1` : ""),
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "1d",
  DEFAULT_ADMIN_EMAIL: process.env.DEFAULT_ADMIN_EMAIL,
  DEFAULT_ADMIN_PASSWORD: process.env.DEFAULT_ADMIN_PASSWORD,
  ML_SERVICE_URL: (process.env.ML_SERVICE_URL || "http://127.0.0.1:5001").replace(/\/+$/, ""),
  ML_REQUEST_TIMEOUT_MS: parsePositiveInt(process.env.ML_REQUEST_TIMEOUT_MS, 2000),
  ML_INTERNAL_TOKEN: process.env.ML_INTERNAL_TOKEN ? process.env.ML_INTERNAL_TOKEN.trim() || null : null,
  SCREENING_HOUR_TIMEZONE: process.env.SCREENING_HOUR_TIMEZONE || "Asia/Kolkata",
  RATE_LIMIT_WINDOW_MS: parsePositiveInt(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
  RATE_LIMIT_SCREENING_MAX: parsePositiveInt(process.env.RATE_LIMIT_SCREENING_MAX, 120),
  RATE_LIMIT_OUTCOME_MAX: parsePositiveInt(process.env.RATE_LIMIT_OUTCOME_MAX, 180),
  RATE_LIMIT_FEEDBACK_MAX: parsePositiveInt(process.env.RATE_LIMIT_FEEDBACK_MAX, 120),
  RATE_LIMIT_UNAUTH_MAX: parsePositiveInt(process.env.RATE_LIMIT_UNAUTH_MAX, 60),
  IDEMPOTENCY_LEASE_MS: parsePositiveInt(process.env.IDEMPOTENCY_LEASE_MS, 30_000),
  IDEMPOTENCY_WAIT_MS: parsePositiveInt(process.env.IDEMPOTENCY_WAIT_MS, 3_000),
};

if (env.NODE_ENV === "production") {
  getApiKeyPepper();
}

export default env;
