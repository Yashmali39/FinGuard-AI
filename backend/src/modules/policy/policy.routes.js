import express from "express";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { updateActivePolicySchema, restorePolicySchema } from "./policy.validation.js";
import {
  getActivePolicy,
  listPolicies,
  updateActivePolicy,
  restorePolicy,
} from "./policy.controller.js";

const router = express.Router();

// Reading the currently active policy is available to authenticated operations staff
router.get("/active", verifyToken, getActivePolicy);

// Policy history & mutations are strictly ADMIN-only
router.get("/", verifyToken, authorize("ADMIN"), listPolicies);
router.put(
  "/active",
  verifyToken,
  authorize("ADMIN"),
  validateRequest(updateActivePolicySchema),
  updateActivePolicy
);
router.post(
  "/:id/restore",
  verifyToken,
  authorize("ADMIN"),
  validateRequest(restorePolicySchema),
  restorePolicy
);

export default router;
