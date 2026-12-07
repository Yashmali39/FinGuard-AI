import express from "express";
import {
  getAllCases,
  getCaseById,
  updateCase,
  addNote,
} from "./investigation.controller.js";
import verifyToken from "../../middleware/verifyToken.js";
import authorize from "../../middleware/authorize.js";

const router = express.Router();

router.get(
  "/",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  getAllCases
);

router.get(
  "/:id",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  getCaseById
);

router.patch(
  "/:id",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  updateCase
);

router.post(
  "/:id/notes",
  verifyToken,
  authorize("ADMIN", "MANAGER", "ANALYST"),
  addNote
);

export default router;
