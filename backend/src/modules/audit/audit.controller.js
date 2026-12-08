import asyncHandler from "../../utils/asyncHandler.js";
import * as auditService from "./audit.service.js";

export const getAuditLogs = asyncHandler(async (req, res) => {
  const result = await auditService.listAuditLogs(req.validatedQuery || req.query);
  res.status(200).json({
    success: true,
    data: result.logs,
    pagination: result.pagination,
  });
});

export const getIntegrationLogs = asyncHandler(async (req, res) => {
  const result = await auditService.listIntegrationRequestLogs(
    req.validatedQuery || req.query
  );
  res.status(200).json({
    success: true,
    data: result.logs,
    pagination: result.pagination,
  });
});
