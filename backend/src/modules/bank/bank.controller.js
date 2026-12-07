import asyncHandler from "../../utils/asyncHandler.js";
import * as bankService from "./bank.service.js";

export const getAccounts = asyncHandler(async (req, res) => {
  const accounts = await bankService.getAccounts();
  res.status(200).json({
    success: true,
    data: accounts,
  });
});

export const getAccountDetails = asyncHandler(async (req, res) => {
  const account = await bankService.getAccountByNumber(req.params.accountNumber);
  res.status(200).json({
    success: true,
    data: account,
  });
});

export const getAccountTransactions = asyncHandler(async (req, res) => {
  const transactions = await bankService.getAccountTransactions(req.params.accountNumber);
  res.status(200).json({
    success: true,
    data: transactions,
  });
});

export const initiateTransfer = asyncHandler(async (req, res) => {
  const result = await bankService.initiateTransfer(req.body);
  res.status(result.decision === "DECLINE" ? 403 : 200).json({
    success: result.success,
    message: result.message,
    data: result,
  });
});

export const confirmStepUp = asyncHandler(async (req, res) => {
  const { transactionId, otp } = req.body;
  const result = await bankService.confirmStepUpTransfer({ transactionId, otp });
  res.status(200).json({
    success: true,
    message: result.message,
    data: result,
  });
});
