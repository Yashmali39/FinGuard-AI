/**
 * Format monetary amounts using locale-aware currency formatting.
 */
export const formatCurrency = (amount, currency = "INR") => {
  const numeric = Number(amount || 0);
  const locale = currency === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      maximumFractionDigits: numeric % 1 === 0 ? 0 : 2,
    }).format(numeric);
  } catch {
    return `${currency} ${numeric.toLocaleString()}`;
  }
};

/**
 * Format compact currency for KPI cards and chart axes.
 */
export const formatCompactCurrency = (amount, currency = "INR") => {
  const numeric = Number(amount || 0);
  const locale = currency === "INR" ? "en-IN" : "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(numeric);
  } catch {
    return formatCurrency(numeric, currency);
  }
};

/**
 * Mask external account identifiers so sensitive account numbers are not exposed in full in list views.
 */
export const maskAccountIdentifier = (value) => {
  if (!value) return "—";
  const str = String(value).trim();
  if (str.length <= 4) return `••••${str}`;
  const prefixMatch = str.match(/^([A-Za-z]+-)/);
  const prefix = prefixMatch ? prefixMatch[1] : "";
  const tail = str.slice(-4);
  return `${prefix}••••${tail}`;
};

/**
 * Format ISO timestamps cleanly for investigator tables.
 */
export const formatDateTime = (isoString) => {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const formatShortDate = (isoString) => {
  if (!isoString) return "—";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/**
 * Extract human-readable explanation and indicators from RiskAssessment.explanation JSON or string.
 */
export const parseRiskExplanation = (rawExplanation) => {
  if (!rawExplanation) {
    return { explanation: "No explanation recorded.", indicators: [] };
  }
  try {
    const parsed = JSON.parse(rawExplanation);
    return {
      explanation: parsed.explanation || rawExplanation,
      indicators: Array.isArray(parsed.indicators) ? parsed.indicators : [],
      isFallback: Boolean(parsed.isFallback),
    };
  } catch {
    return { explanation: rawExplanation, indicators: [], isFallback: false };
  }
};
