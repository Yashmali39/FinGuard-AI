import asyncHandler from "../../utils/asyncHandler.js";
import * as integrationService from "./integration.service.js";
import { getIntegrationLogs } from "../audit/audit.controller.js";

export const getBankConfig = asyncHandler(async (req, res) => {
  const data = await integrationService.getBankConfig();
  res.status(200).json({
    success: true,
    data,
  });
});

export const upsertBankConfig = asyncHandler(async (req, res) => {
  const data = await integrationService.upsertBankConfig(
    req.body,
    req.user,
    req.requestId
  );
  res.status(200).json({
    success: true,
    message: "Bank integration configuration saved",
    data,
  });
});

export const updateIntegrationStatus = asyncHandler(async (req, res) => {
  const data = await integrationService.updateIntegrationStatus(
    req.body.isEnabled,
    req.user,
    req.requestId
  );
  res.status(200).json({
    success: true,
    message: `Bank integration ${req.body.isEnabled ? "activated" : "deactivated"}`,
    data,
  });
});

export const listCredentials = asyncHandler(async (req, res) => {
  const credentials = await integrationService.listCredentials(req.query);
  res.status(200).json({
    success: true,
    data: credentials,
  });
});

export const createCredential = asyncHandler(async (req, res) => {
  const result = await integrationService.createCredential(
    req.body,
    req.user,
    req.requestId
  );
  res.status(201).json({
    success: true,
    message:
      "API credential generated. Copy the secret now; it cannot be retrieved again.",
    data: result,
  });
});

export const rotateCredential = asyncHandler(async (req, res) => {
  const result = await integrationService.rotateCredential(
    req.params.id,
    req.body,
    req.user,
    req.requestId
  );
  res.status(200).json({
    success: true,
    message:
      "API credential rotated. The previous key is immediately invalid; copy the new secret now.",
    data: result,
  });
});

export const revokeCredential = asyncHandler(async (req, res) => {
  const credential = await integrationService.revokeCredential(
    req.params.id,
    req.user,
    req.requestId
  );
  res.status(200).json({
    success: true,
    message: "API credential revoked",
    data: credential,
  });
});

export { getIntegrationLogs };
