import { ChevronLeftIcon, ChevronRightIcon } from "./Icons";

export const Pagination = ({
  page,
  totalPages,
  total,
  itemCount,
  onPageChange,
}) => {
  const safeTotalPages = Math.max(totalPages || 1, 1);

  return (
    <div className="bg-[#FAF8F6] px-4 py-3 border-t border-[#E7E2DE] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#78716C]">
      <span className="tabular-nums">
        Showing <strong className="font-semibold text-[#1F1B19]">{itemCount}</strong> of{" "}
        <strong className="font-semibold text-[#1F1B19]">{total ?? 0}</strong> records (Page{" "}
        {page} of {safeTotalPages})
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#E7E2DE] rounded-lg text-xs font-medium text-[#1F1B19] hover:bg-[#F7F5F3] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeftIcon className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>
        <button
          type="button"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-[#E7E2DE] rounded-lg text-xs font-medium text-[#1F1B19] hover:bg-[#F7F5F3] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <span>Next</span>
          <ChevronRightIcon className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
