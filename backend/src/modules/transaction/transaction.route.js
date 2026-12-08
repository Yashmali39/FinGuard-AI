import express from "express";
import {
  saveTransaction,
  getAllTransactions,
  getTransactionById,
  uploadTransactions,
  submitPaymentOutcome,
  submitFraudFeedback,
} from "./transaction.controller.js";
import { validateRequest, validateQuery } from "../../middleware/validateRequest.js";
import {
  createTransactionSchema,
  transactionQuerySchema,
  paymentOutcomeSchema,
  fraudFeedbackSchema,
} from "./transaction.validation.js";
import authorize from "../../middleware/authorize.js";
import verifyToken from "../../middleware/verifyToken.js";
import {
  verifyServiceCredential,
  requireScope,
} from "../../middleware/serviceAuth.js";
import {
  preAuthIntegrationLimiter,
  outcomeRateLimiter,
  feedbackRateLimiter,
} from "../../middleware/rateLimiters.js";
import { trackIntegrationRequest } from "../../middleware/integrationLogger.js";
import csvUpload from "../../middleware/upload.js";

const router = express.Router();

// Service-to-service payment outcome reconciliation (remains available when screening is paused)
router.post(
  "/outcome",
  trackIntegrationRequest("PAYMENT_OUTCOME"),
  preAuthIntegrationLimiter,
  verifyServiceCredential({ requireIntegrationEnabled: false }),
  requireScope("OUTCOME_WRITE"),
  outcomeRateLimiter,
  validateRequest(paymentOutcomeSchema),
  submitPaymentOutcome
);

// Service-to-service verified fraud feedback reporting
router.post(
  "/feedback",
  trackIntegrationRequest("FRAUD_FEEDBACK"),
  preAuthIntegrationLimiter,
  verifyServiceCredential({ requireIntegrationEnabled: false }),
  requireScope("FEEDBACK_WRITE"),
  feedbackRateLimiter,
  validateRequest(fraudFeedbackSchema),
  submitFraudFeedback
);

// Historical transaction ingestion (ADMIN & MANAGER only; cannot set screening decisions or payment outcomes)
router.post(
  "/",
  verifyToken,
  authorize("ADMIN", "MANAGER"),
  validateRequest(createTransactionSchema),
  saveTransaction
);

router.post(
  "/upload",
  verifyToken,
  authorize("ADMIN", "MANAGER"),
  csvUpload.single("file"),
  uploadTransactions
);

router.get(
  "/",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  validateQuery(transactionQuerySchema),
  getAllTransactions
);

router.get(
  "/:id",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  getTransactionById
);

export default router;
