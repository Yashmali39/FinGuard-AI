import asyncHandler from "../../utils/asyncHandler.js";
import ApiError from "../../utils/ApiError.js";
import * as screeningService from "./screening.service.js";
import { validateIdempotencyHeader } from "./screening.validation.js";

export const evaluateExternalScreening = asyncHandler(async (req, res) => {
  const idempotencyKey = validateIdempotencyHeader(req.headers["idempotency-key"]);
  if (!idempotencyKey) {
    req.integrationMeta.errorCode = "IDEMPOTENCY_KEY_REQUIRED";
    throw new ApiError(
      400,
      "Valid Idempotency-Key header (4-128 characters) is required for screening requests.",
      { errorCode: "IDEMPOTENCY_KEY_REQUIRED" }
    );
  }

  const result = await screeningService.screenTransaction(req.body, {
    isSandbox: false,
    idempotencyKey,
    serviceCredential: req.serviceCredential,
    operation: "POST /api/v1/screening/evaluate",
  });

  req.integrationMeta.transactionRef = result.externalTransactionId;
  req.integrationMeta.assessmentRef = result.assessmentId;
  req.integrationMeta.isReplay = Boolean(result.isReplay);
  if (result.isFallback && !result.isReplay) {
    req.integrationMeta.resultCategory = "DEGRADED_ML";
  }

  res.status(200).json({
    success: true,
    message: result.isReplay
      ? "Screening assessment replayed idempotently"
      : "Transaction screened successfully",
    data: result,
  });
});

export const evaluateSandboxScreening = asyncHandler(async (req, res) => {
  const rawHeader = req.headers["idempotency-key"];
  let idempotencyKey = null;
  if (rawHeader !== undefined) {
    idempotencyKey = validateIdempotencyHeader(rawHeader);
    if (!idempotencyKey) {
      throw new ApiError(
        400,
        "Idempotency-Key header must be 4-128 alphanumeric, dot, colon, underscore, or hyphen characters.",
        { errorCode: "INVALID_IDEMPOTENCY_KEY" }
      );
    }
  }

  const result = await screeningService.screenTransaction(req.body, {
    isSandbox: true,
    idempotencyKey,
    adminUser: req.user,
    operation: "POST /api/v1/screening/sandbox/evaluate",
  });

  res.status(200).json({
    success: true,
    message: result.isReplay
      ? "Sandbox screening assessment replayed idempotently"
      : "Sandbox transaction screened successfully",
    data: result,
  });
});
