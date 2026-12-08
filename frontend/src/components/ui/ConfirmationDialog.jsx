import { useEffect } from "react";
import { CloseIcon } from "./Icons";

export const ConfirmationDialog = ({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "primary",
  loading = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !loading) onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const confirmClasses =
    tone === "danger"
      ? "bg-[#B91C1C] hover:bg-[#991B1B] text-white"
      : "bg-[#620902] hover:bg-[#4D0701] text-white";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="bg-white border border-[#E7E2DE] rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h3
            id="confirm-dialog-title"
            className="text-base font-semibold text-[#1F1B19]"
          >
            {title}
          </h3>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close dialog"
            className="text-[#78716C] hover:text-[#1F1B19] p-1 rounded-md hover:bg-[#FAF8F6]"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-[#57534E] leading-relaxed">{description}</p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F0ECE8]">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-3.5 py-2 rounded-lg border border-[#E7E2DE] bg-white hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19] transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 ${confirmClasses}`}
          >
            {loading ? "Processing..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
