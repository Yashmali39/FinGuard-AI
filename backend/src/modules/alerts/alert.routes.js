import express from "express";
import { getAllAlerts, getAlertById, updateAlert } from "./alert.controller.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";

const router = express.Router();

router.get(
  "/",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  getAllAlerts
);

router.get(
  "/:id",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  getAlertById
);

router.patch(
  "/:id",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  updateAlert
);

export default router;
