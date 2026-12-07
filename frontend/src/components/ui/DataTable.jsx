export const DataTable = ({
  columns,
  rows,
  keyExtractor = (row) => row.id,
  loading = false,
  emptyState = null,
  footer = null,
}) => {
  return (
    <div className="bg-white border border-[#E7E2DE] rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(31,27,25,0.04)]">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-[#E7E2DE] text-left">
          <thead className="bg-[#FAF8F6]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`px-2.5 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#78716C] whitespace-nowrap ${
                    col.align === "right" ? "text-right" : "text-left"
                  }`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0ECE8] text-sm text-[#1F1B19]">
            {loading ? (
              Array.from({ length: 5 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-3.5">
                      <div className="h-4 bg-[#F0ECE8] rounded animate-pulse w-3/4" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10">
                  {emptyState}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr
                  key={keyExtractor(row)}
                  className="hover:bg-[#FAF8F6] transition-colors"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-2.5 py-3 align-middle ${
                        col.align === "right" ? "text-right" : "text-left"
                      } ${col.cellClassName || ""}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
};
