const SENSITIVE_KEY_PATTERN =
  /^(authorization|password|token|jwt|secret|apikey|rawkey|keyhash|otp|cvv|cardnumber|pin|pepper|cookie)$/i;

const API_KEY_VALUE_PATTERN = /fg_test_[0-9a-f]{8}_[0-9a-f]{64}/gi;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9._-]+/gi;

export const redactSensitiveString = (value) => {
  if (typeof value !== "string") return value;
  return value
    .replace(API_KEY_VALUE_PATTERN, "[REDACTED_API_KEY]")
    .replace(BEARER_PATTERN, "Bearer [REDACTED]");
};

export const sanitizeForLogging = (input, depth = 0) => {
  if (depth > 5) return "[TRUNCATED]";
  if (input === null || input === undefined) return input;
  if (typeof input === "string") return redactSensitiveString(input);
  if (typeof input === "number" || typeof input === "boolean") return input;
  if (input instanceof Date) return input.toISOString();

  if (Array.isArray(input)) {
    return input.slice(0, 50).map((item) => sanitizeForLogging(item, depth + 1));
  }

  if (typeof input === "object") {
    const out = {};
    for (const [key, val] of Object.entries(input)) {
      if (SENSITIVE_KEY_PATTERN.test(key.replace(/[-_]/g, ""))) {
        out[key] = "[REDACTED]";
      } else {
        out[key] = sanitizeForLogging(val, depth + 1);
      }
    }
    return out;
  }

  return String(input);
};
