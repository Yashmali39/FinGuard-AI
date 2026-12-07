import { AlertTriangleIcon, RefreshIcon } from "./Icons";

export const ErrorState = ({
  title = "Unable to load data",
  message,
  onRetry,
}) => {
  return (
    <div
      role="alert"
      className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-[#FEE2E2] border border-[#FECACA] text-[#B91C1C] flex items-center justify-center shrink-0">
          <AlertTriangleIcon className="w-4 h-4" />
        </div>
        <div>
          <p className="text-sm font-semibold text-[#991B1B]">{title}</p>
          {message && (
            <p className="text-xs text-[#B91C1C] mt-0.5 leading-relaxed">
              {message}
            </p>
          )}
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#FECACA] rounded-lg text-xs font-medium text-[#B91C1C] hover:bg-[#FEE2E2]/50 transition-colors self-start sm:self-auto shrink-0"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
};
