import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import env from "../config/env.js";

/**
 * Single-process rate limiters for Phase 2.
 * Note: These operate per Node.js application process; Redis-backed distributed
 * rate limiting belongs to Phase 5.
 */
const buildLimiter = ({ windowMs, max, keyFn, message, errorCode }) =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: keyFn,
    handler: (req, res) => {
      if (req.integrationMeta) {
        req.integrationMeta.errorCode = errorCode;
        req.integrationMeta.resultCategory = "RATE_LIMITED";
      }
      res.status(429).json({
        success: false,
        message,
        errorCode,
        correlationId: req.requestId,
      });
    },
  });

export const preAuthIntegrationLimiter = buildLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_UNAUTH_MAX,
  keyFn: (req) => ipKeyGenerator(req.ip || "127.0.0.1"),
  message: "Too many integration requests from this network source. Please retry later.",
  errorCode: "PRE_AUTH_RATE_LIMIT_EXCEEDED",
});

export const screeningRateLimiter = buildLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_SCREENING_MAX,
  keyFn: (req) =>
    req.serviceCredential?.id
      ? `cred:${req.serviceCredential.id}:screening`
      : ipKeyGenerator(req.ip || "127.0.0.1"),
  message: "Screening rate limit exceeded for this service credential.",
  errorCode: "SCREENING_RATE_LIMIT_EXCEEDED",
});

export const outcomeRateLimiter = buildLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_OUTCOME_MAX,
  keyFn: (req) =>
    req.serviceCredential?.id
      ? `cred:${req.serviceCredential.id}:outcome`
      : ipKeyGenerator(req.ip || "127.0.0.1"),
  message: "Payment outcome rate limit exceeded for this service credential.",
  errorCode: "OUTCOME_RATE_LIMIT_EXCEEDED",
});

export const feedbackRateLimiter = buildLimiter({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_FEEDBACK_MAX,
  keyFn: (req) =>
    req.serviceCredential?.id
      ? `cred:${req.serviceCredential.id}:feedback`
      : ipKeyGenerator(req.ip || "127.0.0.1"),
  message: "Fraud feedback rate limit exceeded for this service credential.",
  errorCode: "FEEDBACK_RATE_LIMIT_EXCEEDED",
});
