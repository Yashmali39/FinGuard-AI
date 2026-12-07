import express from "express";
import {
  getAccounts,
  getAccountDetails,
  getAccountTransactions,
  initiateTransfer,
  confirmStepUp,
} from "./bank.controller.js";

const router = express.Router();

// Dummy Bank Simulator Public APIs
router.get("/accounts", getAccounts);
router.get("/accounts/:accountNumber", getAccountDetails);
router.get("/transactions/:accountNumber", getAccountTransactions);
router.post("/transfer", initiateTransfer);
router.post("/transfer/confirm-otp", confirmStepUp);

export default router;
