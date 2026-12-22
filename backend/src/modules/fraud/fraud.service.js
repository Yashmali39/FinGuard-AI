import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";
import { evaluateHybridRiskDecision } from "../policy/policy.service.js";

export const MODEL_SUPPORTED_TRANSACTION_TYPES = new Set([
  "CARD",
  "IMPS",
  "NEFT",
  "RTGS",
  "UPI",
]);

export const MODEL_SUPPORTED_DEVICE_TYPES = new Set(["ATM", "Mobile", "POS", "Web"]);

export const SUPPORTED_ML_FEATURE_SCHEMA_VERSIONS = new Set(["banking_features_v1.0"]);

export const CANONICAL_ML_FEATURE_ORDER = Object.freeze([
  "amount",
  "transactionType",
  "hour",
  "velocityLastHour",
  "amountSumLastHour",
  "isNewBeneficiary",
  "deviceType",
  "isForeignIp",
  "locationMismatch",
]);

export const DEFAULT_SANDBOX_FALLBACK_POLICY = Object.freeze({
  suspicionThreshold: 31,
  scoreBasedDeclineEnabled: false,
  declineThreshold: 71,
});

/**
 * Deterministic rule-based fraud scoring engine.
 * Used when:
 * 1) Python FastAPI ML service is offline/unready/invalid (`RULES_FALLBACK_V1`), or
 * 2) Essential risk context indicators are unknown/omitted (`CONSERVATIVE_DEGRADED_V1`), or
 * 3) Validated API categories (e.g. Desktop/Tablet) are outside the frozen model's vocabulary
 *    (`MODEL_FEATURE_UNSUPPORTED_CATEGORY`).
 *
 * Preserves Phase 2 critical rule safeguards (>= 500,000 INR, velocity >= 5,
 * foreign IP + new beneficiary + amount > 50,000 INR) and never fabricates confidence or SHAP explanations.
 */
export const scoreWithFallbackRules = (features, options = {}) => {
  const {
    unknownIndicators = [],
    unsupportedCategoryFields = [],
    mlUnavailableReason = null,
  } = options;

  const amount = Number(features.amount || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(
      503,
      "Unable to evaluate transaction fraud risk due to invalid evaluation features.",
      { errorCode: "EVALUATION_FEATURES_INVALID" }
    );
  }

  const velocity = Number(features.velocityLastHour || 0);
  const hour = Number(features.hour ?? 12);
  const isNewBeneficiary = Number(features.isNewBeneficiary || 0);
  const isForeignIp =
    features.isForeignIp === null || features.isForeignIp === undefined
      ? null
      : Number(features.isForeignIp);
  const locationMismatch =
    features.locationMismatch === null || features.locationMismatch === undefined
      ? null
      : Number(features.locationMismatch);

  const indicators = [];
  const reasonCodes = [];
  let score = 5;

  // 1. Transaction Velocity
  if (velocity >= 5) {
    score += 45;
    reasonCodes.push("HIGH_TRANSACTION_VELOCITY");
    indicators.push(`Severe transaction velocity: ${velocity} transactions in past 60 minutes`);
  } else if (velocity >= 3) {
    score += 25;
    reasonCodes.push("ELEVATED_TRANSACTION_VELOCITY");
    indicators.push(`Elevated transaction velocity: ${velocity} transactions in past 60 minutes`);
  } else if (velocity >= 1) {
    score += 10;
  }

  // 2. Amount Magnitude & Beneficiary Risk
  if (amount >= 500000) {
    score += 50;
    reasonCodes.push("CRITICAL_AMOUNT");
    indicators.push(
      `Critical transaction value exceeding ₹500,000 (Amount: ₹${amount.toLocaleString("en-IN")})`
    );
  } else if (amount >= 150000) {
    score += 30;
    reasonCodes.push("UNUSUAL_AMOUNT");
    indicators.push(`High transaction value (Amount: ₹${amount.toLocaleString("en-IN")})`);
  }

  if (amount >= 75000 && isNewBeneficiary === 1) {
    score += 30;
    reasonCodes.push("LARGE_NEW_BENEFICIARY_TRANSFER");
    indicators.push(
      `Large payment to newly added beneficiary: ₹${amount.toLocaleString("en-IN")}`
    );
  } else if (isNewBeneficiary === 1) {
    score += 12;
    reasonCodes.push("NEW_BENEFICIARY");
    indicators.push("Payment to first-time beneficiary account");
  }

  // 3. Odd Hours (1 AM - 5 AM)
  if (hour >= 1 && hour <= 5) {
    if (amount > 20000) {
      score += 25;
      reasonCodes.push("ODD_HOURS_HIGH_VALUE");
      indicators.push(`High-value transaction during unusual midnight hours (${hour}:00 AM)`);
    } else {
      score += 10;
    }
  }

  // 4. IP & Geolocation (explicit vs unknown)
  if (isForeignIp === 1) {
    score += 35;
    reasonCodes.push("FOREIGN_IP_RISK");
    indicators.push("Transaction initiated from foreign IP or anonymizing proxy");
  }

  if (locationMismatch === 1) {
    score += 20;
    reasonCodes.push("LOCATION_MISMATCH");
    indicators.push("Location mismatch between account registration and device location");
  }

  const missingList =
    unknownIndicators.length > 0
      ? unknownIndicators
      : [
          ...(isForeignIp === null ? ["isForeignIp"] : []),
          ...(locationMismatch === null ? ["locationMismatch"] : []),
        ];

  const hasUnknownIndicators = missingList.length > 0;
  const hasUnsupportedCategory = unsupportedCategoryFields.length > 0;

  if (hasUnknownIndicators) {
    // Conservative uncertainty surcharge so unknown risk indicators never auto-APPROVE
    score = Math.max(score + missingList.length * 15, 35);
    reasonCodes.push("UNKNOWN_RISK_CONTEXT");
    indicators.push(
      `Conservative degraded evaluation: missing risk indicator(s) [${missingList.join(", ")}] cannot be assumed safe`
    );
  }

  if (hasUnsupportedCategory) {
    // Enforce conservative minimum STEP_UP floor without inflating already-moderate scores into DECLINE
    score = Math.max(score, 35);
    reasonCodes.push("MODEL_FEATURE_UNSUPPORTED_CATEGORY");
    indicators.push(
      `Conservative degraded evaluation: category field(s) [${unsupportedCategoryFields.join(", ")}] (${features.deviceType}) are outside the trained ML vocabulary (ATM, Mobile, POS, Web)`
    );
  }

  if (mlUnavailableReason) {
    reasonCodes.push(mlUnavailableReason);
    indicators.push("ML service unavailable or incompatible; deterministic fallback rules applied");
  }

  const finalScore = Math.min(Math.max(score, 0), 100);

  // Critical deterministic fallback safeguards (retained per Phase 3 P3-A02; score>=71 removed)
  const criticalSafetyRule =
    amount >= 500000 ||
    velocity >= 5 ||
    (isForeignIp === 1 && isNewBeneficiary === 1 && amount > 50000);

  const isConstrainedDegradation = hasUnknownIndicators || hasUnsupportedCategory;
  const signalReasonCodes = Array.from(new Set(reasonCodes));
  const baseEvaluation = {
    success: true,
    riskScore: finalScore,
    rawRiskScore: finalScore,
    probability: null,
    fraudProbability: null,
    modelName: isConstrainedDegradation
      ? "conservative_degraded_rules"
      : "deterministic_fallback_rules",
    modelVersion: isConstrainedDegradation ? "CONSERVATIVE_DEGRADED_V1" : "RULES_FALLBACK_V1",
    featureSchemaVersion: "banking_features_v1.0",
    evaluationSource: isConstrainedDegradation ? "CONSERVATIVE_DEGRADED_RULES" : "RULES_FALLBACK",
    confidence: null,
    confidenceAvailable: false,
    calibratedProbability: false,
    explanationStatus: isConstrainedDegradation ? "UNAVAILABLE_DEGRADED" : "UNAVAILABLE_FALLBACK",
    explanations: null,
    unknownRiskIndicators: missingList,
    unsupportedCategory: hasUnsupportedCategory,
    signalReasonCodes,
    reasonCodes: signalReasonCodes,
    indicators,
    isFallback: true,
    criticalRuleTriggered: criticalSafetyRule,
  };

  // Delegate recommendation classification exclusively to the authoritative hybrid policy engine.
  // Preserve pure signalReasonCodes separately so downstream callers with an active policy never
  // inherit intermediate default-policy reason codes.
  const policySnapshot = options.policy || DEFAULT_SANDBOX_FALLBACK_POLICY;
  const hybridOutcome = evaluateHybridRiskDecision({
    scoreInfo: baseEvaluation,
    policy: policySnapshot,
    authoritativeControls: options.authoritativeControls,
  });

  let explanation =
    indicators.length > 0
      ? indicators.join("; ")
      : "Transaction parameters conform to legitimate historical banking patterns.";

  if (hybridOutcome.policyReasonCodes.includes("CONSERVATIVE_FALLBACK_STEP_UP_FLOOR")) {
    explanation = `${explanation}; Conservative fallback step-up floor applied (fallback score ${finalScore} >= 31).`;
  }

  return {
    ...baseEvaluation,
    riskScore: hybridOutcome.riskScore,
    rawRiskScore: hybridOutcome.rawRiskScore,
    prediction: hybridOutcome.prediction,
    riskClassification: hybridOutcome.riskClassification,
    decision: hybridOutcome.decision,
    verifiedFraudLabel: hybridOutcome.verifiedFraudLabel,
    policyReasonCodes: hybridOutcome.policyReasonCodes,
    reasonCodes: hybridOutcome.reasonCodes,
    explanation,
  };
};

export const isValidPhase3MlResult = (mlResult) => {
  if (
    !mlResult ||
    typeof mlResult !== "object" ||
    mlResult.success !== true ||
    mlResult.evaluationSource !== "ML" ||
    typeof mlResult.modelName !== "string" ||
    mlResult.modelName.trim().length === 0 ||
    typeof mlResult.modelVersion !== "string" ||
    mlResult.modelVersion.trim().length === 0 ||
    !SUPPORTED_ML_FEATURE_SCHEMA_VERSIONS.has(mlResult.featureSchemaVersion)
  ) {
    return false;
  }

  if (
    typeof mlResult.riskScore !== "number" ||
    !Number.isInteger(mlResult.riskScore) ||
    mlResult.riskScore < 0 ||
    mlResult.riskScore > 100
  ) {
    return false;
  }

  if (
    typeof mlResult.rawRiskScore !== "number" ||
    !Number.isFinite(mlResult.rawRiskScore) ||
    mlResult.rawRiskScore < 0 ||
    mlResult.rawRiskScore > 100
  ) {
    return false;
  }

  if (
    typeof mlResult.fraudProbability !== "number" ||
    !Number.isFinite(mlResult.fraudProbability) ||
    mlResult.fraudProbability < 0 ||
    mlResult.fraudProbability > 1
  ) {
    return false;
  }

  // Tight consistency between Python-serialized fraudProbability (6dp) and rawRiskScore (4dp):
  // max theoretical serialization delta is 0.0001 points; allow 0.001 margin while rejecting
  // material mismatches such as prob=0.31 vs rawRiskScore=30.96 (delta=0.04).
  if (Math.abs(mlResult.fraudProbability * 100 - mlResult.rawRiskScore) > 0.001) {
    return false;
  }

  // Integer riskScore must match Python round(fraud_prob * 100.0) without material divergence
  // (tolerates valid exact-half / float-boundary rounding up to 0.5001, rejects |31 - 30| = 1.0).
  const validBoundaryInteger =
    mlResult.riskScore === Math.floor(mlResult.rawRiskScore) ||
    mlResult.riskScore === Math.ceil(mlResult.rawRiskScore);
  if (!validBoundaryInteger || Math.abs(mlResult.rawRiskScore - mlResult.riskScore) > 0.5001) {
    return false;
  }

  // Required contract metadata with strict canonical feature name & ordering check
  const meta = mlResult.evaluationMetadata;
  if (
    !meta ||
    typeof meta !== "object" ||
    typeof meta.adapterId !== "string" ||
    meta.adapterId.trim().length === 0 ||
    !Array.isArray(meta.featureOrdering) ||
    meta.featureOrdering.length !== CANONICAL_ML_FEATURE_ORDER.length ||
    !CANONICAL_ML_FEATURE_ORDER.every((feat, idx) => meta.featureOrdering[idx] === feat)
  ) {
    return false;
  }

  return true;
};

const deriveFallbackMlSignals = (features) => {
  const indicators = [];
  const reasonCodes = [];
  const amount = Number(features.amount || 0);
  const velocity = Number(features.velocityLastHour || 0);
  const hour = Number(features.hour ?? 12);

  if (velocity >= 5) {
    reasonCodes.push("HIGH_TRANSACTION_VELOCITY");
    indicators.push(`Elevated 60m velocity: ${velocity} transactions`);
  } else if (velocity >= 3) {
    reasonCodes.push("ELEVATED_TRANSACTION_VELOCITY");
    indicators.push(`Moderate 60m velocity: ${velocity} transactions`);
  }
  if (amount >= 250000) {
    reasonCodes.push("UNUSUAL_AMOUNT");
    indicators.push(`High transaction value: ₹${amount.toLocaleString("en-IN")}`);
  }
  if (Number(features.isNewBeneficiary) === 1) {
    reasonCodes.push("NEW_BENEFICIARY");
    indicators.push("Transfer to first-time beneficiary");
  }
  if (hour >= 1 && hour <= 5 && amount > 25000) {
    reasonCodes.push("ODD_HOURS_HIGH_VALUE");
    indicators.push(`Off-hours transfer at ${hour}:00`);
  }
  if (Number(features.isForeignIp) === 1) {
    reasonCodes.push("FOREIGN_IP_RISK");
    indicators.push("Foreign or anonymizing IP context reported");
  }
  if (Number(features.locationMismatch) === 1) {
    reasonCodes.push("LOCATION_MISMATCH");
    indicators.push("Location mismatch indicator reported");
  }
  return { indicators, reasonCodes };
};

/**
 * Probes the FastAPI ML inference service readiness without throwing.
 */
export const checkMlServiceHealth = async (
  mlServiceUrl = env.ML_SERVICE_URL,
  options = {}
) => {
  const timeoutMs =
    typeof options.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : Math.min(1000, env.ML_REQUEST_TIMEOUT_MS);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${mlServiceUrl}/health/ready`, {
      method: "GET",
      signal: controller.signal,
    });
    let body = null;
    try {
      body = await response.json();
    } catch (parseErr) {
      if (parseErr?.name === "AbortError" || controller.signal.aborted) {
        throw parseErr;
      }
      body = null;
    }

    if (response.ok && body?.ready === true) {
      const hasIdentity =
        typeof body.modelName === "string" &&
        body.modelName.trim().length > 0 &&
        typeof body.modelVersion === "string" &&
        body.modelVersion.trim().length > 0;
      const schemaSupported = SUPPORTED_ML_FEATURE_SCHEMA_VERSIONS.has(
        body.featureSchemaVersion
      );

      if (!hasIdentity || !schemaSupported) {
        return {
          reachable: true,
          ready: false,
          status: "incompatible_schema",
          modelName: body.modelName || null,
          modelVersion: body.modelVersion || null,
          featureSchemaVersion: body.featureSchemaVersion || null,
          explanationAvailable: false,
          degradedMode: true,
          reason: !schemaSupported
            ? `Unsupported or missing ML featureSchemaVersion: ${body.featureSchemaVersion || "missing"}`
            : "ML readiness payload omitted required model identity.",
        };
      }

      return {
        reachable: true,
        ready: true,
        status: "ready",
        modelName: body.modelName,
        modelVersion: body.modelVersion,
        featureSchemaVersion: body.featureSchemaVersion,
        explanationAvailable: Boolean(body.explanationAvailable),
        degradedMode: false,
      };
    }

    return {
      reachable: true,
      ready: false,
      status: body?.status || "not_ready",
      modelName: null,
      modelVersion: null,
      featureSchemaVersion: null,
      explanationAvailable: false,
      degradedMode: true,
      reason: body?.message || `ML service responded HTTP ${response.status}`,
    };
  } catch (err) {
    return {
      reachable: false,
      ready: false,
      status: err?.name === "AbortError" ? "timeout" : "unreachable",
      modelName: null,
      modelVersion: null,
      featureSchemaVersion: null,
      explanationAvailable: false,
      degradedMode: true,
      reason: err?.name === "AbortError" ? "ML readiness probe timed out" : "ML service unreachable",
    };
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * Main fraud scoring bridge calling FastAPI /predict when the feature contract is satisfied.
 * Never fabricates missing features or incompatible categorical values; routes unsupported
 * categories, missing indicators, and ML outages safely through deterministic fallback rules.
 */
export const evaluateTransactionFraud = async (features, options = {}) => {
  const {
    allowFallback = true,
    mlServiceUrl = env.ML_SERVICE_URL,
    unknownIndicators = [],
    mlInternalToken = env.ML_INTERNAL_TOKEN,
    mlRequestTimeoutMs = env.ML_REQUEST_TIMEOUT_MS,
    policy = null,
    authoritativeControls = undefined,
  } = options;

  const missingIndicators =
    unknownIndicators.length > 0
      ? unknownIndicators
      : [
          ...(features.isForeignIp === null || features.isForeignIp === undefined
            ? ["isForeignIp"]
            : []),
          ...(features.locationMismatch === null || features.locationMismatch === undefined
            ? ["locationMismatch"]
            : []),
        ];

  if (missingIndicators.length > 0) {
    if (!allowFallback) {
      throw new ApiError(
        503,
        "Essential risk context indicators are missing and degraded evaluation is disabled.",
        { errorCode: "MISSING_ML_INDICATORS" }
      );
    }
    return scoreWithFallbackRules(features, {
      unknownIndicators: missingIndicators,
      policy,
      authoritativeControls,
    });
  }

  const unsupportedCategories = [];
  if (!MODEL_SUPPORTED_DEVICE_TYPES.has(features.deviceType)) {
    unsupportedCategories.push("deviceType");
  }
  if (!MODEL_SUPPORTED_TRANSACTION_TYPES.has(features.transactionType)) {
    unsupportedCategories.push("transactionType");
  }

  if (unsupportedCategories.length > 0) {
    if (!allowFallback) {
      throw new ApiError(
        422,
        `Unsupported model category for field(s): ${unsupportedCategories.join(", ")}`,
        { errorCode: "MODEL_FEATURE_UNSUPPORTED_CATEGORY" }
      );
    }
    return scoreWithFallbackRules(features, {
      unsupportedCategoryFields: unsupportedCategories,
      policy,
      authoritativeControls,
    });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), mlRequestTimeoutMs);
  let degradedCode = null;

  try {
    const headers = { "Content-Type": "application/json" };
    if (mlInternalToken) {
      headers["X-ML-Internal-Token"] = mlInternalToken;
    }

    const response = await fetch(`${mlServiceUrl}/predict`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        amount: features.amount,
        transactionType: features.transactionType,
        hour: features.hour,
        velocityLastHour: features.velocityLastHour,
        amountSumLastHour: features.amountSumLastHour,
        isNewBeneficiary: features.isNewBeneficiary,
        deviceType: features.deviceType,
        isForeignIp: features.isForeignIp,
        locationMismatch: features.locationMismatch,
      }),
      signal: controller.signal,
    });

    if (response.ok) {
      let mlResult = null;
      try {
        mlResult = await response.json();
      } catch (parseErr) {
        if (parseErr?.name === "AbortError" || controller.signal.aborted) {
          throw parseErr;
        }
        mlResult = null;
      }
      if (isValidPhase3MlResult(mlResult)) {
        const signals = deriveFallbackMlSignals(features);
        const explanations = mlResult.explanations || null;

        // Safe domain-level summary; internal SHAP numbers stay strictly inside mlExplanations
        const explanationText =
          signals.indicators.length > 0
            ? signals.indicators.join("; ")
            : "ML risk evaluation completed within normal historical patterns.";

        return {
          success: true,
          riskScore: mlResult.riskScore,
          rawRiskScore: mlResult.rawRiskScore,
          fraudProbability: mlResult.fraudProbability,
          modelName: mlResult.modelName,
          modelVersion: mlResult.modelVersion,
          featureSchemaVersion: mlResult.featureSchemaVersion,
          evaluationSource: "ML",
          confidence: null,
          confidenceAvailable: false,
          calibratedProbability: Boolean(mlResult.calibratedProbability),
          explanationStatus: mlResult.explanationStatus || "UNAVAILABLE",
          explanations,
          evaluationMetadata: mlResult.evaluationMetadata || null,
          isFallback: false,
          unsupportedCategory: false,
          unknownRiskIndicators: [],
          signalReasonCodes: signals.reasonCodes,
          reasonCodes: signals.reasonCodes,
          indicators: signals.indicators,
          explanation: explanationText,
          criticalRuleTriggered: false,
        };
      }

      degradedCode = "ML_INCOMPATIBLE_CONTRACT";
      console.warn("[FinGuard ML Bridge] ML service returned incompatible or malformed prediction payload.");
    } else {
      degradedCode = response.status === 422 ? "MODEL_CONTRACT_REJECTED" : "ML_HTTP_ERROR";
      console.warn(`[FinGuard ML Bridge] ML service returned status ${response.status}.`);
    }
  } catch (err) {
    degradedCode = err?.name === "AbortError" ? "ML_TIMEOUT" : "ML_UNREACHABLE";
    console.info(`[FinGuard ML Bridge] Python ML service unreachable (${err.message}).`);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!allowFallback) {
    throw new ApiError(
      503,
      "ML inference service is unavailable and fallback scoring is disabled for this request.",
      { errorCode: "ML_SERVICE_UNAVAILABLE", retryable: true }
    );
  }

  return scoreWithFallbackRules(features, {
    mlUnavailableReason: degradedCode,
    policy,
    authoritativeControls,
  });
};
