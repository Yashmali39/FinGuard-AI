import * as dashboardService from "./dashboard.service.js";
import asyncHandler from "../../utils/asyncHandler.js";

const dashboardSummary = asyncHandler(async (req, res) => {
  const summary = await dashboardService.dashboardSummary(req.query);

  res.status(200).json({
    success: true,
    message: "Dashboard summary fetched successfully",
    data: summary,
  });
});

const riskDistribution = asyncHandler(async (req, res) => {
  const distribution = await dashboardService.riskDistribution(req.query);

  res.status(200).json({
    success: true,
    message: "Risk distribution fetched successfully",
    data: distribution,
  });
});

const fraudTrends = asyncHandler(async (req, res) => {
  const trends = await dashboardService.fraudTrends(req.query);

  res.status(200).json({
    success: true,
    message: "Fraud trends fetched successfully",
    data: trends,
  });
});

export {
  dashboardSummary,
  riskDistribution,
  fraudTrends,
};
