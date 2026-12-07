import asyncHandler from "../../utils/asyncHandler.js";
import * as reportService from "./report.service.js";

export const getExecutiveReport = asyncHandler(async (req, res) => {
  const data = await reportService.getExecutiveReport();
  res.status(200).json({
    success: true,
    data,
  });
});

export const getFraudByType = asyncHandler(async (req, res) => {
  const data = await reportService.getFraudByType();
  res.status(200).json({
    success: true,
    data,
  });
});

export const getAnalystWorkload = asyncHandler(async (req, res) => {
  const data = await reportService.getAnalystWorkload();
  res.status(200).json({
    success: true,
    data,
  });
});
