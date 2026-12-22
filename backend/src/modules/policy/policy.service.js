import prisma from "../../lib/prisma.js";
import ApiError from "../../utils/ApiError.js";
import { recordAuditLog } from "../audit/audit.service.js";

const POLICY_INCLUDE = {
  createdBy: {
    select: { id: true, name: true, email: true, userId: true },
  },
  restoredFromPolicy: {
    select: { id: true, version: true, name: true },
  },
};

export const isValidPolicyConfiguration = (policy) => {
  if (!policy || typeof policy !== "object") return false;
  if (!Number.isInteger(policy.suspicionThreshold)) return false;
  if (policy.suspicionThreshold < 1 || policy.suspicionThreshold > 100) return false;

  if (policy.scoreBasedDeclineEnabled) {
    if (!Number.isInteger(policy.declineThreshold)) return false;
    if (policy.declineThreshold <= policy.suspicionThreshold || policy.declineThreshold > 100) {
      return false;
    }
  } else if (policy.declineThreshold !== null && policy.declineThreshold !== undefined) {
    if (
      !Number.isInteger(policy.declineThreshold) ||
      policy.declineThreshold <= policy.suspicionThreshold ||
      policy.declineThreshold > 100
    ) {
      return false;
    }
  }
  return true;
};

/**
 * Resolves the single authoritative active RiskPolicy snapshot.
 * Never falls back silently to a permissive default if missing or invalid.
 */
export const getActiveRiskPolicy = async (dbClient = prisma) => {
  const state = await dbClient.riskPolicyState.findUnique({
    where: { singletonKey: "DEFAULT" },
    include: {
      activePolicy: {
        include: POLICY_INCLUDE,
      },
    },
  });

  const policy = state?.activePolicy;
  if (!policy || !policy.isActive || !isValidPolicyConfiguration(policy)) {
    throw new ApiError(
      503,
      "Active risk policy configuration is missing or invalid.",
      { errorCode: "RISK_POLICY_UNAVAILABLE", retryable: false }
    );
  }

  return policy;
};

export const listRiskPolicies = async ({ page = 1, limit = 20 } = {}) => {
  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const skip = (safePage - 1) * safeLimit;

  const [activePolicy, policies, total] = await Promise.all([
    getActiveRiskPolicy(),
    prisma.riskPolicy.findMany({
      include: POLICY_INCLUDE,
      orderBy: { version: "desc" },
      skip,
      take: safeLimit,
    }),
    prisma.riskPolicy.count(),
  ]);

  return {
    activePolicy,
    policies,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
};

export const activateNewRiskPolicy = async (
  payload,
  adminUser,
  correlationId = null
) => {
  if (!adminUser?.id) {
    throw new ApiError(403, "Valid administrator identity is required to update risk policies.", {
      errorCode: "ADMIN_REQUIRED",
    });
  }

  const normalized = {
    name: payload.name || "Custom Sandbox Risk Policy",
    suspicionThreshold: payload.suspicionThreshold,
    scoreBasedDeclineEnabled: Boolean(payload.scoreBasedDeclineEnabled),
    declineThreshold:
      payload.declineThreshold !== undefined ? payload.declineThreshold : null,
    changeReason: payload.changeReason.trim(),
    restoredFromPolicyId: payload.restoredFromPolicyId || null,
  };

  if (!isValidPolicyConfiguration(normalized)) {
    throw new ApiError(400, "Invalid risk policy thresholds.", {
      errorCode: "INVALID_POLICY_THRESHOLDS",
    });
  }

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtextextended('risk_policy_activation', 0))
    `;

    const currentState = await tx.riskPolicyState.findUnique({
      where: { singletonKey: "DEFAULT" },
      include: { activePolicy: true },
    });

    const maxAgg = await tx.riskPolicy.aggregate({
      _max: { version: true },
    });
    const nextVersion = (maxAgg._max?.version || 0) + 1;
    const now = new Date();

    await tx.riskPolicy.updateMany({
      where: { isActive: true },
      data: { isActive: false },
    });

    const created = await tx.riskPolicy.create({
      data: {
        version: nextVersion,
        name: normalized.name,
        suspicionThreshold: normalized.suspicionThreshold,
        scoreBasedDeclineEnabled: normalized.scoreBasedDeclineEnabled,
        declineThreshold: normalized.declineThreshold,
        isActive: true,
        isSystemInit: false,
        changeReason: normalized.changeReason,
        restoredFromPolicyId: normalized.restoredFromPolicyId,
        createdById: adminUser.id,
        activatedAt: now,
      },
      include: POLICY_INCLUDE,
    });

    await tx.riskPolicyState.upsert({
      where: { singletonKey: "DEFAULT" },
      update: {
        activePolicyId: created.id,
      },
      create: {
        singletonKey: "DEFAULT",
        activePolicyId: created.id,
      },
    });

    await recordAuditLog(
      {
        eventType: normalized.restoredFromPolicyId
          ? "RISK_POLICY_RESTORED"
          : "RISK_POLICY_UPDATED",
        actorType: "USER",
        actorId: adminUser.id,
        actorLabel: `${adminUser.name} (${adminUser.userId})`,
        resourceType: "RiskPolicy",
        resourceId: created.id,
        summary: `${normalized.restoredFromPolicyId ? "Restored" : "Activated"} Risk Policy v${created.version} (suspicion>=${created.suspicionThreshold}, declineEnabled=${created.scoreBasedDeclineEnabled}${
          created.declineThreshold !== null ? `, decline>=${created.declineThreshold}` : ""
        })`,
        metadata: {
          previousPolicyVersion: currentState?.activePolicy?.version ?? null,
          newPolicyVersion: created.version,
          suspicionThreshold: created.suspicionThreshold,
          scoreBasedDeclineEnabled: created.scoreBasedDeclineEnabled,
          declineThreshold: created.declineThreshold,
          restoredFromPolicyId: created.restoredFromPolicyId,
          changeReason: created.changeReason,
        },
        correlationId,
      },
      tx
    );

    return created;
  });
};

export const restoreRiskPolicyVersion = async (
  policyId,
  changeReason,
  adminUser,
  correlationId = null
) => {
  const target = await prisma.riskPolicy.findUnique({
    where: { id: policyId },
  });

  if (!target) {
    throw new ApiError(404, "Target risk policy version not found.", {
      errorCode: "RISK_POLICY_NOT_FOUND",
    });
  }

  return activateNewRiskPolicy(
    {
      name: target.name,
      suspicionThreshold: target.suspicionThreshold,
      scoreBasedDeclineEnabled: target.scoreBasedDeclineEnabled,
      declineThreshold: target.declineThreshold,
      changeReason: `${changeReason} (restored from policy v${target.version})`,
      restoredFromPolicyId: target.id,
    },
    adminUser,
    correlationId
  );
};

/**
 * Authoritative bank control hook (Phase 3 extension point).
 * Returns no restrictions unless integrated with trusted bank restriction signals.
 * Never fabricates account status or blacklist records.
 */
export const evaluateAuthoritativeControls = () => ({
  blocked: false,
  reasonCodes: [],
  source: null,
});

/**
 * Evaluates a validated score + metadata against an immutable RiskPolicy snapshot.
 *
 * Score representation & rounding boundary rule (Phase 3):
 * - Policy thresholds are evaluated against the unrounded continuous score `rawRiskScore`
 *   (0.0 - 100.0) when available, preventing pre-policy rounding from unexpectedly crossing
 *   a threshold (e.g. 70.6 < 71 remains STEP_UP, not rounded to 71 before comparison).
 * - The integer API `riskScore` is derived via Math.round(continuousScore) and constrained
 *   never to contradict an uncrossed policy threshold boundary.
 * - Phase 3 DECLINE recommendations map legacy `prediction` to `SUSPICIOUS` (never `FRAUD`)
 *   with `riskClassification = SUSPECTED` and `verifiedFraudLabel = UNKNOWN`.
 */
export const evaluateHybridRiskDecision = ({
  scoreInfo,
  policy,
  authoritativeControls = evaluateAuthoritativeControls(),
}) => {
  if (!isValidPolicyConfiguration(policy)) {
    throw new ApiError(503, "Invalid or unavailable risk policy snapshot.", {
      errorCode: "RISK_POLICY_UNAVAILABLE",
    });
  }

  const continuousScore =
    typeof scoreInfo?.rawRiskScore === "number"
      ? scoreInfo.rawRiskScore
      : Number(scoreInfo?.riskScore);

  if (!Number.isFinite(continuousScore) || continuousScore < 0 || continuousScore > 100) {
    throw new ApiError(503, "Fraud evaluation produced an invalid risk score.", {
      errorCode: "INVALID_EVALUATION_SCORE",
      retryable: true,
    });
  }

  const policyReasonCodes = [];
  const isFallback = Boolean(scoreInfo.isFallback);
  const hasUnknownContext =
    Array.isArray(scoreInfo.unknownRiskIndicators) &&
    scoreInfo.unknownRiskIndicators.length > 0;
  const hasUnsupportedCategory = Boolean(scoreInfo.unsupportedCategory);
  const requiresConservativeStepUp = hasUnknownContext || hasUnsupportedCategory;
  const effectiveSuspicionThreshold = isFallback
    ? Math.min(31, policy.suspicionThreshold)
    : policy.suspicionThreshold;

  let decision;
  let riskClassification;

  // Authoritative Hybrid Policy Precedence (P3-A01 / P3-A02):
  // 1. Trusted authoritative bank restriction -> DECLINE
  // 2. Deterministic critical safety rule during fallback -> DECLINE
  // 3. Enabled score-based decline threshold -> DECLINE
  // 4. Missing context indicators or unsupported model category -> minimum STEP_UP
  // 5. Fallback score >= min(31, configured suspicionThreshold) -> STEP_UP
  // 6. Successful ML score >= configured suspicionThreshold -> STEP_UP
  // 7. Otherwise -> APPROVE
  if (authoritativeControls?.blocked) {
    decision = "DECLINE";
    riskClassification = "SUSPECTED";
    policyReasonCodes.push(
      ...(authoritativeControls.reasonCodes || ["AUTHORITATIVE_BANK_CONTROL"])
    );
  } else if (isFallback && scoreInfo.criticalRuleTriggered) {
    decision = "DECLINE";
    riskClassification = "SUSPECTED";
    policyReasonCodes.push("CRITICAL_FALLBACK_SAFEGUARD");
  } else if (
    policy.scoreBasedDeclineEnabled &&
    policy.declineThreshold !== null &&
    continuousScore >= policy.declineThreshold
  ) {
    decision = "DECLINE";
    riskClassification = "SUSPECTED";
    policyReasonCodes.push("POLICY_SCORE_DECLINE_THRESHOLD");
  } else if (requiresConservativeStepUp) {
    // Missing risk context or unsupported model category must never silently auto-approve
    decision = "STEP_UP";
    riskClassification = "SUSPECTED";
    policyReasonCodes.push("CONSERVATIVE_DEGRADATION_STEP_UP");
  } else if (isFallback && continuousScore >= effectiveSuspicionThreshold) {
    decision = "STEP_UP";
    riskClassification = "SUSPECTED";
    if (continuousScore < policy.suspicionThreshold) {
      policyReasonCodes.push("CONSERVATIVE_FALLBACK_STEP_UP_FLOOR");
    } else {
      policyReasonCodes.push(
        policy.scoreBasedDeclineEnabled
          ? "SUSPECTED_STEP_UP_BAND"
          : "VERIFICATION_FIRST_STEP_UP"
      );
    }
  } else if (!isFallback && continuousScore >= policy.suspicionThreshold) {
    decision = "STEP_UP";
    riskClassification = "SUSPECTED";
    policyReasonCodes.push(
      policy.scoreBasedDeclineEnabled
        ? "SUSPECTED_STEP_UP_BAND"
        : "VERIFICATION_FIRST_STEP_UP"
    );
  } else {
    decision = "APPROVE";
    riskClassification = "LOW_RISK";
    policyReasonCodes.push("LOW_RISK_BELOW_SUSPICION_THRESHOLD");
  }

  // Legacy-compatible prediction mapping: DECLINE is SUSPICIOUS, never confirmed FRAUD
  const prediction = riskClassification === "LOW_RISK" ? "SAFE" : "SUSPICIOUS";

  let apiRiskScore = Math.min(Math.max(Math.round(continuousScore), 0), 100);
  if (decision === "APPROVE" && apiRiskScore >= effectiveSuspicionThreshold) {
    apiRiskScore = Math.max(0, effectiveSuspicionThreshold - 1);
  } else if (
    decision === "STEP_UP" &&
    policy.scoreBasedDeclineEnabled &&
    policy.declineThreshold !== null &&
    apiRiskScore >= policy.declineThreshold
  ) {
    apiRiskScore = Math.max(effectiveSuspicionThreshold, policy.declineThreshold - 1);
  }

  const baseSignals = Array.isArray(scoreInfo.signalReasonCodes)
    ? scoreInfo.signalReasonCodes
    : Array.isArray(scoreInfo.reasonCodes)
      ? scoreInfo.reasonCodes
      : [];

  const combinedReasonCodes = Array.from(
    new Set([...baseSignals, ...policyReasonCodes])
  );

  return {
    riskScore: apiRiskScore,
    rawRiskScore: Number(continuousScore.toFixed(4)),
    riskClassification,
    prediction,
    decision,
    policyReasonCodes,
    reasonCodes: combinedReasonCodes,
    verifiedFraudLabel: "UNKNOWN",
  };
};
