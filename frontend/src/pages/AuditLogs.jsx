import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { FilterBar } from "../components/ui/FilterBar";
import { DataTable } from "../components/ui/DataTable";
import { Pagination } from "../components/ui/Pagination";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { ClipboardAuditIcon, CloseIcon } from "../components/ui/Icons";
import { formatDateTime } from "../utils/formatters";

export const AuditLogs = () => {
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [eventType, setEventType] = useState("");
  const [actorType, setActorType] = useState("");
  const [resourceType, setResourceType] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedAudit, setSelectedAudit] = useState(null);

  const fetchAuditLogs = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError(null);
      try {
        const params = { page, limit: 20 };
        if (eventType) params.eventType = eventType;
        if (actorType) params.actorType = actorType;
        if (resourceType) params.resourceType = resourceType;
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;

        const res = await api.get("/audit-logs", { params });
        if (res.data.success) {
          setLogs(res.data.data || []);
          setPagination(res.data.pagination || { page: 1, totalPages: 1, total: 0 });
        }
      } catch (err) {
        setLogs([]);
        setPagination({ page: 1, totalPages: 1, total: 0 });
        setError(err.response?.data?.message || "Failed to load audit logs.");
      } finally {
        setLoading(false);
      }
    },
    [eventType, actorType, resourceType, startDate, endDate]
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchAuditLogs(1);
    });
    return () => {
      active = false;
    };
  }, [fetchAuditLogs]);

  const columns = [
    {
      key: "timestamp",
      header: "Timestamp",
      render: (log) => (
        <span className="text-xs text-[#57534E] whitespace-nowrap tabular-nums">
          {formatDateTime(log.createdAt)}
        </span>
      ),
    },
    {
      key: "eventType",
      header: "Event Type",
      render: (log) => (
        <span className="font-mono text-xs font-semibold text-[#620902]">
          {log.eventType}
        </span>
      ),
    },
    {
      key: "actor",
      header: "Actor",
      render: (log) => (
        <div className="text-xs">
          <span className="font-medium text-[#1F1B19] block">
            {log.actorLabel || log.actorId}
          </span>
          <span className="text-[11px] text-[#78716C]">{log.actorType}</span>
        </div>
      ),
    },
    {
      key: "resource",
      header: "Resource",
      render: (log) => (
        <div className="text-xs">
          <span className="font-medium text-[#1F1B19] block">{log.resourceType}</span>
          <span className="font-mono text-[11px] text-[#78716C]">{log.resourceId}</span>
        </div>
      ),
    },
    {
      key: "summary",
      header: "Summary",
      render: (log) => (
        <span className="text-xs text-[#57534E] line-clamp-2 max-w-md">
          {log.summary}
        </span>
      ),
    },
    {
      key: "inspect",
      header: "Details",
      align: "right",
      render: (log) => (
        <button
          type="button"
          onClick={() => setSelectedAudit(log)}
          className="px-2.5 py-1 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] hover:bg-[#F3EFEA] text-xs font-medium text-[#620902]"
        >
          View
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administrative & Integration Audit Trail"
        description="Immutable PostgreSQL history of bank configuration updates, credential lifecycle changes, payment outcomes, and fraud feedback events."
      />

      <FilterBar>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by event type"
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          >
            <option value="">All Event Types</option>
            <option value="BANK_CONFIG_CREATED">BANK_CONFIG_CREATED</option>
            <option value="BANK_CONFIG_UPDATED">BANK_CONFIG_UPDATED</option>
            <option value="INTEGRATION_ACTIVATED">INTEGRATION_ACTIVATED</option>
            <option value="INTEGRATION_DEACTIVATED">INTEGRATION_DEACTIVATED</option>
            <option value="API_CREDENTIAL_CREATED">API_CREDENTIAL_CREATED</option>
            <option value="API_CREDENTIAL_ROTATED">API_CREDENTIAL_ROTATED</option>
            <option value="API_CREDENTIAL_REVOKED">API_CREDENTIAL_REVOKED</option>
            <option value="PAYMENT_OUTCOME_RECORDED">PAYMENT_OUTCOME_RECORDED</option>
            <option value="FRAUD_FEEDBACK_RECORDED">FRAUD_FEEDBACK_RECORDED</option>
          </select>

          <select
            aria-label="Filter by actor type"
            value={actorType}
            onChange={(e) => setActorType(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          >
            <option value="">All Actors</option>
            <option value="USER">USER</option>
            <option value="SERVICE">SERVICE</option>
            <option value="SYSTEM">SYSTEM</option>
          </select>

          <select
            aria-label="Filter by resource type"
            value={resourceType}
            onChange={(e) => setResourceType(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          >
            <option value="">All Resources</option>
            <option value="BankConfig">BankConfig</option>
            <option value="ApiCredential">ApiCredential</option>
            <option value="Transaction">Transaction</option>
          </select>

          <input
            type="date"
            aria-label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-2.5 py-1.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          />
          <input
            type="date"
            aria-label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-2.5 py-1.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          />
        </div>
      </FilterBar>

      {error ? (
        <ErrorState
          title="Could not load audit trail"
          message={error}
          onRetry={() => fetchAuditLogs(pagination.page)}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={logs}
          loading={loading}
          emptyState={
            <EmptyState
              icon={ClipboardAuditIcon}
              title="No audit events recorded"
              description="Administrative and integration state changes will appear here chronologically."
            />
          }
          footer={
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemCount={logs.length}
              onPageChange={(nextPage) => fetchAuditLogs(nextPage)}
            />
          }
        />
      )}

      {selectedAudit && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#E7E2DE] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7E2DE]">
              <h2 className="text-sm font-semibold text-[#1F1B19]">
                Audit Event Record
              </h2>
              <button
                type="button"
                onClick={() => setSelectedAudit(null)}
                className="p-1 rounded-lg text-[#78716C] hover:text-[#1F1B19]"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-[#620902]">
                  {selectedAudit.eventType}
                </span>
                <StatusBadge value={selectedAudit.actorType} />
              </div>
              <p className="text-[#1F1B19]">{selectedAudit.summary}</p>
              <div className="text-[11px] text-[#78716C] font-mono">
                Event ID: {selectedAudit.eventId}
                <br />
                Correlation ID: {selectedAudit.correlationId || "—"}
              </div>
            </div>
            <pre className="p-3 rounded-lg bg-[#1F1B19] text-[#F7F5F3] font-mono text-[11px] overflow-x-auto">
              {JSON.stringify(selectedAudit.metadata || {}, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
