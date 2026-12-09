import express from "express";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import {
  bankConfigUpsertSchema,
  bankConfigStatusSchema,
  createCredentialSchema,
  rotateCredentialSchema,
} from "./integration.validation.js";
import {
  getBankConfig,
  upsertBankConfig,
  updateIntegrationStatus,
  listCredentials,
  createCredential,
  rotateCredential,
  revokeCredential,
  getIntegrationLogs,
} from "./integration.controller.js";

const router = express.Router();

// All bank integration configuration, credential management, and logs are ADMIN-only
router.use(verifyToken, authorize("ADMIN"));

router.get("/config", getBankConfig);
router.put("/config", validateRequest(bankConfigUpsertSchema), upsertBankConfig);
router.patch(
  "/config/status",
  validateRequest(bankConfigStatusSchema),
  updateIntegrationStatus
);

router.get("/credentials", listCredentials);
router.post(
  "/credentials",
  validateRequest(createCredentialSchema),
  createCredential
);
router.post(
  "/credentials/:id/rotate",
  validateRequest(rotateCredentialSchema),
  rotateCredential
);
router.post("/credentials/:id/revoke", revokeCredential);

router.get("/logs", getIntegrationLogs);

export default router;
