import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

const VALID_DECISIONS = new Set(["APPROVE", "STEP_UP", "DECLINE"]);
const VALID_PREDICTIONS = new Set(["SAFE", "SUSPICIOUS", "FRAUD"]);

/**
 * Deterministic rule-based fraud scoring engine.
 * Used both when the Python ML service is offline (RULES_FALLBACK_V1) and when
 * required risk context indicators are unknown/omitted (CONSERVATIVE_DEGRADED_V1).
 * Never fabricates uncalibrated confidence values (returns confidence: null).
 */
export const scoreWithFallbackRules = (features, options = {}) => {
  const { unknownIndicators = [] } = options;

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
  const isForeignIp = features.isForeignIp === null || features.isForeignIp === undefined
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
    indicators.push(
      `High transaction value (Amount: ₹${amount.toLocaleString("en-IN")})`
    );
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
  if (hasUnknownIndicators) {
    // Conservative uncertainty surcharge so unknown risk indicators never auto-APPROVE
    score = Math.max(score + missingList.length * 15, 35);
    reasonCodes.push("UNKNOWN_RISK_CONTEXT");
    indicators.push(
      `Conservative degraded evaluation: missing risk indicator(s) [${missingList.join(", ")}] cannot be assumed safe`
    );
  }

  const finalScore = Math.min(Math.max(score, 0), 100);

  let decision;
  let prediction;
  if (finalScore >= 71) {
    decision = "DECLINE";
    prediction = "FRAUD";
  } else if (finalScore >= 31) {
    decision = "STEP_UP";
    prediction = "SUSPICIOUS";
  } else {
    decision = "APPROVE";
    prediction = "SAFE";
  }

  const explanation =
    indicators.length > 0
      ? indicators.join("; ")
      : "Transaction parameters conform to legitimate historical banking patterns.";

  return {
    success: true,
    riskScore: finalScore,
    probability: null,
    prediction,
    decision,
    modelVersion: hasUnknownIndicators ? "CONSERVATIVE_DEGRADED_V1" : "RULES_FALLBACK_V1",
    evaluationSource: hasUnknownIndicators ? "CONSERVATIVE_DEGRADED_RULES" : "RULES_FALLBACK",
    confidence: null,
    confidenceAvailable: false,
    unknownRiskIndicators: missingList,
    reasonCodes,
    indicators,
    explanation,
    isFallback: true,
    criticalRuleTriggered: finalScore >= 71,
  };
};

const isValidMlResult = (mlResult) => {
  return (
    mlResult &&
    mlResult.success === true &&
    typeof mlResult.riskScore === "number" &&
    Number.isFinite(mlResult.riskScore) &&
    mlResult.riskScore >= 0 &&
    mlResult.riskScore <= 100 &&
    VALID_DECISIONS.has(mlResult.decision) &&
    VALID_PREDICTIONS.has(mlResult.prediction)
  );
};

const deriveReasonCodesFromIndicators = (indicators = [], criticalRule = false) => {
  const codes = new Set();
  for (const text of indicators) {
    const lower = String(text).toLowerCase();
    if (lower.includes("velocity")) codes.add("HIGH_TRANSACTION_VELOCITY");
    if (lower.includes("large transaction") || lower.includes("high-value")) {
      codes.add("UNUSUAL_AMOUNT");
    }
    if (lower.includes("beneficiary")) codes.add("NEW_BENEFICIARY");
    if (lower.includes("odd-hours")) codes.add("ODD_HOURS_HIGH_VALUE");
    if (lower.includes("foreign ip")) codes.add("FOREIGN_IP_RISK");
    if (lower.includes("location mismatch")) codes.add("LOCATION_MISMATCH");
  }
  if (criticalRule) codes.add("CRITICAL_RISK_RULE");
  return Array.from(codes);
};

/**
 * Main fraud screening entrypoint.
 * Calls the Python ML service only when all model-required indicators are known.
 * When indicators are unknown/missing, or when ML is unreachable, applies
 * deterministic conservative rules without fabricating inputs or confidence.
 */
export const evaluateTransactionFraud = async (features, options = {}) => {
  const {
    allowFallback = true,
    mlServiceUrl = env.ML_SERVICE_URL,
    unknownIndicators = [],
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
    return scoreWithFallbackRules(features, { unknownIndicators: missingIndicators });
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), env.ML_REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${mlServiceUrl}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(features),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      const mlResult = await response.json();
      if (isValidMlResult(mlResult)) {
        return {
          ...mlResult,
          evaluationSource: "ML",
          confidenceAvailable: typeof mlResult.confidence === "number",
          isFallback: false,
          unknownRiskIndicators: [],
          reasonCodes: deriveReasonCodesFromIndicators(
            mlResult.indicators,
            mlResult.criticalRuleTriggered
          ),
        };
      }
      console.warn(
        "[FinGuard ML Bridge] ML service returned malformed prediction payload."
      );
    } else {
      console.warn(
        `[FinGuard ML Bridge] ML service returned status ${response.status}.`
      );
    }
  } catch (err) {
    clearTimeout(timeoutId);
    console.info(
      `[FinGuard ML Bridge] Python ML service unreachable (${err.message}).`
    );
  }

  if (!allowFallback) {
    throw new ApiError(
      503,
      "ML inference service is unavailable and fallback scoring is disabled for this request.",
      { errorCode: "ML_SERVICE_UNAVAILABLE", retryable: true }
    );
  }

  return scoreWithFallbackRules(features);
};
