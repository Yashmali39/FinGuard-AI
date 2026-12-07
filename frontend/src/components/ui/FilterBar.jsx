export const FilterBar = ({ children, className = "" }) => {
  return (
    <div
      className={`bg-white border border-[#E7E2DE] rounded-xl p-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-wrap items-center gap-3 ${className}`}
    >
      {children}
    </div>
  );
};
