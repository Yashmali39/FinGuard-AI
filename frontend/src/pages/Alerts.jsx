import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { FilterBar } from "../components/ui/FilterBar";
import { StatusBadge } from "../components/ui/StatusBadge";
import { RiskBadge } from "../components/ui/RiskBadge";
import { Pagination } from "../components/ui/Pagination";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { LoadingSkeleton } from "../components/ui/LoadingSkeleton";
import { AlertTriangleIcon, CaseFolderIcon } from "../components/ui/Icons";
import {
  formatCurrency,
  formatDateTime,
  maskAccountIdentifier,
} from "../utils/formatters";

export const Alerts = () => {
  const [alerts, setAlerts] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [updatingId, setUpdatingId] = useState(null);

  const fetchAlerts = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError(null);
      try {
        const params = { page, limit: 15 };
        if (statusFilter) params.status = statusFilter;
        if (severityFilter) params.severity = severityFilter;

        const res = await api.get("/alerts", { params });
        if (res.data.success) {
          setAlerts(res.data.data || []);
          setPagination(res.data.pagination || { page: 1, totalPages: 1, total: 0 });
        }
      } catch (err) {
        setAlerts([]);
        setPagination({ page: 1, totalPages: 1, total: 0 });
        setError(
          err.response?.data?.message || "Failed to load fraud alerts."
        );
      } finally {
        setLoading(false);
      }
    },
    [statusFilter, severityFilter]
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchAlerts(1);
    });
    return () => {
      active = false;
    };
  }, [fetchAlerts]);

  const handleStatusChange = async (alertId, newStatus) => {
    setUpdatingId(alertId);
    setActionError(null);
    try {
      const res = await api.patch(`/alerts/${alertId}`, { status: newStatus });
      if (res.data.success) {
        setAlerts((prev) =>
          prev.map((a) => (a.id === alertId ? { ...a, status: newStatus } : a))
        );
      }
    } catch (err) {
      setActionError(
        err.response?.data?.message || "Failed to update alert status."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fraud Alerts"
        description="Triage high-severity alerts triggered by ML scoring or fallback rules and escalate directly into case dossiers."
      />

      <FilterBar>
        <div className="flex flex-wrap items-center gap-3 w-full justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <label htmlFor="alert-status-filter" className="sr-only">
                Filter by alert status
              </label>
              <select
                id="alert-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
              >
                <option value="">All Statuses</option>
                <option value="OPEN">Open</option>
                <option value="IN_PROGRESS">In Progress</option>
                <option value="RESOLVED">Resolved</option>
                <option value="FALSE_POSITIVE">False Positive</option>
              </select>
            </div>

            <div>
              <label htmlFor="alert-severity-filter" className="sr-only">
                Filter by alert severity
              </label>
              <select
                id="alert-severity-filter"
                value={severityFilter}
                onChange={(e) => setSeverityFilter(e.target.value)}
                className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
              >
                <option value="">All Severities</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>

            {(statusFilter || severityFilter) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("");
                  setSeverityFilter("");
                }}
                className="text-xs font-medium text-[#620902] hover:underline px-2"
              >
                Reset
              </button>
            )}
          </div>

          <span className="text-xs text-[#78716C] tabular-nums">
            {error ? (
              <span className="text-[#B91C1C] font-medium">Alert count unavailable</span>
            ) : (
              <>
                <strong className="text-[#1F1B19]">{pagination.total ?? alerts.length}</strong>{" "}
                matching alerts
              </>
            )}
          </span>
        </div>
      </FilterBar>

      {actionError && (
        <ErrorState
          title="Alert update failed"
          message={actionError}
        />
      )}

      {loading ? (
        <LoadingSkeleton rows={3} />
      ) : error ? (
        <ErrorState
          title="Could not load alerts"
          message={error}
          onRetry={() => fetchAlerts(pagination.page)}
        />
      ) : alerts.length === 0 ? (
        <div className="bg-white border border-[#E7E2DE] rounded-xl p-8">
          <EmptyState
            icon={AlertTriangleIcon}
            title="No fraud alerts found"
            description="No alerts match the selected severity or triage status filters."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const isCritical = alert.severity === "CRITICAL";
            return (
              <article
                key={alert.id}
                className={`bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-3.5 ${
                  isCritical ? "border-l-4 border-l-[#B91C1C]" : ""
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[#F0ECE8]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusBadge value={alert.severity} />
                    <span className="font-mono text-xs font-semibold text-[#1F1B19]">
                      {alert.transaction?.transactionId || "TXN N/A"}
                    </span>
                    {alert.transaction?.amount !== undefined && (
                      <span className="text-xs font-semibold text-[#1F1B19] tabular-nums">
                        {formatCurrency(
                          alert.transaction.amount,
                          alert.transaction.currency
                        )}
                      </span>
                    )}
                    {alert.transaction?.riskAssessment && (
                      <RiskBadge
                        score={alert.transaction.riskAssessment.riskScore}
                        category={
                          alert.transaction.riskAssessment.riskClassification ||
                          alert.transaction.riskAssessment.prediction
                        }
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor={`alert-status-${alert.id}`}
                      className="text-xs text-[#78716C]"
                    >
                      Status:
                    </label>
                    <select
                      id={`alert-status-${alert.id}`}
                      value={alert.status}
                      disabled={updatingId === alert.id}
                      onChange={(e) => handleStatusChange(alert.id, e.target.value)}
                      className="px-2.5 py-1.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs font-medium text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none disabled:opacity-50"
                    >
                      <option value="OPEN">Open</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="RESOLVED">Resolved</option>
                      <option value="FALSE_POSITIVE">False Positive</option>
                    </select>

                    {alert.fraudCase && (
                      <Link
                        to={`/cases?caseNumber=${encodeURIComponent(
                          alert.fraudCase.caseNumber
                        )}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#620902]/[0.07] hover:bg-[#620902]/[0.12] text-[#620902] border border-[#620902]/20 text-xs font-semibold transition-colors"
                      >
                        <CaseFolderIcon className="w-3.5 h-3.5" />
                        <span>{alert.fraudCase.caseNumber}</span>
                      </Link>
                    )}
                  </div>
                </div>

                <div className="bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg p-3 text-xs text-[#1F1B19]">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C] block mb-1">
                    Detection Trigger
                  </span>
                  <p className="leading-relaxed text-[#57534E]">{alert.reason}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78716C]">
                  <div className="flex flex-wrap items-center gap-4">
                    <span>
                      Source:{" "}
                      <strong className="font-medium text-[#1F1B19]">
                        {alert.generatedBy?.replace(/_/g, " ")}
                      </strong>
                    </span>
                    <span>
                      Assigned:{" "}
                      <strong className="font-medium text-[#1F1B19]">
                        {alert.assignedTo?.name || "Unassigned"}
                      </strong>
                    </span>
                    {alert.transaction && (
                      <span className="font-mono">
                        {maskAccountIdentifier(alert.transaction.senderAccountNumber)}{" "}
                        &rarr;{" "}
                        {maskAccountIdentifier(alert.transaction.receiverAccountNumber)}
                      </span>
                    )}
                  </div>
                  <span className="tabular-nums">
                    {formatDateTime(alert.createdAt)}
                  </span>
                </div>
              </article>
            );
          })}

          <div className="bg-white border border-[#E7E2DE] rounded-xl overflow-hidden">
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemCount={alerts.length}
              onPageChange={(nextPage) => fetchAlerts(nextPage)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
