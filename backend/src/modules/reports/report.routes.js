import express from "express";
import {
  getExecutiveReport,
  getFraudByType,
  getAnalystWorkload,
} from "./report.controller.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";

const router = express.Router();

router.get("/summary", verifyToken, authorize("ADMIN", "MANAGER", "ANALYST"), getExecutiveReport);
router.get("/fraud-by-type", verifyToken, authorize("ADMIN", "MANAGER", "ANALYST"), getFraudByType);
router.get("/analyst-workload", verifyToken, authorize("ADMIN", "MANAGER", "ANALYST"), getAnalystWorkload);

export default router;
