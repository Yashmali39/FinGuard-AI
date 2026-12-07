import { Link } from "react-router-dom";

export const MetricCard = ({
  label,
  value,
  subtext,
  icon: Icon,
  tone = "neutral",
  to,
  linkLabel,
}) => {
  const toneClasses = {
    neutral: "bg-[#FAF8F6] text-[#1F1B19] border-[#E7E2DE]",
    primary: "bg-[#620902]/[0.06] text-[#620902] border-[#620902]/15",
    danger: "bg-[#FEE2E2]/60 text-[#B91C1C] border-[#FECACA]",
    warning: "bg-[#FEF3C7]/70 text-[#B45309] border-[#FDE68A]",
    success: "bg-[#DCFCE7]/70 text-[#15803D] border-[#BBF7D0]",
  };

  return (
    <div className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-col justify-between gap-3">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-medium text-[#78716C] tracking-tight">
          {label}
        </span>
        {Icon && (
          <span
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
              toneClasses[tone] || toneClasses.neutral
            }`}
          >
            <Icon className="w-4 h-4" />
          </span>
        )}
      </div>

      <div>
        <div className="text-2xl font-semibold text-[#1F1B19] tracking-tight tabular-nums">
          {value}
        </div>
        {subtext && (
          <p className="text-xs text-[#78716C] mt-1 leading-relaxed">{subtext}</p>
        )}
      </div>

      {to && linkLabel && (
        <div className="pt-2 border-t border-[#F0ECE8]">
          <Link
            to={to}
            className="text-xs font-medium text-[#620902] hover:text-[#CD5424] transition-colors inline-flex items-center gap-1"
          >
            <span>{linkLabel}</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        </div>
      )}
    </div>
  );
};
