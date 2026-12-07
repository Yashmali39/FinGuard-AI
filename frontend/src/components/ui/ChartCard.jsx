export const ChartCard = ({
  title,
  subtitle,
  action,
  children,
  className = "",
}) => {
  return (
    <section
      className={`bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-col ${className}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-[#1F1B19]">{title}</h2>
          {subtitle && (
            <p className="text-xs text-[#78716C] mt-0.5">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="flex-1 min-h-0">{children}</div>
    </section>
  );
};
