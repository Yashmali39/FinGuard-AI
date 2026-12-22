import asyncHandler from "../../utils/asyncHandler.js";
import * as reportService from "./report.service.js";

export const getExecutiveReport = asyncHandler(async (req, res) => {
  const data = await reportService.getExecutiveReport(req.validatedQuery || req.query);
  res.status(200).json({
    success: true,
    data,
  });
});

export const getFraudByType = asyncHandler(async (req, res) => {
  const data = await reportService.getFraudByType(req.validatedQuery || req.query);
  res.status(200).json({
    success: true,
    data,
  });
});

export const getAnalystWorkload = asyncHandler(async (req, res) => {
  const data = await reportService.getAnalystWorkload(req.validatedQuery || req.query);
  res.status(200).json({
    success: true,
    data,
  });
});

export const getModelPerformance = asyncHandler(async (req, res) => {
  const data = await reportService.getModelPerformanceReport(
    req.validatedQuery || req.query
  );
  res.status(200).json({
    success: true,
    data,
  });
});
