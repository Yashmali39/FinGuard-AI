import express from "express";
import { z } from "zod";
import {
  getExecutiveReport,
  getFraudByType,
  getAnalystWorkload,
  getModelPerformance,
} from "./report.controller.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";
import { validateQuery } from "../../middleware/validateRequest.js";

const reportDateQuerySchema = z.object({
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
});

const modelPerformanceQuerySchema = z.object({
  startDate: z.string().trim().optional(),
  endDate: z.string().trim().optional(),
  modelVersion: z.string().trim().optional(),
  policyVersion: z.coerce.number().int().positive().optional(),
});

const router = express.Router();

router.get(
  "/summary",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  validateQuery(reportDateQuerySchema),
  getExecutiveReport
);
router.get(
  "/fraud-by-type",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  validateQuery(reportDateQuerySchema),
  getFraudByType
);
router.get(
  "/analyst-workload",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  validateQuery(reportDateQuerySchema),
  getAnalystWorkload
);
router.get(
  "/model-performance",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  validateQuery(modelPerformanceQuerySchema),
  getModelPerformance
);

export default router;
