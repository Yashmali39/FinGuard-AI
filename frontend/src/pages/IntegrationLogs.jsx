import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { FilterBar } from "../components/ui/FilterBar";
import { DataTable } from "../components/ui/DataTable";
import { Pagination } from "../components/ui/Pagination";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { ActivityLogIcon, CloseIcon } from "../components/ui/Icons";
import { formatDateTime } from "../utils/formatters";

export const IntegrationLogs = () => {
  const [logs, setLogs] = useState([]);
  const [credentials, setCredentials] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [operation, setOperation] = useState("");
  const [resultCategory, setResultCategory] = useState("");
  const [credentialId, setCredentialId] = useState("");
  const [httpStatus, setHttpStatus] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedLog, setSelectedLog] = useState(null);

  const fetchLogs = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError(null);
      try {
        const params = { page, limit: 20 };
        if (operation) params.operation = operation;
        if (resultCategory) params.resultCategory = resultCategory;
        if (credentialId) params.credentialId = credentialId;
        if (httpStatus) params.httpStatus = httpStatus;
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;

        const res = await api.get("/integration/logs", { params });
        if (res.data.success) {
          setLogs(res.data.data || []);
          setPagination(res.data.pagination || { page: 1, totalPages: 1, total: 0 });
        }
      } catch (err) {
        setLogs([]);
        setPagination({ page: 1, totalPages: 1, total: 0 });
        setError(err.response?.data?.message || "Failed to load integration logs.");
      } finally {
        setLoading(false);
      }
    },
    [operation, resultCategory, credentialId, httpStatus, startDate, endDate]
  );

  useEffect(() => {
    api
      .get("/integration/credentials")
      .then((res) => {
        if (res.data.success) setCredentials(res.data.data || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchLogs(1);
    });
    return () => {
      active = false;
    };
  }, [fetchLogs]);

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
      key: "service",
      header: "Service",
      render: (log) => (
        <div className="text-xs">
          <span className="font-medium text-[#1F1B19] block">
            {log.serviceName || log.credential?.name || "Unauthenticated"}
          </span>
          {log.credential?.keyPrefix && (
            <span className="font-mono text-[11px] text-[#78716C]">
              {log.credential.keyPrefix}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "operation",
      header: "Operation",
      render: (log) => (
        <div>
          <span className="font-mono text-xs text-[#1F1B19] block">
            {log.operation}
          </span>
          <span className="font-mono text-[11px] text-[#78716C]">
            {log.method} {log.path}
          </span>
        </div>
      ),
    },
    {
      key: "status",
      header: "HTTP / Result",
      render: (log) => (
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-xs font-semibold text-[#1F1B19] tabular-nums">
            {log.httpStatus}
          </span>
          <StatusBadge value={log.resultCategory} />
        </div>
      ),
    },
    {
      key: "duration",
      header: "Duration",
      render: (log) => (
        <span className="font-mono text-xs text-[#57534E] tabular-nums">
          {log.durationMs} ms
        </span>
      ),
    },
    {
      key: "refs",
      header: "References",
      render: (log) => (
        <div className="text-[11px] font-mono text-[#57534E]">
          <div>{log.transactionRef || "—"}</div>
          {log.isReplay && <StatusBadge value="REPLAY" />}
        </div>
      ),
    },
    {
      key: "inspect",
      header: "Details",
      align: "right",
      render: (log) => (
        <button
          type="button"
          onClick={() => setSelectedLog(log)}
          className="px-2.5 py-1 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] hover:bg-[#F3EFEA] text-xs font-medium text-[#620902]"
        >
          Inspect
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integration Activity Logs"
        description="Sanitized operational telemetry for external service-to-service screening, payment outcome, and fraud feedback requests."
      />

      <FilterBar>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by service"
            value={credentialId}
            onChange={(e) => setCredentialId(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          >
            <option value="">All Services</option>
            {credentials.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.keyPrefix})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by operation"
            value={operation}
            onChange={(e) => setOperation(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          >
            <option value="">All Operations</option>
            <option value="SCREENING_EVALUATE">SCREENING_EVALUATE</option>
            <option value="PAYMENT_OUTCOME">PAYMENT_OUTCOME</option>
            <option value="FRAUD_FEEDBACK">FRAUD_FEEDBACK</option>
          </select>

          <select
            aria-label="Filter by result category"
            value={resultCategory}
            onChange={(e) => setResultCategory(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          >
            <option value="">All Categories</option>
            <option value="SUCCESS">SUCCESS</option>
            <option value="REPLAY">REPLAY</option>
            <option value="DEGRADED_ML">DEGRADED_ML</option>
            <option value="AUTH_FAILURE">AUTH_FAILURE</option>
            <option value="FORBIDDEN">FORBIDDEN</option>
            <option value="RATE_LIMITED">RATE_LIMITED</option>
            <option value="VALIDATION_ERROR">VALIDATION_ERROR</option>
            <option value="CONFLICT">CONFLICT</option>
            <option value="ERROR">ERROR</option>
          </select>

          <input
            type="number"
            placeholder="HTTP status"
            value={httpStatus}
            onChange={(e) => setHttpStatus(e.target.value)}
            className="w-28 px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs"
          />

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
          title="Could not load integration logs"
          message={error}
          onRetry={() => fetchLogs(pagination.page)}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={logs}
          loading={loading}
          emptyState={
            <EmptyState
              icon={ActivityLogIcon}
              title="No integration requests recorded"
              description="External API calls to screening, payment outcome, and fraud feedback endpoints will appear here."
            />
          }
          footer={
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemCount={logs.length}
              onPageChange={(nextPage) => fetchLogs(nextPage)}
            />
          }
        />
      )}

      {selectedLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-[#E7E2DE] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl text-xs">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7E2DE]">
              <h2 className="text-sm font-semibold text-[#1F1B19]">
                Sanitized Request Metadata
              </h2>
              <button
                type="button"
                onClick={() => setSelectedLog(null)}
                className="p-1 rounded-lg text-[#78716C] hover:text-[#1F1B19]"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
              <div>
                <span className="text-[#78716C] block">Request / Correlation ID</span>
                <span className="font-mono text-[#1F1B19] break-all">
                  {selectedLog.requestId}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block">Result Category</span>
                <StatusBadge value={selectedLog.resultCategory} />
              </div>
              <div>
                <span className="text-[#78716C] block">Transaction Ref</span>
                <span className="font-mono text-[#1F1B19]">
                  {selectedLog.transactionRef || "—"}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block">Assessment Ref</span>
                <span className="font-mono text-[#1F1B19]">
                  {selectedLog.assessmentRef || "—"}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block">Error Code</span>
                <span className="font-mono text-[#B91C1C]">
                  {selectedLog.errorCode || "None"}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block">Duration</span>
                <span className="font-mono text-[#1F1B19]">
                  {selectedLog.durationMs} ms
                </span>
              </div>
            </div>
            <p className="text-[11px] text-[#78716C]">
              Raw request bodies, Authorization headers, and API keys are never stored.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
