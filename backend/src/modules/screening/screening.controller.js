import asyncHandler from "../../utils/asyncHandler.js";
import * as screeningService from "./screening.service.js";
import ApiError from "../../utils/ApiError.js";

export const evaluateScreening = asyncHandler(async (req, res) => {
  if (!req.body || !req.body.amount || !req.body.senderAccountNumber || !req.body.receiverAccountNumber) {
    throw new ApiError(400, "Missing required screening fields: amount, senderAccountNumber, receiverAccountNumber.");
  }

  const result = await screeningService.screenTransaction(req.body);

  res.status(200).json({
    success: true,
    message: "Transaction screened successfully",
    data: result,
  });
});

export const verifyOtp = asyncHandler(async (req, res) => {
  const { transactionId, otp } = req.body;
  if (!transactionId || !otp) {
    throw new ApiError(400, "transactionId and otp are required");
  }

  const result = await screeningService.verifyStepUpOtp(transactionId, otp);

  res.status(200).json({
    success: true,
    message: result.message,
    data: result,
  });
});
