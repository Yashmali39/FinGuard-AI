const VARIANT_STYLES = {
  // Screening decisions
  APPROVE: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  STEP_UP: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  DECLINE: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",

  // Monitoring & transaction statuses
  SCREENED: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  COMPLETED: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  PENDING: "bg-[#F5F5F4] text-[#57534E] border-[#E7E2DE]",
  UNDER_REVIEW: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  REJECTED: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",

  // Payment outcomes
  SETTLED: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  CANCELLED: "bg-[#F5F5F4] text-[#57534E] border-[#E7E2DE]",
  DECLINED: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  UNKNOWN: "bg-[#FAF8F6] text-[#78716C] border-[#E7E2DE]",

  // Alert & Case statuses
  OPEN: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  IN_PROGRESS: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  UNDER_INVESTIGATION: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  RESOLVED: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  CLOSED: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  FALSE_POSITIVE: "bg-[#F5F5F4] text-[#57534E] border-[#E7E2DE]",
  CONFIRMED_FRAUD: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",

  // Severity & Priority
  CRITICAL: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  URGENT: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  HIGH: "bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]",
  MEDIUM: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  LOW: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",

  // Account & Credential states
  ACTIVE: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  DEACTIVATED: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  ROTATED: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  REVOKED: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",

  // Environments & Ingestion Sources
  SANDBOX: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  REALTIME_SCREENING: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  HISTORICAL_IMPORT: "bg-[#F5F5F4] text-[#57534E] border-[#E7E2DE]",
  SANDBOX_PLAYGROUND: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  LEGACY_PHASE1: "bg-[#FAF8F6] text-[#78716C] border-[#E7E2DE]",

  // Integration request categories & feedback
  SUCCESS: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  REPLAY: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  AUTH_FAILURE: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  FORBIDDEN: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  RATE_LIMITED: "bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]",
  VALIDATION_ERROR: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  CONFLICT: "bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]",
  DEGRADED_ML: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  CONSERVATIVE_DEGRADED_RULES: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  SERVICE_UNAVAILABLE: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  ERROR: "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]",
  CONFIRMED_LEGITIMATE: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  INCONCLUSIVE: "bg-[#F5F5F4] text-[#57534E] border-[#E7E2DE]",
  LOW_RISK: "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]",
  SUSPECTED: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  ML: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
  RULES_FALLBACK: "bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]",
};

const DOT_STYLES = {
  APPROVE: "bg-[#15803D]",
  SCREENED: "bg-[#15803D]",
  COMPLETED: "bg-[#15803D]",
  SETTLED: "bg-[#15803D]",
  RESOLVED: "bg-[#15803D]",
  CLOSED: "bg-[#15803D]",
  ACTIVE: "bg-[#15803D]",
  SUCCESS: "bg-[#15803D]",
  CONFIRMED_LEGITIMATE: "bg-[#15803D]",

  STEP_UP: "bg-[#B45309]",
  UNDER_REVIEW: "bg-[#B45309]",
  IN_PROGRESS: "bg-[#B45309]",
  UNDER_INVESTIGATION: "bg-[#B45309]",
  MEDIUM: "bg-[#B45309]",
  ROTATED: "bg-[#B45309]",
  SANDBOX: "bg-[#B45309]",
  SANDBOX_PLAYGROUND: "bg-[#B45309]",
  VALIDATION_ERROR: "bg-[#B45309]",
  DEGRADED_ML: "bg-[#B45309]",

  DECLINE: "bg-[#B91C1C]",
  REJECTED: "bg-[#B91C1C]",
  DECLINED: "bg-[#B91C1C]",
  CONFIRMED_FRAUD: "bg-[#B91C1C]",
  CRITICAL: "bg-[#B91C1C]",
  URGENT: "bg-[#B91C1C]",
  DEACTIVATED: "bg-[#B91C1C]",
  REVOKED: "bg-[#B91C1C]",
  AUTH_FAILURE: "bg-[#B91C1C]",
  FORBIDDEN: "bg-[#B91C1C]",
  SERVICE_UNAVAILABLE: "bg-[#B91C1C]",
  ERROR: "bg-[#B91C1C]",

  HIGH: "bg-[#C2410C]",
  RATE_LIMITED: "bg-[#C2410C]",
  CONFLICT: "bg-[#C2410C]",
  OPEN: "bg-[#1D4ED8]",
  LOW: "bg-[#1D4ED8]",
  REALTIME_SCREENING: "bg-[#1D4ED8]",
  REPLAY: "bg-[#1D4ED8]",
};

export const StatusBadge = ({ value, label }) => {
  const key = String(value || "UNKNOWN").toUpperCase();
  const display = label || key.replace(/_/g, " ");
  const style =
    VARIANT_STYLES[key] || "bg-[#FAF8F6] text-[#57534E] border-[#E7E2DE]";
  const dot = DOT_STYLES[key] || "bg-[#78716C]";

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${style}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} aria-hidden="true" />
      <span>{display}</span>
    </span>
  );
};
