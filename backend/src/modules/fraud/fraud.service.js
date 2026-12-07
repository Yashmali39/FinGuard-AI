import env from "../../config/env.js";

const ML_SERVICE_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:5001";

/**
 * Fallback rule-based fraud scoring engine.
 * Activated whenever the Python ML service is unavailable, slow, or offline.
 * Implements transparent, safety-first heuristics so transactions are NEVER blindly approved.
 */
export const scoreWithFallbackRules = (features) => {
  const amount = Number(features.amount || 0);
  const velocity = Number(features.velocityLastHour || 0);
  const hour = Number(features.hour ?? new Date().getHours());
  const isNewBeneficiary = Number(features.isNewBeneficiary || 0);
  const isForeignIp = Number(features.isForeignIp || 0);
  const locationMismatch = Number(features.locationMismatch || 0);

  const indicators = [];
  let score = 5; // Base legitimate risk baseline

  // 1. Transaction Velocity
  if (velocity >= 5) {
    score += 45;
    indicators.push(`Severe transaction velocity: ${velocity} transactions in past 60 minutes`);
  } else if (velocity >= 3) {
    score += 25;
    indicators.push(`Elevated transaction velocity: ${velocity} transactions in past 60 minutes`);
  } else if (velocity >= 1) {
    score += 10;
  }

  // 2. Amount Magnitude & Beneficiary Risk
  if (amount >= 500000) {
    score += 50;
    indicators.push(`Critical transaction value exceeding ₹500,000 (Amount: ₹${amount.toLocaleString("en-IN")})`);
  } else if (amount >= 150000) {
    score += 30;
    indicators.push(`High transaction value (Amount: ₹${amount.toLocaleString("en-IN")})`);
  }

  if (amount >= 75000 && isNewBeneficiary === 1) {
    score += 30;
    indicators.push(`Large payment to newly added beneficiary: ₹${amount.toLocaleString("en-IN")}`);
  } else if (isNewBeneficiary === 1) {
    score += 12;
    indicators.push("Payment to first-time beneficiary account");
  }

  // 3. Odd Hours (1 AM - 5 AM)
  if (hour >= 1 && hour <= 5) {
    if (amount > 20000) {
      score += 25;
      indicators.push(`High-value transaction during unusual midnight hours (${hour}:00 AM)`);
    } else {
      score += 10;
    }
  }

  // 4. IP & Geolocation
  if (isForeignIp === 1) {
    score += 35;
    indicators.push("Transaction initiated from foreign IP or anonymizing proxy");
  }

  if (locationMismatch === 1) {
    score += 20;
    indicators.push("Location mismatch between account registration and device location");
  }

  // Clamp score between 0 and 100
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

  const explanation = indicators.length > 0
    ? indicators.join("; ")
    : "Transaction parameters conform to legitimate historical banking patterns.";

  return {
    success: true,
    riskScore: finalScore,
    probability: finalScore / 100,
    prediction,
    decision,
    modelVersion: "RULES_FALLBACK_V1",
    confidence: 0.85,
    indicators,
    explanation,
    isFallback: true,
    criticalRuleTriggered: finalScore >= 71,
  };
};

/**
 * Main fraud screening entrypoint.
 * Attempts to contact the Python ML microservice first.
 * If unreachable or fails, seamlessly falls back to the transparent rule engine.
 */
export const evaluateTransactionFraud = async (features) => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 2000); // 2-second timeout

  try {
    const response = await fetch(`${ML_SERVICE_URL}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(features),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (response.ok) {
      const mlResult = await response.json();
      return {
        ...mlResult,
        isFallback: false,
      };
    } else {
      console.warn(`[FinGuard ML Bridge] ML service returned status ${response.status}. Engaging fallback engine.`);
    }
  } catch (err) {
    clearTimeout(timeoutId);
    console.info(`[FinGuard ML Bridge] Python ML service unreachable (${err.message}). Engaging fallback rules engine.`);
  }

  // Safely execute fallback policy
  return scoreWithFallbackRules(features);
};
