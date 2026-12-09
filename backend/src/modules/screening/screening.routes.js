import express from "express";
import {
  evaluateExternalScreening,
  evaluateSandboxScreening,
} from "./screening.controller.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";
import {
  verifyServiceCredential,
  requireScope,
} from "../../middleware/serviceAuth.js";
import {
  preAuthIntegrationLimiter,
  screeningRateLimiter,
} from "../../middleware/rateLimiters.js";
import { trackIntegrationRequest } from "../../middleware/integrationLogger.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import {
  externalScreeningSchema,
  sandboxScreeningSchema,
} from "./screening.validation.js";

const router = express.Router();

/**
 * External Service-to-Service Screening Endpoint
 * Requires scoped service credential (SCREENING_WRITE) and Idempotency-Key header.
 */
router.post(
  "/evaluate",
  trackIntegrationRequest("SCREENING_EVALUATE"),
  preAuthIntegrationLimiter,
  verifyServiceCredential({ requireIntegrationEnabled: true }),
  requireScope("SCREENING_WRITE"),
  screeningRateLimiter,
  validateRequest(externalScreeningSchema),
  evaluateExternalScreening
);

/**
 * Internal ADMIN-only Sandbox Playground Screening Endpoint
 * Uses human JWT authentication and isolates records under isSandbox=true.
 */
router.post(
  "/sandbox/evaluate",
  verifyToken,
  authorize("ADMIN"),
  validateRequest(sandboxScreeningSchema),
  evaluateSandboxScreening
);

export default router;
