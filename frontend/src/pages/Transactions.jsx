import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { useAuth } from "../context/useAuth";
import { PageHeader } from "../components/layout/PageHeader";
import { FilterBar } from "../components/ui/FilterBar";
import { SearchInput } from "../components/ui/SearchInput";
import { DataTable } from "../components/ui/DataTable";
import { Pagination } from "../components/ui/Pagination";
import { StatusBadge } from "../components/ui/StatusBadge";
import { RiskBadge } from "../components/ui/RiskBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import {
  TransactionsIcon,
  UploadIcon,
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  CheckCircleIcon,
} from "../components/ui/Icons";
import {
  formatCurrency,
  formatDateTime,
  formatShortDate,
  maskAccountIdentifier,
  parseRiskExplanation,
} from "../utils/formatters";

export const Transactions = () => {
  const { user } = useAuth();
  const canUploadCsv = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [riskFilter, setRiskFilter] = useState("");
  const [decisionFilter, setDecisionFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [includeSandbox, setIncludeSandbox] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedTx, setSelectedTx] = useState(null);
  const [revealAccounts, setRevealAccounts] = useState(false);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);
  const [uploadError, setUploadError] = useState(null);

  const fetchTransactions = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError(null);
      try {
        const params = { page, limit: 10 };
        if (search.trim()) params.search = search.trim();
        if (statusFilter) params.status = statusFilter;
        if (riskFilter) params.riskCategory = riskFilter;
        if (decisionFilter) params.screeningDecision = decisionFilter;
        if (typeFilter) params.transactionType = typeFilter;
        if (sourceFilter) params.ingestionSource = sourceFilter;
        if (includeSandbox) params.includeSandbox = "true";
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;

        const res = await api.get("/transactions", { params });
        if (res.data.success) {
          setTransactions(res.data.data || []);
          setPagination(res.data.pagination || { page: 1, totalPages: 1, total: 0 });
        }
      } catch (err) {
        setTransactions([]);
        setPagination({ page: 1, totalPages: 1, total: 0 });
        setError(
          err.response?.data?.message || "Failed to load monitored transactions."
        );
      } finally {
        setLoading(false);
      }
    },
    [search, statusFilter, riskFilter, decisionFilter, typeFilter, sourceFilter, includeSandbox, startDate, endDate]
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchTransactions(1);
    });
    return () => {
      active = false;
    };
  }, [fetchTransactions]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === "Escape") {
        setSelectedTx(null);
        setShowUploadModal(false);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchTransactions(1);
  };

  const handleResetFilters = () => {
    setSearch("");
    setStatusFilter("");
    setRiskFilter("");
    setDecisionFilter("");
    setTypeFilter("");
    setSourceFilter("");
    setIncludeSandbox(false);
    setStartDate("");
    setEndDate("");
  };

  const hasActiveFilters = Boolean(
    search ||
      statusFilter ||
      riskFilter ||
      decisionFilter ||
      typeFilter ||
      sourceFilter ||
      includeSandbox ||
      startDate ||
      endDate
  );

  const openTransactionDetail = async (tx) => {
    setRevealAccounts(false);
    setSelectedTx(tx);
    try {
      const res = await api.get(`/transactions/${tx.id}`);
      if (res.data.success && res.data.data) {
        setSelectedTx(res.data.data);
      }
    } catch {
      // Keep list row snapshot if detail fetch fails
    }
  };

  const handleFileUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;

    setUploadLoading(true);
    setUploadError(null);
    setUploadResult(null);

    const formData = new FormData();
    formData.append("file", uploadFile);

    try {
      const res = await api.post("/transactions/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (res.data.success) {
        setUploadResult(res.data.data);
        fetchTransactions(1);
      }
    } catch (err) {
      setUploadError(err.response?.data?.message || "CSV upload failed.");
    } finally {
      setUploadLoading(false);
    }
  };

  const columns = [
    {
      key: "transactionId",
      header: "Transaction ID",
      render: (tx) => (
        <div>
          <span className="font-mono text-xs font-semibold text-[#1F1B19] block">
            {tx.transactionId}
          </span>
          <span className="font-mono text-[11px] text-[#78716C]">
            {tx.referenceNumber}
          </span>
        </div>
      ),
    },
    {
      key: "parties",
      header: "Accounts",
      render: (tx) => (
        <div className="font-mono text-[11px] text-[#57534E] leading-tight whitespace-nowrap">
          <div>{maskAccountIdentifier(tx.senderAccountNumber)}</div>
          <div className="text-[#78716C]">&rarr; {maskAccountIdentifier(tx.receiverAccountNumber)}</div>
        </div>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      render: (tx) => (
        <span className="font-semibold text-[#1F1B19] tabular-nums whitespace-nowrap">
          {formatCurrency(tx.amount, tx.currency)}
        </span>
      ),
    },
    {
      key: "type",
      header: "Channel",
      render: (tx) => (
        <span className="inline-flex px-2 py-0.5 rounded-md bg-[#FAF8F6] border border-[#E7E2DE] font-mono text-[11px] font-medium text-[#57534E]">
          {tx.transactionType}
        </span>
      ),
    },
    {
      key: "risk",
      header: "Risk Score",
      render: (tx) => (
        <RiskBadge
          score={tx.riskAssessment?.riskScore}
          category={
            tx.riskAssessment?.riskClassification || tx.riskAssessment?.prediction
          }
        />
      ),
    },
    {
      key: "decision",
      header: "Decision",
      render: (tx) => (
        <StatusBadge value={tx.screeningDecision || "UNKNOWN"} />
      ),
    },
    {
      key: "paymentOutcome",
      header: "Outcome",
      render: (tx) => <StatusBadge value={tx.paymentOutcome || "UNKNOWN"} />,
    },
    {
      key: "source",
      header: "Source",
      render: (tx) => {
        const shortLabels = {
          REALTIME_SCREENING: "Realtime",
          HISTORICAL_IMPORT: "Historical",
          SANDBOX_PLAYGROUND: "Sandbox",
          LEGACY_PHASE1: "Legacy P1",
        };
        const src = tx.ingestionSource || "LEGACY_PHASE1";
        return <StatusBadge value={src} label={shortLabels[src] || src} />;
      },
    },
    {
      key: "timestamp",
      header: "Timestamp",
      render: (tx) => (
        <div className="text-[11px] text-[#78716C] tabular-nums leading-tight whitespace-nowrap">
          <div>{formatShortDate(tx.createdAt)}</div>
          <div className="text-[10px]">
            {new Date(tx.createdAt).toLocaleTimeString("en-IN", {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </div>
        </div>
      ),
    },
    {
      key: "action",
      header: "Inspect",
      align: "right",
      render: (tx) => (
        <button
          type="button"
          onClick={() => openTransactionDetail(tx)}
          className="px-2.5 py-1.5 rounded-lg bg-[#FAF8F6] hover:bg-[#F3EFEA] border border-[#E7E2DE] text-xs font-medium text-[#620902] transition-colors"
        >
          Details
        </button>
      ),
    },
  ];

  const parsedExplanation = selectedTx
    ? parseRiskExplanation(selectedTx.riskAssessment?.explanation)
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transaction Monitoring"
        description="Search, filter, and inspect monitored external transactions, screening decisions, and payment outcome metadata."
        actions={
          canUploadCsv && (
            <button
              type="button"
              onClick={() => {
                setUploadResult(null);
                setUploadError(null);
                setUploadFile(null);
                setShowUploadModal(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold rounded-lg transition-colors shadow-2xs"
            >
              <UploadIcon className="w-3.5 h-3.5" />
              <span>Upload Bulk CSV</span>
            </button>
          )
        }
      />

      {/* Search & Filters */}
      <FilterBar>
        <form onSubmit={handleSearchSubmit} className="flex-1 min-w-[260px] flex gap-2">
          <SearchInput
            id="tx-search"
            label="Search transactions"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, ref, or account..."
            className="flex-1"
          />
          <button
            type="submit"
            className="px-3.5 py-2 bg-[#FAF8F6] hover:bg-[#F3EFEA] border border-[#E7E2DE] rounded-lg text-xs font-medium text-[#1F1B19] transition-colors"
          >
            Search
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="tx-risk-filter" className="sr-only">
            Filter by risk category
          </label>
          <select
            id="tx-risk-filter"
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
          >
            <option value="">All Risk Tiers</option>
            <option value="LOW_RISK">Low Risk (Phase 3)</option>
            <option value="SUSPECTED">Suspected (Phase 3)</option>
            <option value="SAFE">Low Risk (Legacy Safe)</option>
            <option value="SUSPICIOUS">Medium Risk (Legacy Suspicious)</option>
            <option value="FRAUD">High Risk (Legacy Flagged)</option>
          </select>

          <label htmlFor="tx-decision-filter" className="sr-only">
            Filter by screening decision
          </label>
          <select
            id="tx-decision-filter"
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
          >
            <option value="">All Decisions</option>
            <option value="APPROVE">Approve</option>
            <option value="STEP_UP">Step-Up</option>
            <option value="DECLINE">Decline</option>
          </select>

          <label htmlFor="tx-status-filter" className="sr-only">
            Filter by monitoring status
          </label>
          <select
            id="tx-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="SCREENED">Screened</option>
            <option value="UNDER_REVIEW">Under Review</option>
            <option value="PENDING">Pending</option>
            <option value="COMPLETED">Completed</option>
            <option value="REJECTED">Rejected</option>
          </select>

          <label htmlFor="tx-type-filter" className="sr-only">
            Filter by channel
          </label>
          <select
            id="tx-type-filter"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
          >
            <option value="">All Channels</option>
            <option value="UPI">UPI</option>
            <option value="IMPS">IMPS</option>
            <option value="NEFT">NEFT</option>
            <option value="RTGS">RTGS</option>
            <option value="CARD">Card</option>
          </select>

          <label htmlFor="tx-source-filter" className="sr-only">
            Filter by ingestion source
          </label>
          <select
            id="tx-source-filter"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-3 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
          >
            <option value="">All Operational Sources</option>
            <option value="REALTIME_SCREENING">Real-Time Screening</option>
            <option value="HISTORICAL_IMPORT">Historical Import</option>
            <option value="LEGACY_PHASE1">Legacy Phase 1</option>
            <option value="SANDBOX_PLAYGROUND">Sandbox Playground</option>
          </select>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-2 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#57534E] cursor-pointer">
            <input
              type="checkbox"
              checked={includeSandbox}
              onChange={(e) => setIncludeSandbox(e.target.checked)}
              className="accent-[#620902]"
            />
            <span>Include Sandbox</span>
          </label>

          <div className="flex items-center gap-1.5">
            <label htmlFor="tx-start-date" className="sr-only">
              Start date
            </label>
            <input
              id="tx-start-date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="px-2.5 py-1.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
            />
            <span className="text-xs text-[#78716C]">to</span>
            <label htmlFor="tx-end-date" className="sr-only">
              End date
            </label>
            <input
              id="tx-end-date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="px-2.5 py-1.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:bg-white focus:border-[#620902] focus:outline-none"
            />
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="px-2.5 py-2 text-xs font-medium text-[#620902] hover:underline"
            >
              Reset
            </button>
          )}
        </div>
      </FilterBar>

      {error ? (
        <ErrorState
          title="Could not load transactions"
          message={error}
          onRetry={() => fetchTransactions(pagination.page)}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={transactions}
          loading={loading}
          emptyState={
            <EmptyState
              icon={TransactionsIcon}
              title="No matching transactions"
              description="Adjust your search query or filters to inspect other monitored transactions."
              action={
                hasActiveFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="px-3 py-1.5 bg-white border border-[#E7E2DE] rounded-lg text-xs font-medium text-[#1F1B19] hover:bg-[#FAF8F6]"
                  >
                    Clear filters
                  </button>
                )
              }
            />
          }
          footer={
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemCount={transactions.length}
              onPageChange={(nextPage) => fetchTransactions(nextPage)}
            />
          }
        />
      )}

      {/* Transaction Detail Modal */}
      {selectedTx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tx-detail-title"
        >
          <div className="bg-white border border-[#E7E2DE] rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E7E2DE]">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="tx-detail-title"
                    className="text-base font-semibold text-[#1F1B19]"
                  >
                    Transaction Assessment
                  </h2>
                  <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-[#FAF8F6] border border-[#E7E2DE] text-[#620902] font-medium">
                    {selectedTx.transactionId}
                  </span>
                </div>
                <p className="text-xs text-[#78716C] mt-1 font-mono">
                  Reference: {selectedTx.referenceNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                aria-label="Close transaction details"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#78716C]">
                Account identifiers are masked by default.
              </span>
              <button
                type="button"
                onClick={() => setRevealAccounts((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#620902] hover:text-[#CD5424]"
              >
                {revealAccounts ? (
                  <>
                    <EyeOffIcon className="w-3.5 h-3.5" />
                    <span>Mask Identifiers</span>
                  </>
                ) : (
                  <>
                    <EyeIcon className="w-3.5 h-3.5" />
                    <span>Reveal Identifiers</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] text-xs">
              <div>
                <span className="text-[#78716C] block mb-0.5">Amount</span>
                <span className="text-base font-semibold text-[#1F1B19] tabular-nums">
                  {formatCurrency(selectedTx.amount, selectedTx.currency)}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Channel</span>
                <span className="font-medium text-[#1F1B19]">
                  {selectedTx.transactionType}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Monitoring Status</span>
                <StatusBadge value={selectedTx.status} />
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Screening Decision</span>
                <StatusBadge value={selectedTx.screeningDecision || "UNKNOWN"} />
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Payment Outcome</span>
                <StatusBadge value={selectedTx.paymentOutcome || "UNKNOWN"} />
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Timestamp</span>
                <span className="text-[#1F1B19] tabular-nums">
                  {formatDateTime(selectedTx.createdAt)}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Sender Identifier</span>
                <span className="font-mono text-[#1F1B19]">
                  {revealAccounts
                    ? selectedTx.senderAccountNumber
                    : maskAccountIdentifier(selectedTx.senderAccountNumber)}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Receiver Identifier</span>
                <span className="font-mono text-[#1F1B19]">
                  {revealAccounts
                    ? selectedTx.receiverAccountNumber
                    : maskAccountIdentifier(selectedTx.receiverAccountNumber)}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Origin Location</span>
                <span className="text-[#1F1B19]">
                  {[selectedTx.city, selectedTx.state, selectedTx.country]
                    .filter(Boolean)
                    .join(", ") || "Not provided"}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">IP Address</span>
                <span className="font-mono text-[#1F1B19]">
                  {selectedTx.ipAddress || "Not provided"}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-[#78716C] block mb-0.5">Device Profile</span>
                <span className="text-[#1F1B19]">
                  {selectedTx.deviceType || "Not provided"}
                  {selectedTx.deviceId ? ` (${selectedTx.deviceId})` : ""}
                </span>
              </div>
              <div>
                <span className="text-[#78716C] block mb-0.5">Ingestion Source</span>
                <StatusBadge value={selectedTx.ingestionSource || "LEGACY_PHASE1"} />
              </div>
            </div>

            {/* Risk Assessment */}
            <div className="border border-[#E7E2DE] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                  Fraud Risk Assessment
                </h3>
                {selectedTx.riskAssessment && (
                  <RiskBadge
                    score={selectedTx.riskAssessment.riskScore}
                    category={
                      selectedTx.riskAssessment.riskClassification ||
                      selectedTx.riskAssessment.prediction
                    }
                  />
                )}
              </div>

              {selectedTx.riskAssessment ? (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[#57534E]">
                    <div>
                      <span className="block text-[11px] text-[#78716C]">Risk Classification</span>
                      <strong className="text-[#1F1B19]">
                        {selectedTx.riskAssessment.riskClassification ||
                          selectedTx.riskAssessment.prediction}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#78716C]">Recommendation</span>
                      <strong className="text-[#1F1B19]">
                        {selectedTx.screeningDecision || "N/A"}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#78716C]">Evaluation Method</span>
                      <strong className="font-mono text-[#1F1B19]">
                        {selectedTx.riskAssessment.evaluationSource || "ML"}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#78716C]">Model &amp; Schema</span>
                      <strong className="font-mono text-[#620902]">
                        {selectedTx.riskAssessment.modelVersion}
                        {selectedTx.riskAssessment.featureSchemaVersion
                          ? ` (${selectedTx.riskAssessment.featureSchemaVersion})`
                          : ""}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#78716C]">Policy Version</span>
                      <strong className="font-mono text-[#1F1B19]">
                        {selectedTx.riskAssessment.policyVersion
                          ? `v${selectedTx.riskAssessment.policyVersion}`
                          : "Legacy pre-Phase 3"}
                      </strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#78716C]">Confidence</span>
                      <strong className="text-[#1F1B19] tabular-nums">
                        {selectedTx.riskAssessment.confidence !== null &&
                        selectedTx.riskAssessment.confidence !== undefined
                          ? `${(selectedTx.riskAssessment.confidence * 100).toFixed(1)}%`
                          : "Unavailable (Uncalibrated / Rules)"}
                      </strong>
                    </div>
                  </div>

                  {parsedExplanation?.reasonCodes?.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {parsedExplanation.reasonCodes.map((code) => (
                        <span
                          key={code}
                          className="px-1.5 py-0.5 rounded bg-white border border-[#E7E2DE] font-mono text-[10px] text-[#620902]"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  )}

                  {selectedTx.riskAssessment.mlExplanations?.topContributors?.length > 0 ? (
                    <div className="bg-[#FAF8F6] p-3.5 rounded-lg border border-[#E7E2DE] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-[#1F1B19]">
                          Model Feature Attributions (TreeSHAP Probability Space)
                        </p>
                        <span className="font-mono text-[10px] text-[#78716C]">
                          Base {selectedTx.riskAssessment.mlExplanations.baseValue} &middot;{" "}
                          {selectedTx.riskAssessment.mlExplanations.latencyMs} ms
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {selectedTx.riskAssessment.mlExplanations.topContributors
                          .slice(0, 6)
                          .map((c) => (
                            <div
                              key={c.feature}
                              className="flex items-center justify-between px-2 py-1 rounded bg-white border border-[#E7E2DE]"
                            >
                              <span className="font-mono text-[#1F1B19]">
                                {c.feature}={String(c.value)}
                              </span>
                              <span
                                className={`font-mono font-semibold tabular-nums ${
                                  c.direction === "INCREASES_RISK"
                                    ? "text-[#B91C1C]"
                                    : c.direction === "DECREASES_RISK"
                                      ? "text-[#15803D]"
                                      : "text-[#78716C]"
                                }`}
                              >
                                {c.scorePointsContribution > 0 ? "+" : ""}
                                {c.scorePointsContribution} pts
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  ) : (
                    <div className="bg-[#FAF8F6] p-3 rounded-lg border border-[#E7E2DE] text-[#78716C]">
                      ML feature attributions:{" "}
                      <span className="font-mono text-[#1F1B19]">
                        {selectedTx.riskAssessment.explanationStatus || "Unavailable"}
                      </span>
                    </div>
                  )}

                  <div className="bg-[#FAF8F6] p-3.5 rounded-lg border border-[#E7E2DE]">
                    <p className="font-medium text-[#1F1B19] mb-1">
                      Assessment &amp; Policy Rationale
                    </p>
                    {parsedExplanation?.indicators?.length > 0 ? (
                      <ul className="space-y-1 list-disc list-inside text-[#57534E]">
                        {parsedExplanation.indicators.map((ind, idx) => (
                          <li key={idx}>{ind}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[#57534E] leading-relaxed">
                        {parsedExplanation?.explanation}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#78716C]">
                  No risk assessment recorded for this transaction (historical import).
                </p>
              )}
            </div>

            {/* Payment Outcome History */}
            {selectedTx.outcomeEvents?.length > 0 && (
              <div className="border border-[#E7E2DE] rounded-xl p-4 space-y-2 text-xs">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                  Payment Outcome History
                </h3>
                <div className="space-y-2">
                  {selectedTx.outcomeEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE] flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-medium text-[#1F1B19]">
                          {ev.previousOutcome} &rarr; {ev.reportedOutcome}
                        </span>
                        <span className="block text-[11px] text-[#78716C]">
                          Event {ev.eventId} &middot; {formatDateTime(ev.occurredAt)}
                        </span>
                        {ev.discrepancyFlag && (
                          <span className="block text-[11px] text-[#B91C1C] font-medium mt-0.5">
                            Discrepancy: {ev.discrepancyNote}
                          </span>
                        )}
                      </div>
                      <StatusBadge value={ev.reportedOutcome} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Verified Fraud Feedback */}
            {selectedTx.fraudFeedbacks?.length > 0 && (
              <div className="border border-[#E7E2DE] rounded-xl p-4 space-y-2 text-xs">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                  Verified Fraud Feedback
                </h3>
                <div className="space-y-2">
                  {selectedTx.fraudFeedbacks.map((fb) => (
                    <div
                      key={fb.id}
                      className="p-2.5 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge value={fb.label} />
                        <span className="text-[11px] text-[#78716C]">
                          {formatDateTime(fb.occurredAt)}
                        </span>
                      </div>
                      <p className="text-[#57534E]">{fb.reason}</p>
                      {fb.hasConflict && (
                        <p className="text-[11px] text-[#B45309] font-medium">
                          Conflict flagged: {fb.conflictNote}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-[#E7E2DE]">
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="px-4 py-2 bg-[#FAF8F6] hover:bg-[#F3EFEA] border border-[#E7E2DE] text-[#1F1B19] text-xs font-medium rounded-lg transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Upload Modal */}
      {showUploadModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="csv-upload-title"
        >
          <div className="bg-white border border-[#E7E2DE] rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="flex justify-between items-center pb-3 border-b border-[#E7E2DE]">
              <h2
                id="csv-upload-title"
                className="text-base font-semibold text-[#1F1B19]"
              >
                Bulk Ingest Transactions (CSV)
              </h2>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                aria-label="Close upload dialog"
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            {uploadError && (
              <div
                role="alert"
                className="bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs p-3 rounded-lg"
              >
                {uploadError}
              </div>
            )}

            {uploadResult ? (
              <div className="bg-[#F0FDF4] border border-[#BBF7D0] p-4 rounded-xl text-xs space-y-3">
                <div className="flex items-center gap-2 font-semibold text-[#15803D]">
                  <CheckCircleIcon className="w-4 h-4" />
                  <span>CSV Ingestion Complete</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[#1F1B19] tabular-nums">
                  <div>Total Rows: <strong>{uploadResult.totalRows}</strong></div>
                  <div>Valid Rows: <strong>{uploadResult.validRows}</strong></div>
                  <div>Duplicates Skipped: <strong>{uploadResult.duplicateRows}</strong></div>
                  <div>Inserted: <strong>{uploadResult.insertedRows}</strong></div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="w-full py-2 bg-[#15803D] hover:bg-[#166534] text-white rounded-lg font-semibold text-xs transition-colors"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleFileUpload} className="space-y-4">
                <div className="border-2 border-dashed border-[#D6CFC9] hover:border-[#620902]/50 p-6 rounded-xl text-center bg-[#FAF8F6]">
                  <label
                    htmlFor="csv-file-input"
                    className="block text-xs font-medium text-[#1F1B19] mb-2"
                  >
                    Select a transaction CSV file
                  </label>
                  <input
                    id="csv-file-input"
                    type="file"
                    accept=".csv"
                    required
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    className="block w-full text-xs text-[#57534E] file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border file:border-[#E7E2DE] file:text-xs file:font-semibold file:bg-white file:text-[#1F1B19] hover:file:bg-[#F3EFEA]"
                  />
                  <p className="text-[11px] text-[#78716C] mt-3 leading-relaxed">
                    Historical CSV rows are stored as <code className="text-[#1F1B19]">HISTORICAL_IMPORT</code>{" "}
                    (<code className="text-[#1F1B19]">PENDING</code>, unscreened). Required columns:{" "}
                    <code className="text-[#1F1B19]">transactionId</code>,{" "}
                    <code className="text-[#1F1B19]">referenceNumber</code>,{" "}
                    <code className="text-[#1F1B19]">senderAccountNumber</code>,{" "}
                    <code className="text-[#1F1B19]">receiverAccountNumber</code>,{" "}
                    <code className="text-[#1F1B19]">amount</code>,{" "}
                    <code className="text-[#1F1B19]">transactionType</code>. Optional:{" "}
                    <code className="text-[#1F1B19]">currency</code>,{" "}
                    <code className="text-[#1F1B19]">deviceId</code>,{" "}
                    <code className="text-[#1F1B19]">deviceType</code>,{" "}
                    <code className="text-[#1F1B19]">ipAddress</code>,{" "}
                    <code className="text-[#1F1B19]">city</code>,{" "}
                    <code className="text-[#1F1B19]">state</code>,{" "}
                    <code className="text-[#1F1B19]">country</code>.
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[#E7E2DE]">
                  <button
                    type="button"
                    onClick={() => setShowUploadModal(false)}
                    className="px-3.5 py-2 bg-white border border-[#E7E2DE] hover:bg-[#FAF8F6] text-[#1F1B19] text-xs font-medium rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={uploadLoading || !uploadFile}
                    className="px-4 py-2 bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold rounded-lg disabled:opacity-50"
                  >
                    {uploadLoading ? "Uploading..." : "Upload & Ingest"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
