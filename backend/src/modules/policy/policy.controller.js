import asyncHandler from "../../utils/asyncHandler.js";
import * as policyService from "./policy.service.js";

export const getActivePolicy = asyncHandler(async (_req, res) => {
  const policy = await policyService.getActiveRiskPolicy();
  res.status(200).json({
    success: true,
    data: policy,
  });
});

export const listPolicies = asyncHandler(async (req, res) => {
  const result = await policyService.listRiskPolicies(req.query);
  res.status(200).json({
    success: true,
    data: result,
  });
});

export const updateActivePolicy = asyncHandler(async (req, res) => {
  const created = await policyService.activateNewRiskPolicy(
    req.body,
    req.user,
    req.requestId || null
  );

  res.status(201).json({
    success: true,
    message: `Risk Policy v${created.version} activated successfully`,
    data: created,
  });
});

export const restorePolicy = asyncHandler(async (req, res) => {
  const created = await policyService.restoreRiskPolicyVersion(
    req.params.id,
    req.body.changeReason,
    req.user,
    req.requestId || null
  );

  res.status(201).json({
    success: true,
    message: `Restored configuration into new audited Risk Policy v${created.version}`,
    data: created,
  });
});
