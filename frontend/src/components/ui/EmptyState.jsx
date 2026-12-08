export const EmptyState = ({
  icon: Icon,
  title,
  description,
  action,
}) => {
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 px-4">
      {Icon && (
        <div className="w-11 h-11 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] flex items-center justify-center text-[#78716C] mb-3">
          <Icon className="w-5 h-5" />
        </div>
      )}
      <p className="text-sm font-semibold text-[#1F1B19]">{title}</p>
      {description && (
        <p className="text-xs text-[#78716C] mt-1 max-w-md leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
