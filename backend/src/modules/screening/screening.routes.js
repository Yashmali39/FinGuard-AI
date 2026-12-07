import express from "express";
import { evaluateScreening, verifyOtp } from "./screening.controller.js";

const router = express.Router();

/**
 * Public/Banking Integration Screening Gateway
 * Serves as the high-throughput screening intermediary for banking platforms.
 */
router.post("/evaluate", evaluateScreening);
router.post("/verify-otp", verifyOtp);

export default router;
