import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { PageHeader } from "../components/layout/PageHeader";
import { MetricCard } from "../components/ui/MetricCard";
import { ChartCard } from "../components/ui/ChartCard";
import { StatusBadge } from "../components/ui/StatusBadge";
import { RiskBadge } from "../components/ui/RiskBadge";
import { LoadingSkeleton } from "../components/ui/LoadingSkeleton";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import {
  TransactionsIcon,
  AlertTriangleIcon,
  CaseFolderIcon,
  ShieldCheckIcon,
  ReportsIcon,
  CalendarIcon,
  RefreshIcon,
} from "../components/ui/Icons";
import {
  formatCompactCurrency,
  formatCurrency,
  formatShortDate,
  maskAccountIdentifier,
} from "../utils/formatters";

const DATE_RANGES = [
  { id: "all", label: "All Time" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
];

const getDateParams = (rangeId) => {
  if (rangeId === "all") return {};
  const end = new Date();
  const start = new Date();
  if (rangeId === "7d") start.setDate(end.getDate() - 7);
  if (rangeId === "30d") start.setDate(end.getDate() - 30);
  return {
    startDate: start.toISOString().split("T")[0],
    endDate: end.toISOString().split("T")[0],
  };
};

export const Dashboard = () => {
  const [dateRange, setDateRange] = useState("all");
  const [summary, setSummary] = useState(null);
  const [riskDistribution, setRiskDistribution] = useState(null);
  const [fraudTrends, setFraudTrends] = useState([]);
  const [recentTransactions, setRecentTransactions] = useState([]);
  const [recentCases, setRecentCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = getDateParams(dateRange);

    try {
      const [sumRes, riskRes, trendsRes, txRes, casesRes] = await Promise.all([
        api.get("/dashboard/summary", { params }),
        api.get("/dashboard/risk-distribution", { params }),
        api.get("/dashboard/fraud-trends", { params }),
        api.get("/transactions", {
          params: { limit: 5, sortBy: "createdAt", order: "desc", ...params },
        }),
        api.get("/cases", { params: { limit: 4 } }),
      ]);

      if (sumRes.data.success) setSummary(sumRes.data.data);
      if (riskRes.data.success) setRiskDistribution(riskRes.data.data);
      if (trendsRes.data.success) setFraudTrends(trendsRes.data.data || []);
      if (txRes.data.success) setRecentTransactions(txRes.data.data || []);
      if (casesRes.data.success) setRecentCases(casesRes.data.data || []);
    } catch (err) {
      setSummary(null);
      setRiskDistribution(null);
      setFraudTrends([]);
      setRecentTransactions([]);
      setRecentCases([]);
      setError(
        err.response?.data?.message ||
          "Failed to load risk analytics. Ensure the backend service is running and schema migrations are applied."
      );
    } finally {
      setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchDashboardData();
    });
    return () => {
      active = false;
    };
  }, [fetchDashboardData]);

  const riskData = useMemo(
    () => [
      {
        name: "Low (0–30)",
        count: riskDistribution?.lowRisk || 0,
        color: "#15803D",
      },
      {
        name: "Medium (31–70)",
        count: riskDistribution?.mediumRisk || 0,
        color: "#B45309",
      },
      {
        name: "High (71–100)",
        count: riskDistribution?.highRisk || 0,
        color: "#B91C1C",
      },
    ],
    [riskDistribution]
  );

  const decisionData = useMemo(() => {
    const decisions = riskDistribution?.decisions || {
      APPROVE: 0,
      STEP_UP: 0,
      DECLINE: 0,
    };
    return [
      { name: "Approve", value: decisions.APPROVE || 0, color: "#15803D" },
      { name: "Step-Up", value: decisions.STEP_UP || 0, color: "#B45309" },
      { name: "Decline", value: decisions.DECLINE || 0, color: "#B91C1C" },
    ];
  }, [riskDistribution]);

  const totalDecisions = decisionData.reduce((acc, item) => acc + item.value, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Risk Overview"
        description="Real-time transaction screening metrics, ML/rule-engine risk distribution, and active fraud operations."
        actions={
          <>
            <div
              className="inline-flex items-center bg-white border border-[#E7E2DE] rounded-lg p-1 shadow-2xs"
              role="group"
              aria-label="Date range filter"
            >
              <span className="pl-2 pr-1 text-[#78716C]" aria-hidden="true">
                <CalendarIcon className="w-3.5 h-3.5" />
              </span>
              {DATE_RANGES.map((range) => (
                <button
                  key={range.id}
                  type="button"
                  onClick={() => setDateRange(range.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    dateRange === range.id
                      ? "bg-[#620902] text-white"
                      : "text-[#57534E] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
                  }`}
                >
                  {range.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={fetchDashboardData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E7E2DE] hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19] rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshIcon className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </>
        }
      />

      {error && (
        <ErrorState
          title="Dashboard metrics unavailable"
          message={error}
          onRetry={fetchDashboardData}
        />
      )}

      {loading && !summary && !error ? (
        <LoadingSkeleton rows={2} />
      ) : error && !summary ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            "Screened Transactions",
            "Screened Volume",
            "High-Risk Flagged",
            "Confirmed Fraud Feedback",
            "Open Alerts & Cases",
          ].map((label) => (
            <MetricCard
              key={label}
              label={label}
              value="—"
              subtext="Unavailable until backend API recovers"
              tone="neutral"
            />
          ))}
        </div>
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <MetricCard
              label="Screened Transactions"
              value={(summary?.screenedTransactions ?? 0).toLocaleString("en-IN")}
              subtext={`${(summary?.totalReceivedTransactions ?? 0).toLocaleString("en-IN")} received · ${(summary?.unscreenedHistoricalTransactions ?? 0).toLocaleString("en-IN")} unscreened`}
              icon={TransactionsIcon}
              tone="primary"
              to="/transactions"
              linkLabel="Explore transactions"
            />
            <MetricCard
              label="Screened Volume"
              value={
                summary?.hasMultipleCurrencies
                  ? "Multi-Currency"
                  : formatCompactCurrency(summary?.screenedVolumeInr ?? 0)
              }
              subtext={
                summary?.hasMultipleCurrencies
                  ? (summary?.volumeByCurrency || [])
                      .map((v) => `${v.currency} ${v.amount.toLocaleString("en-IN")}`)
                      .join(" · ")
                  : formatCurrency(summary?.screenedVolumeInr ?? 0)
              }
              icon={ReportsIcon}
              tone="neutral"
            />
            <MetricCard
              label="High-Risk Flagged"
              value={(summary?.fraudTransactions ?? 0).toLocaleString("en-IN")}
              subtext={`${summary?.highRiskRate ?? 0}% of screened (predicted risk)`}
              icon={ShieldCheckIcon}
              tone="danger"
            />
            <MetricCard
              label="Confirmed Fraud Feedback"
              value={(summary?.confirmedFraudFeedbackCount ?? 0).toLocaleString("en-IN")}
              subtext={
                summary?.conflictedFeedbackCount > 0
                  ? `${summary.conflictedFeedbackCount} conflicted pending review`
                  : "Verified by external bank feedback"
              }
              icon={AlertTriangleIcon}
              tone="warning"
            />
            <MetricCard
              label="Open Alerts & Cases"
              value={(summary?.openAlerts ?? 0).toLocaleString("en-IN")}
              subtext={`${summary?.pendingCases ?? 0} open cases · ${summary?.totalAlerts ?? 0} total alerts`}
              icon={CaseFolderIcon}
              tone="neutral"
              to="/cases"
              linkLabel="Open case queue"
            />
          </div>

          {/* Integration & Payment Reconciliation Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E7E2DE] rounded-xl p-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#78716C]">Bank Integration</span>
                <StatusBadge
                  value={
                    summary?.integration?.configured
                      ? summary.integration.isEnabled
                        ? "ACTIVE"
                        : "DEACTIVATED"
                      : "UNKNOWN"
                  }
                  label={
                    summary?.integration?.configured
                      ? summary.integration.isEnabled
                        ? "Active"
                        : "Paused"
                      : "Unconfigured"
                  }
                />
              </div>
              <div className="text-xs text-[#1F1B19] font-semibold truncate">
                {summary?.integration?.bankName
                  ? `${summary.integration.bankName} (${summary.integration.bankCode})`
                  : "Single-bank config pending"}
              </div>
              <div className="text-[11px] text-[#78716C]">
                Environment: {summary?.integration?.environment || "SANDBOX"}
              </div>
            </div>

            <div className="bg-white border border-[#E7E2DE] rounded-xl p-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-col justify-between gap-2">
              <span className="text-xs font-medium text-[#78716C]">Active API Credentials</span>
              <div className="text-xl font-semibold text-[#1F1B19] tabular-nums">
                {(summary?.integration?.activeCredentialsCount ?? 0).toLocaleString("en-IN")}
              </div>
              <div className="text-[11px] text-[#78716C]">
                Scoped service keys currently enabled
              </div>
            </div>

            <div className="bg-white border border-[#E7E2DE] rounded-xl p-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-col justify-between gap-2">
              <span className="text-xs font-medium text-[#78716C]">24h Integration Activity</span>
              <div className="text-xl font-semibold text-[#1F1B19] tabular-nums">
                {(summary?.integration?.recentRequests24h ?? 0).toLocaleString("en-IN")}
              </div>
              <div className="text-[11px] text-[#78716C]">
                {(summary?.integration?.recentFailures24h ?? 0).toLocaleString("en-IN")} failed or rejected requests
              </div>
            </div>

            <div className="bg-white border border-[#E7E2DE] rounded-xl p-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] flex flex-col justify-between gap-2">
              <span className="text-xs font-medium text-[#78716C]">Payment Outcomes &amp; Isolation</span>
              <div className="flex flex-wrap gap-2 text-[11px] text-[#1F1B19] tabular-nums">
                <span>Settled: <strong>{summary?.paymentOutcomes?.SETTLED ?? 0}</strong></span>
                <span>Pending: <strong>{summary?.paymentOutcomes?.PENDING ?? 0}</strong></span>
                <span>Declined: <strong>{summary?.paymentOutcomes?.DECLINED ?? 0}</strong></span>
              </div>
              <div className="text-[11px] text-[#78716C]">
                {summary?.sandboxTransactions ?? 0} sandbox playground records excluded
              </div>
            </div>
          </div>

          {/* Primary Charts Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <ChartCard
              title="High-Risk Flagged Activity"
              subtitle="Daily volume of transactions classified as FRAUD by ML inference or fallback rules."
              className="lg:col-span-5"
            >
              <div className="h-64 w-full">
                {fraudTrends.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={fraudTrends}>
                      <defs>
                        <linearGradient id="fgTrendGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#620902" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#620902" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EDE8E4" vertical={false} />
                      <XAxis
                        dataKey="date"
                        stroke="#78716C"
                        tick={{ fontSize: 11, fill: "#78716C" }}
                        tickLine={false}
                        axisLine={{ stroke: "#E7E2DE" }}
                      />
                      <YAxis
                        stroke="#78716C"
                        tick={{ fontSize: 11, fill: "#78716C" }}
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          borderColor: "#E7E2DE",
                          borderRadius: "10px",
                          fontSize: "12px",
                          color: "#1F1B19",
                          boxShadow: "0 4px 12px rgba(31,27,25,0.08)",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="fraudCount"
                        name="High-Risk Flagged"
                        stroke="#620902"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#fgTrendGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    icon={ReportsIcon}
                    title="No high-risk trend data"
                    description="No transactions classified as high risk in the selected period."
                  />
                )}
              </div>
            </ChartCard>

            <ChartCard
              title="Descriptive Score Bands (0–100)"
              subtitle="Historical score distribution only; screening decisions follow each record's active policy version."
              className="lg:col-span-4"
            >
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={riskData} barSize={36}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EDE8E4" vertical={false} />
                    <XAxis
                      dataKey="name"
                      interval={0}
                      stroke="#78716C"
                      tick={{ fontSize: 11, fill: "#78716C" }}
                      tickLine={false}
                      axisLine={{ stroke: "#E7E2DE" }}
                    />
                    <YAxis
                      stroke="#78716C"
                      tick={{ fontSize: 11, fill: "#78716C" }}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#FFFFFF",
                        borderColor: "#E7E2DE",
                        borderRadius: "10px",
                        fontSize: "12px",
                        color: "#1F1B19",
                      }}
                    />
                    <Bar dataKey="count" name="Transactions" radius={[6, 6, 0, 0]}>
                      {riskData.map((entry, idx) => (
                        <Cell key={`risk-cell-${idx}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </ChartCard>

            <ChartCard
              title="Screening Decisions"
              subtitle="Decision mix returned to external payment callers."
              className="lg:col-span-3"
            >
              {totalDecisions > 0 ? (
                <div className="h-64 flex flex-col justify-between">
                  <div className="h-40 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={decisionData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={40}
                          outerRadius={62}
                          paddingAngle={3}
                        >
                          {decisionData.map((entry, idx) => (
                            <Cell key={`dec-cell-${idx}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: "#FFFFFF",
                            borderColor: "#E7E2DE",
                            borderRadius: "10px",
                            fontSize: "12px",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-1.5 pt-2 border-t border-[#F0ECE8]">
                    {decisionData.map((item) => (
                      <div
                        key={item.name}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="flex items-center gap-2 text-[#57534E]">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: item.color }}
                            aria-hidden="true"
                          />
                          <span>{item.name}</span>
                        </span>
                        <span className="font-semibold text-[#1F1B19] tabular-nums">
                          {item.value.toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <EmptyState
                  icon={ShieldCheckIcon}
                  title="No decisions recorded"
                  description="Submit screening evaluations via API to view decision breakdown."
                />
              )}
            </ChartCard>
          </div>

          {/* Recent Transactions & Active Investigations */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <ChartCard
              title="Recent Screened Transactions"
              subtitle="Latest inbound evaluations with masked account identifiers."
              className="lg:col-span-7"
              action={
                <Link
                  to="/transactions"
                  className="text-xs font-medium text-[#620902] hover:text-[#CD5424]"
                >
                  View all &rarr;
                </Link>
              }
            >
              {recentTransactions.length === 0 ? (
                <EmptyState
                  icon={TransactionsIcon}
                  title="No transactions found"
                  description="No transaction records match the selected time window."
                />
              ) : (
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="min-w-full divide-y divide-[#F0ECE8] text-left text-xs">
                    <thead>
                      <tr className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                        <th className="py-2.5 pr-3">Transaction</th>
                        <th className="py-2.5 px-3">Parties</th>
                        <th className="py-2.5 px-3">Amount</th>
                        <th className="py-2.5 px-3">Risk</th>
                        <th className="py-2.5 pl-3 text-right">Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0ECE8]">
                      {recentTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-[#FAF8F6]">
                          <td className="py-3 pr-3">
                            <span className="font-mono font-medium text-[#1F1B19] block">
                              {tx.transactionId}
                            </span>
                            <span className="text-[11px] text-[#78716C]">
                              {tx.transactionType} &middot; {formatShortDate(tx.createdAt)}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-[#57534E] whitespace-nowrap">
                            {maskAccountIdentifier(tx.senderAccountNumber)} &rarr;{" "}
                            {maskAccountIdentifier(tx.receiverAccountNumber)}
                          </td>
                          <td className="py-3 px-3 font-semibold text-[#1F1B19] tabular-nums whitespace-nowrap">
                            {formatCurrency(tx.amount, tx.currency)}
                          </td>
                          <td className="py-3 px-3">
                            <RiskBadge
                              score={tx.riskAssessment?.riskScore}
                              category={
                                tx.riskAssessment?.riskClassification ||
                                tx.riskAssessment?.prediction
                              }
                            />
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <StatusBadge
                              value={tx.screeningDecision || tx.status}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </ChartCard>

            <ChartCard
              title="Active Investigation Queue"
              subtitle="Cases opened automatically for high-risk declined transactions."
              className="lg:col-span-5"
              action={
                <Link
                  to="/cases"
                  className="text-xs font-medium text-[#620902] hover:text-[#CD5424]"
                >
                  Open workspace &rarr;
                </Link>
              }
            >
              {recentCases.length === 0 ? (
                <EmptyState
                  icon={CaseFolderIcon}
                  title="No investigation cases"
                  description="Cases are created when high-risk transactions are flagged."
                />
              ) : (
                <div className="space-y-3">
                  {recentCases.map((c) => (
                    <Link
                      key={c.id}
                      to={`/cases?caseNumber=${encodeURIComponent(c.caseNumber)}`}
                      className="block p-3.5 rounded-xl border border-[#E7E2DE] bg-[#FAF8F6]/60 hover:bg-[#FAF8F6] hover:border-[#D6CFC9] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="font-mono text-xs font-semibold text-[#1F1B19]">
                          {c.caseNumber}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge value={c.priority} />
                          <StatusBadge value={c.status} />
                        </div>
                      </div>
                      <p className="text-xs text-[#57534E] line-clamp-2 leading-relaxed">
                        {c.description}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-[#78716C]">
                        <span>Assignee: {c.assignedTo?.name || "Unassigned"}</span>
                        <span>{formatShortDate(c.openedAt || c.createdAt)}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </ChartCard>
          </div>

          {/* Screening Policy Semantics Reference */}
          <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)]">
            <h2 className="text-sm font-semibold text-[#1F1B19]">
              Screening Decision Policy
            </h2>
            <p className="text-xs text-[#78716C] mt-0.5 mb-4">
              FinGuard AI evaluates fraud risk independently and returns a decision to the integrating institution, which retains control over customer authentication and settlement.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-3.5 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE]">
                <div className="flex items-center justify-between mb-1.5">
                  <StatusBadge value="APPROVE" />
                  <span className="text-[11px] font-mono text-[#78716C]">LOW_RISK &lt; Threshold</span>
                </div>
                <p className="text-xs text-[#57534E] leading-relaxed">
                  Score below the active policy suspicion threshold with complete supported risk context. The external bank retains final settlement authority.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE]">
                <div className="flex items-center justify-between mb-1.5">
                  <StatusBadge value="STEP_UP" />
                  <span className="text-[11px] font-mono text-[#78716C]">Verification-First Default</span>
                </div>
                <p className="text-xs text-[#57534E] leading-relaxed">
                  Score meets active suspicion threshold (or conservative fallback/degraded rule). External bank performs additional customer verification.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE]">
                <div className="flex items-center justify-between mb-1.5">
                  <StatusBadge value="DECLINE" />
                  <span className="text-[11px] font-mono text-[#78716C]">Policy / Critical Safeguard</span>
                </div>
                <p className="text-xs text-[#57534E] leading-relaxed">
                  Issued only via enabled policy decline threshold, critical fallback safeguards, or bank controls. Never auto-confirms fraud (opens Alert &amp; Case).
                </p>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
