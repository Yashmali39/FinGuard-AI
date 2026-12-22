export const RiskBadge = ({ score, category }) => {
  if (score === null || score === undefined) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FAF8F6] text-[#78716C] border border-[#E7E2DE]">
        Unscored
      </span>
    );
  }

  const numericScore = Number(score);
  let tier;
  let style = "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]";
  let barColor = "bg-[#15803D]";

  // Authoritative stored classification always overrides static numerical bands (P3-A07)
  if (category === "LOW_RISK" || category === "SAFE") {
    tier = category === "LOW_RISK" ? "LOW_RISK" : "LOW";
    style = "bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]";
    barColor = "bg-[#15803D]";
  } else if (category === "SUSPECTED" || category === "SUSPICIOUS") {
    tier = category;
    style = "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]";
    barColor = "bg-[#B45309]";
  } else if (category === "FRAUD") {
    tier = "HIGH (LEGACY)";
    style = "bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]";
    barColor = "bg-[#B91C1C]";
  } else if (numericScore >= 71) {
    tier = "HIGH BAND";
    style = "bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]";
    barColor = "bg-[#C2410C]";
  } else if (numericScore >= 31) {
    tier = "MID BAND";
    style = "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]";
    barColor = "bg-[#B45309]";
  } else {
    tier = "LOW BAND";
  }

  return (
    <span
      className={`inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border tabular-nums whitespace-nowrap ${style}`}
      title={`Risk Score: ${numericScore}/100 (${category || tier})`}
    >
      <span>{numericScore}/100</span>
      <span className="w-8 h-1.5 rounded-full bg-black/10 overflow-hidden" aria-hidden="true">
        <span
          className={`block h-full rounded-full ${barColor}`}
          style={{ width: `${Math.min(Math.max(numericScore, 4), 100)}%` }}
        />
      </span>
      <span className="uppercase tracking-wide text-[10px]">{tier}</span>
    </span>
  );
};
