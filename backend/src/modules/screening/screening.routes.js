import express from "express";
import { evaluateScreening } from "./screening.controller.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { evaluateScreeningSchema } from "./screening.validation.js";

const router = express.Router();

/**
 * Authenticated Transaction Screening Endpoint (Phase 1 Sandbox Access)
 * Evaluates inbound transaction payloads independently of any banking system.
 * External service-to-service API credentials will be introduced in Phase 2.
 */
router.post(
  "/evaluate",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  validateRequest(evaluateScreeningSchema),
  evaluateScreening
);

export default router;
