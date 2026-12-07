export const LoadingSkeleton = ({ rows = 3, className = "" }) => {
  return (
    <div className={`space-y-4 ${className}`} aria-busy="true" aria-live="polite">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`kpi-skel-${idx}`}
            className="bg-white border border-[#E7E2DE] rounded-xl p-5 space-y-3 animate-pulse"
          >
            <div className="h-3 w-24 bg-[#EFEAE6] rounded" />
            <div className="h-7 w-28 bg-[#E7E2DE] rounded" />
            <div className="h-3 w-36 bg-[#F3EFEA] rounded" />
          </div>
        ))}
      </div>
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, idx) => (
          <div
            key={`block-skel-${idx}`}
            className="bg-white border border-[#E7E2DE] rounded-xl p-5 space-y-3 animate-pulse"
          >
            <div className="h-4 w-48 bg-[#E7E2DE] rounded" />
            <div className="h-3 w-full bg-[#F3EFEA] rounded" />
            <div className="h-3 w-2/3 bg-[#F3EFEA] rounded" />
          </div>
        ))}
      </div>
    </div>
  );
};
