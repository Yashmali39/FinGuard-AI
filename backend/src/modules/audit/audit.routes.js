import express from "express";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";
import { getAuditLogs } from "./audit.controller.js";

const router = express.Router();

// Audit logs are strictly read-only and ADMIN-only (immutable via application API)
router.get("/", verifyToken, authorize("ADMIN"), getAuditLogs);

export default router;
