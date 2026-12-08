import asyncHandler from "../../utils/asyncHandler.js";
import * as transactionService from "./transaction.service.js";
import parseCsv from "../../utils/parseCsv.js";
import ApiError from "../../utils/ApiError.js";

const saveTransaction = asyncHandler(async (req, res) => {
  const transaction = await transactionService.saveTransaction(req.body);

  res.status(201).json({
    success: true,
    message: "Historical transaction saved successfully",
    data: transaction,
  });
});

const getAllTransactions = asyncHandler(async (req, res) => {
  const result = await transactionService.getAllTransactions(
    req.validatedQuery || req.query
  );

  res.status(200).json({
    success: true,
    message: "Transactions fetched successfully",
    data: result.transactions,
    pagination: result.pagination,
  });
});

const getTransactionById = asyncHandler(async (req, res) => {
  const transaction = await transactionService.getTransactionById(req.params.id);

  res.status(200).json({
    success: true,
    message: "Transaction fetched successfully",
    data: transaction,
  });
});

const uploadTransactions = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, "CSV file is required");
  }

  const records = parseCsv(req.file.buffer);
  const result = await transactionService.uploadTransactions(records);

  res.status(200).json({
    success: true,
    message: "CSV historical ingestion completed",
    data: result,
  });
});

const submitPaymentOutcome = asyncHandler(async (req, res) => {
  const result = await transactionService.recordPaymentOutcome(
    req.body,
    req.serviceCredential,
    req.requestId
  );

  req.integrationMeta.transactionRef = result.externalTransactionId;
  req.integrationMeta.assessmentRef = result.assessmentId;
  req.integrationMeta.isReplay = Boolean(result.isReplay);

  res.status(200).json({
    success: true,
    message: result.isReplay
      ? "Payment outcome event replayed idempotently"
      : "Payment outcome recorded successfully",
    data: result,
  });
});

const submitFraudFeedback = asyncHandler(async (req, res) => {
  const result = await transactionService.recordFraudFeedback(
    req.body,
    req.serviceCredential,
    req.requestId
  );

  req.integrationMeta.transactionRef = result.externalTransactionId;
  req.integrationMeta.isReplay = Boolean(result.isReplay);

  res.status(result.isReplay ? 200 : 201).json({
    success: true,
    message: result.isReplay
      ? "Fraud feedback event replayed idempotently"
      : result.hasConflict
      ? "Conflicting fraud feedback preserved pending adjudication"
      : "Fraud feedback recorded successfully",
    data: result,
  });
});

export {
  saveTransaction,
  getAllTransactions,
  getTransactionById,
  uploadTransactions,
  submitPaymentOutcome,
  submitFraudFeedback,
};
