import asyncHandler from "../../utils/asyncHandler.js";
import * as alertService from "./alert.service.js";

export const getAllAlerts = asyncHandler(async (req, res) => {
  const result = await alertService.getAllAlerts(req.query);
  res.status(200).json({
    success: true,
    data: result.alerts,
    pagination: result.pagination,
  });
});

export const getAlertById = asyncHandler(async (req, res) => {
  const alert = await alertService.getAlertById(req.params.id);
  res.status(200).json({
    success: true,
    data: alert,
  });
});

export const updateAlert = asyncHandler(async (req, res) => {
  const alert = await alertService.updateAlert(req.params.id, req.body);
  res.status(200).json({
    success: true,
    message: "Alert updated successfully",
    data: alert,
  });
});
