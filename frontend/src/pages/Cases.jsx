import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { FilterBar } from "../components/ui/FilterBar";
import { StatusBadge } from "../components/ui/StatusBadge";
import { RiskBadge } from "../components/ui/RiskBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { LoadingSkeleton } from "../components/ui/LoadingSkeleton";
import {
  CaseFolderIcon,
  EyeIcon,
  EyeOffIcon,
} from "../components/ui/Icons";
import {
  formatCurrency,
  formatDateTime,
  formatShortDate,
  maskAccountIdentifier,
} from "../utils/formatters";

export const Cases = () => {
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [selectedCase, setSelectedCase] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [revealAccounts, setRevealAccounts] = useState(false);

  const [newNote, setNewNote] = useState("");
  const [submittingNote, setSubmittingNote] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [searchParams] = useSearchParams();
  const targetCaseNumber = searchParams.get("caseNumber");

  const fetchCaseDetails = useCallback(async (caseId) => {
    setDetailLoading(true);
    setActionError(null);
    setRevealAccounts(false);
    try {
      const res = await api.get(`/cases/${caseId}`);
      if (res.data.success) {
        setSelectedCase(res.data.data);
      }
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Failed to load investigation dossier."
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const fetchCases = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (priorityFilter) params.priority = priorityFilter;

      const res = await api.get("/cases", { params });
      if (res.data.success) {
        const list = res.data.data || [];
        setCases(list);
        if (targetCaseNumber) {
          const match = list.find((c) => c.caseNumber === targetCaseNumber);
          if (match) {
            fetchCaseDetails(match.id);
          }
        }
      }
    } catch (err) {
      setCases([]);
      setSelectedCase(null);
      setError(
        err.response?.data?.message || "Failed to load investigation cases."
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, priorityFilter, targetCaseNumber, fetchCaseDetails]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchCases();
    });
    return () => {
      active = false;
    };
  }, [fetchCases]);

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim() || !selectedCase) return;

    setSubmittingNote(true);
    setActionError(null);
    try {
      const res = await api.post(`/cases/${selectedCase.id}/notes`, {
        content: newNote.trim(),
      });
      if (res.data.success) {
        setNewNote("");
        fetchCaseDetails(selectedCase.id);
      }
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Failed to save investigation note."
      );
    } finally {
      setSubmittingNote(false);
    }
  };

  const handleUpdateStatus = async (newStatus) => {
    if (!selectedCase) return;
    setUpdatingStatus(true);
    setActionError(null);
    try {
      const res = await api.patch(`/cases/${selectedCase.id}`, {
        status: newStatus,
      });
      if (res.data.success) {
        setSelectedCase((prev) => ({
          ...prev,
          ...res.data.data,
        }));
        setCases((prev) =>
          prev.map((c) =>
            c.id === selectedCase.id ? { ...c, status: newStatus } : c
          )
        );
      }
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Failed to update case status."
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fraud Investigations"
        description="Review flagged transaction dossiers, document investigator findings, and record resolution outcomes."
      />

      <FilterBar>
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <label htmlFor="case-status-filter" className="sr-only">
                Filter by case status
              </label>
              <select
                id="case-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
              >
                <option value="">All Statuses</option>
                <option value="OPEN">Open</option>
                <option value="UNDER_INVESTIGATION">Under Investigation</option>
                <option value="CONFIRMED_FRAUD">Confirmed Fraud</option>
                <option value="CLOSED">Closed / False Positive</option>
              </select>
            </div>

            <div>
              <label htmlFor="case-priority-filter" className="sr-only">
                Filter by priority
              </label>
              <select
                id="case-priority-filter"
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
              >
                <option value="">All Priorities</option>
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>

            {(statusFilter || priorityFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("");
                  setPriorityFilter("");
                }}
                className="text-xs font-medium text-[#620902] hover:underline px-2"
              >
                Reset
              </button>
            )}
          </div>

          <span className="text-xs text-[#78716C] tabular-nums">
            {error ? (
              <span className="text-[#B91C1C] font-medium">Case queue unavailable</span>
            ) : (
              <>
                <strong className="text-[#1F1B19]">{cases.length}</strong> cases in queue
              </>
            )}
          </span>
        </div>
      </FilterBar>

      {actionError && (
        <ErrorState title="Case action failed" message={actionError} />
      )}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState
          title="Could not load investigation cases"
          message={error}
          onRetry={fetchCases}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Queue */}
          <div className="lg:col-span-4 space-y-3">
            {cases.length === 0 ? (
              <div className="bg-white border border-[#E7E2DE] rounded-xl p-6">
                <EmptyState
                  icon={CaseFolderIcon}
                  title="No investigation cases"
                  description="No cases match the active status or priority filters."
                />
              </div>
            ) : (
              cases.map((c) => {
                const isSelected = selectedCase?.id === c.id;
                const isUrgent = c.priority === "URGENT";
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => fetchCaseDetails(c.id)}
                    className={`w-full text-left bg-white border rounded-xl p-4 transition-all ${
                      isSelected
                        ? "border-[#620902] ring-1 ring-[#620902]/30 shadow-sm"
                        : "border-[#E7E2DE] hover:border-[#D6CFC9] hover:bg-[#FAF8F6]/50"
                    } ${isUrgent ? "border-l-4 border-l-[#B91C1C]" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-mono text-xs font-semibold text-[#1F1B19]">
                        {c.caseNumber}
                      </span>
                      <StatusBadge value={c.priority} />
                    </div>
                    <p className="text-xs text-[#57534E] line-clamp-2 leading-relaxed mb-3">
                      {c.description}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#F0ECE8] text-[11px] text-[#78716C]">
                      <StatusBadge value={c.status} />
                      <span>
                        {c.assignedTo?.name || "Unassigned"} &middot;{" "}
                        {formatShortDate(c.openedAt || c.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right Dossier */}
          <div className="lg:col-span-8">
            {detailLoading ? (
              <LoadingSkeleton rows={2} />
            ) : selectedCase ? (
              <div className="bg-white border border-[#E7E2DE] rounded-xl p-6 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-6">
                {/* Dossier Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-[#E7E2DE]">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-[#1F1B19] font-mono">
                        {selectedCase.caseNumber}
                      </h2>
                      <StatusBadge value={selectedCase.priority} />
                      <StatusBadge value={selectedCase.status} />
                    </div>
                    <p className="text-xs text-[#78716C] mt-1.5">
                      Investigator:{" "}
                      <strong className="text-[#1F1B19]">
                        {selectedCase.assignedTo?.name || "Unassigned"}
                      </strong>
                      {selectedCase.assignedTo?.department
                        ? ` (${selectedCase.assignedTo.department.replace(/_/g, " ")})`
                        : ""}
                    </p>
                  </div>

                  {/* Supported Resolution Actions */}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={updatingStatus || selectedCase.status === "UNDER_INVESTIGATION"}
                      onClick={() => handleUpdateStatus("UNDER_INVESTIGATION")}
                      className="px-3 py-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#B45309] text-xs font-semibold transition-colors disabled:opacity-45"
                    >
                      Investigating
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus || selectedCase.status === "CONFIRMED_FRAUD"}
                      onClick={() => handleUpdateStatus("CONFIRMED_FRAUD")}
                      className="px-3 py-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] text-xs font-semibold transition-colors disabled:opacity-45"
                    >
                      Confirm Fraud
                    </button>
                    <button
                      type="button"
                      disabled={updatingStatus || selectedCase.status === "CLOSED"}
                      onClick={() => handleUpdateStatus("CLOSED")}
                      className="px-3 py-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#15803D] text-xs font-semibold transition-colors disabled:opacity-45"
                    >
                      Close (False Positive)
                    </button>
                  </div>
                </div>

                {/* Flagged Transaction Evidence */}
                <div className="bg-[#FAF8F6] border border-[#E7E2DE] rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                      Flagged Transaction Evidence
                    </h3>
                    <div className="flex items-center gap-3">
                      {selectedCase.alert?.transaction?.riskAssessment && (
                        <RiskBadge
                          score={selectedCase.alert.transaction.riskAssessment.riskScore}
                          category={
                            selectedCase.alert.transaction.riskAssessment.riskClassification ||
                            selectedCase.alert.transaction.riskAssessment.prediction
                          }
                        />
                      )}
                      {selectedCase.alert?.transaction && (
                        <button
                          type="button"
                          onClick={() => setRevealAccounts((prev) => !prev)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#620902] hover:text-[#CD5424]"
                        >
                          {revealAccounts ? (
                            <>
                              <EyeOffIcon className="w-3.5 h-3.5" />
                              <span>Mask</span>
                            </>
                          ) : (
                            <>
                              <EyeIcon className="w-3.5 h-3.5" />
                              <span>Reveal</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {selectedCase.alert?.transaction ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <span className="text-[#78716C] block mb-0.5">Transaction ID</span>
                        <span className="font-mono font-medium text-[#1F1B19]">
                          {selectedCase.alert.transaction.transactionId}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#78716C] block mb-0.5">Amount</span>
                        <span className="font-semibold text-[#1F1B19] tabular-nums">
                          {formatCurrency(
                            selectedCase.alert.transaction.amount,
                            selectedCase.alert.transaction.currency
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#78716C] block mb-0.5">Sender</span>
                        <span className="font-mono text-[#1F1B19]">
                          {revealAccounts
                            ? selectedCase.alert.transaction.senderAccountNumber
                            : maskAccountIdentifier(
                                selectedCase.alert.transaction.senderAccountNumber
                              )}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#78716C] block mb-0.5">Beneficiary</span>
                        <span className="font-mono text-[#1F1B19]">
                          {revealAccounts
                            ? selectedCase.alert.transaction.receiverAccountNumber
                            : maskAccountIdentifier(
                                selectedCase.alert.transaction.receiverAccountNumber
                              )}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[#78716C]">Transaction details unavailable.</p>
                  )}

                  <div className="pt-3 border-t border-[#E7E2DE]">
                    <span className="text-[#78716C] font-medium block mb-1">
                      Alert Detection Trigger
                    </span>
                    <p className="text-[#1F1B19] bg-white p-3 rounded-lg border border-[#E7E2DE] leading-relaxed">
                      {selectedCase.alert?.reason || selectedCase.description}
                    </p>
                  </div>
                </div>

                {/* Investigation Notes */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#1F1B19]">
                      Investigation Notes &amp; Audit Log
                    </h3>
                    <span className="text-xs text-[#78716C] tabular-nums">
                      {selectedCase.investigationNotes?.length || 0} entries
                    </span>
                  </div>

                  <form onSubmit={handleAddNote} className="space-y-2.5">
                    <label htmlFor="case-note-input" className="sr-only">
                      Add investigation note
                    </label>
                    <textarea
                      id="case-note-input"
                      rows={3}
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Record analyst verification findings, external institution correspondence, or escalation notes..."
                      className="w-full px-3.5 py-2.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-xl text-xs text-[#1F1B19] placeholder-[#78716C] focus:bg-white focus:border-[#620902] focus:outline-none transition-colors"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submittingNote || !newNote.trim()}
                        className="px-4 py-2 bg-[#620902] hover:bg-[#4D0701] text-white rounded-lg text-xs font-semibold disabled:opacity-45 transition-colors"
                      >
                        {submittingNote ? "Saving Note..." : "Add Case Note"}
                      </button>
                    </div>
                  </form>

                  <div className="space-y-3 pt-1">
                    {selectedCase.investigationNotes?.length > 0 ? (
                      selectedCase.investigationNotes.map((note) => (
                        <div
                          key={note.id}
                          className="bg-[#FAF8F6] p-3.5 rounded-xl border border-[#E7E2DE] space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between text-[11px] text-[#78716C]">
                            <span className="font-semibold text-[#620902]">
                              {note.user?.name} ({note.user?.role})
                            </span>
                            <span className="tabular-nums">
                              {formatDateTime(note.createdAt)}
                            </span>
                          </div>
                          <p className="text-[#1F1B19] leading-relaxed whitespace-pre-wrap">
                            {note.content}
                          </p>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-[#78716C] italic py-2">
                        No investigation notes recorded yet.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-[#E7E2DE] rounded-xl p-12">
                <EmptyState
                  icon={CaseFolderIcon}
                  title="Select an investigation case"
                  description="Choose a case from the queue on the left to inspect transaction evidence, update status, and record analyst notes."
                />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
