import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { PageHeader } from "../components/layout/PageHeader";
import { ChartCard } from "../components/ui/ChartCard";
import { StatusBadge } from "../components/ui/StatusBadge";
import { LoadingSkeleton } from "../components/ui/LoadingSkeleton";
import { ErrorState } from "../components/ui/ErrorState";
import { EmptyState } from "../components/ui/EmptyState";
import { DownloadIcon, RefreshIcon, ReportsIcon, UsersIcon, CalendarIcon } from "../components/ui/Icons";
import { formatCurrency } from "../utils/formatters";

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

export const Reports = () => {
  const [dateRange, setDateRange] = useState("all");
  const [summary, setSummary] = useState(null);
  const [fraudByType, setFraudByType] = useState([]);
  const [analysts, setAnalysts] = useState([]);
  const [modelPerf, setModelPerf] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = getDateParams(dateRange);
    try {
      const [sumRes, typeRes, analystRes, perfRes] = await Promise.all([
        api.get("/reports/summary", { params }),
        api.get("/reports/fraud-by-type", { params }),
        api.get("/reports/analyst-workload", { params }),
        api.get("/reports/model-performance", { params }),
      ]);

      if (sumRes.data.success) setSummary(sumRes.data.data);
      if (typeRes.data.success) setFraudByType(typeRes.data.data || []);
      if (analystRes.data.success) setAnalysts(analystRes.data.data || []);
      if (perfRes.data.success) setModelPerf(perfRes.data.data);
    } catch (err) {
      setSummary(null);
      setFraudByType([]);
      setAnalysts([]);
      setModelPerf(null);
      setError(
        err.response?.data?.message || "Failed to generate fraud analytics reports."
      );
    } finally {
      setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchReports();
    });
    return () => {
      active = false;
    };
  }, [fetchReports]);

  const handleExportCsv = () => {
    if (!summary) return;
    const rows = [
      ["Section", "Metric", "Value"],
      ["Transactions", "Total Screened", summary.transactions?.total ?? 0],
      ["Transactions", "Flagged / Declined (Predicted)", summary.transactions?.fraud ?? 0],
      ["Transactions", "Suspected / Step-Up", summary.transactions?.suspicious ?? 0],
      ["Transactions", "Low-Risk / Approved", summary.transactions?.safe ?? 0],
      ["Transactions", "High-Risk Flagged Rate (%)", summary.transactions?.fraudRate ?? 0],
      ["Alerts", "Total Alerts", summary.alerts?.total ?? 0],
      ["Alerts", "Open Alerts", summary.alerts?.open ?? 0],
      ["Alerts", "Resolved Alerts", summary.alerts?.resolved ?? 0],
      ["Cases", "Total Cases", summary.cases?.total ?? 0],
      ["Cases", "Open Cases", summary.cases?.open ?? 0],
      ["Cases", "Confirmed Fraud Cases", summary.cases?.confirmedFraud ?? 0],
      ["Cases", "Confirmed Fraud Feedback", summary.cases?.confirmedFraudFeedback ?? 0],
      ["Cases", "Closed Cases", summary.cases?.closed ?? 0],
      [],
      ["Channel", "Flagged Count", "Flagged Amount (INR)"],
      ...fraudByType.map((ch) => [ch.type, ch.count, ch.totalAmount]),
      [],
      ["Investigator", "Role", "Department", "Assigned Cases", "Assigned Alerts"],
      ...analysts.map((a) => [
        a.name,
        a.role,
        a.department,
        a.activeCases,
        a.activeAlerts,
      ]),
    ];

    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `finguard-executive-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        description="Executive risk screening summaries, payment channel vulnerability breakdown, and investigator workload distribution."
        actions={
          <>
            <div
              className="inline-flex items-center bg-white border border-[#E7E2DE] rounded-lg p-1 shadow-2xs"
              role="group"
              aria-label="Report date range filter"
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
              onClick={fetchReports}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E7E2DE] hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19] rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshIcon className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={loading || Boolean(error) || !summary}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-45 shadow-2xs"
            >
              <DownloadIcon className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={2} />
      ) : error || !summary ? (
        <ErrorState
          title="Could not load report data"
          message={error || "Report analytics are currently unavailable."}
          onRetry={fetchReports}
        />
      ) : (
        <>
          {/* Summary Breakdown Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                Screening Risk Breakdown
              </h2>
              <div className="divide-y divide-[#F0ECE8] text-xs">
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">High-Risk Flagged Rate</span>
                  <span className="font-semibold text-[#B45309] tabular-nums">
                    {summary?.transactions?.fraudRate ?? 0}%
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Flagged / Declined (Predicted)</span>
                  <span className="font-semibold text-[#B91C1C] tabular-nums">
                    {summary?.transactions?.fraud ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Suspected / Step-Up</span>
                  <span className="font-semibold text-[#B45309] tabular-nums">
                    {summary?.transactions?.suspicious ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Low-Risk / Approved</span>
                  <span className="font-semibold text-[#15803D] tabular-nums">
                    {summary?.transactions?.safe ?? 0}
                  </span>
                </div>
              </div>
            </section>

            <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                Investigation Resolution
              </h2>
              <div className="divide-y divide-[#F0ECE8] text-xs">
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Total Cases Opened</span>
                  <span className="font-semibold text-[#1F1B19] tabular-nums">
                    {summary?.cases?.total ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Confirmed Fraud Cases</span>
                  <span className="font-semibold text-[#B91C1C] tabular-nums">
                    {summary?.cases?.confirmedFraud ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Closed / Resolved</span>
                  <span className="font-semibold text-[#15803D] tabular-nums">
                    {summary?.cases?.closed ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Open Case Backlog</span>
                  <span className="font-semibold text-[#620902] tabular-nums">
                    {summary?.cases?.open ?? 0}
                  </span>
                </div>
              </div>
            </section>

            <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#78716C]">
                Alert Triage Efficiency
              </h2>
              <div className="divide-y divide-[#F0ECE8] text-xs">
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Total Alerts Generated</span>
                  <span className="font-semibold text-[#1F1B19] tabular-nums">
                    {summary?.alerts?.total ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Open / Pending Triage</span>
                  <span className="font-semibold text-[#1D4ED8] tabular-nums">
                    {summary?.alerts?.open ?? 0}
                  </span>
                </div>
                <div className="flex justify-between py-2">
                  <span className="text-[#57534E]">Resolved / Triaged</span>
                  <span className="font-semibold text-[#15803D] tabular-nums">
                    {summary?.alerts?.resolved ?? 0}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Channel Chart & Workload */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <ChartCard
              title="High-Risk Events by Payment Channel"
              subtitle="Policy-declined and legacy high-risk predictions grouped across UPI, IMPS, NEFT, RTGS, and CARD channels."
            >
              <div className="h-64 w-full">
                {fraudByType.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={fraudByType} barSize={38}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#EDE8E4" vertical={false} />
                      <XAxis
                        dataKey="type"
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
                        formatter={(value, name) =>
                          name === "Flagged Volume"
                            ? formatCurrency(value)
                            : value
                        }
                        contentStyle={{
                          backgroundColor: "#FFFFFF",
                          borderColor: "#E7E2DE",
                          borderRadius: "10px",
                          fontSize: "12px",
                          color: "#1F1B19",
                        }}
                      />
                      <Bar
                        dataKey="count"
                        name="High-Risk Count"
                        fill="#620902"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    icon={ReportsIcon}
                    title="No channel data yet"
                    description="High-risk channel breakdowns will appear once flagged transactions are recorded."
                  />
                )}
              </div>
            </ChartCard>

            <ChartCard
              title="Investigator Workload"
              subtitle="Assigned fraud cases and alerts across active analysts and managers."
            >
              {analysts.length === 0 ? (
                <EmptyState
                  icon={UsersIcon}
                  title="No active investigators"
                  description="Active analysts and managers appear here once provisioned."
                />
              ) : (
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="min-w-full divide-y divide-[#F0ECE8] text-left text-xs">
                    <thead>
                      <tr className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                        <th className="py-2.5 pr-3">Investigator</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">Department</th>
                        <th className="py-2.5 px-3 text-right">Cases</th>
                        <th className="py-2.5 pl-3 text-right">Alerts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0ECE8]">
                      {analysts.map((a) => (
                        <tr key={a.id} className="hover:bg-[#FAF8F6]">
                          <td className="py-3 pr-3 font-medium text-[#1F1B19]">
                            {a.name}
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge value={a.role} />
                          </td>
                          <td className="py-3 px-3 text-[#57534E]">
                            {a.department?.replace(/_/g, " ")}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-semibold text-[#620902] tabular-nums">
                            {a.activeCases}
                          </td>
                          <td className="py-3 pl-3 text-right font-mono font-semibold text-[#1F1B19] tabular-nums">
                            {a.activeAlerts}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </ChartCard>
          </div>

          {/* Phase 3: Model & Policy Performance Monitoring (Verified Feedback Only) */}
          <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#1F1B19]">
                  Model &amp; Policy Performance Monitoring
                </h2>
                <p className="text-xs text-[#78716C] mt-0.5">
                  Operational REALTIME_SCREENING metrics separating supervised ML classification (verified non-conflicting feedback only), policy recommendations, and actual payment outcomes.
                </p>
              </div>
              <StatusBadge
                value={
                  modelPerf?.modelClassificationMetrics?.sufficientFeedback
                    ? "SUCCESS"
                    : "UNKNOWN"
                }
                label={
                  modelPerf?.modelClassificationMetrics?.statusMessage ||
                  "Insufficient verified feedback"
                }
              />
            </div>

            {modelPerf?.biasNotice && (
              <div className="p-3 rounded-lg bg-[#FEF3C7]/40 border border-[#FDE68A] text-[11px] text-[#78350F]">
                {modelPerf.biasNotice}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {/* 1. Supervised ML Classification */}
              <div className="p-4 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                  1. ML Classification (Verified Feedback)
                </h3>
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Eligible ML Assessments</span>
                    <span className="font-mono font-semibold text-[#1F1B19]">
                      {modelPerf?.mlAssessments ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Verified Feedback Coverage</span>
                    <span className="font-mono font-semibold text-[#1F1B19]">
                      {modelPerf?.verifiedFeedbackCount ?? 0} (
                      {modelPerf?.feedbackCoverage !== null &&
                      modelPerf?.feedbackCoverage !== undefined
                        ? `${modelPerf.feedbackCoverage}%`
                        : "Unavailable"}
                      )
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Confusion (TP / FP / FN / TN)</span>
                    <span className="font-mono text-[#1F1B19]">
                      {modelPerf?.confusionMatrix?.truePositives ?? 0} /{" "}
                      {modelPerf?.confusionMatrix?.falsePositives ?? 0} /{" "}
                      {modelPerf?.confusionMatrix?.falseNegatives ?? 0} /{" "}
                      {modelPerf?.confusionMatrix?.trueNegatives ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Precision / Recall / F1</span>
                    <span className="font-mono font-semibold text-[#620902]">
                      {[
                        modelPerf?.modelClassificationMetrics?.precision,
                        modelPerf?.modelClassificationMetrics?.recall,
                        modelPerf?.modelClassificationMetrics?.f1Score,
                      ]
                        .map((v) => (v !== null && v !== undefined ? `${v}%` : "Unavailable"))
                        .join(" / ")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">False-Positive Rate</span>
                    <span className="font-mono text-[#1F1B19]">
                      {modelPerf?.modelClassificationMetrics?.falsePositiveRate !== null &&
                      modelPerf?.modelClassificationMetrics?.falsePositiveRate !== undefined
                        ? `${modelPerf.modelClassificationMetrics.falsePositiveRate}%`
                        : "Unavailable"}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. Risk Policy & Fallback Stats */}
              <div className="p-4 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                  2. Policy Recommendations &amp; Fallback
                </h3>
                <div className="space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Step-Up Rate</span>
                    <span className="font-mono font-semibold text-[#B45309]">
                      {modelPerf?.policyRecommendationStats?.stepUpRate !== null &&
                      modelPerf?.policyRecommendationStats?.stepUpRate !== undefined
                        ? `${modelPerf.policyRecommendationStats.stepUpRate}%`
                        : "Unavailable"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Decline Rate</span>
                    <span className="font-mono font-semibold text-[#B91C1C]">
                      {modelPerf?.policyRecommendationStats?.declineRate !== null &&
                      modelPerf?.policyRecommendationStats?.declineRate !== undefined
                        ? `${modelPerf.policyRecommendationStats.declineRate}%`
                        : "Unavailable"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Fallback Evaluations</span>
                    <span className="font-mono text-[#1F1B19]">
                      {modelPerf?.fallbackAssessments ?? 0} (
                      {modelPerf?.fallbackRate ?? "—"}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#57534E]">Excluded Conflicts / Inconclusive</span>
                    <span className="font-mono text-[#1F1B19]">
                      {modelPerf?.excludedConflictingFeedbackCount ?? 0} /{" "}
                      {modelPerf?.excludedInconclusiveFeedbackCount ?? 0}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. Payment Outcomes */}
              <div className="p-4 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                  3. Actual Payment Outcomes (Bank-Reported)
                </h3>
                <div className="space-y-1.5">
                  {Object.entries(modelPerf?.paymentOutcomes || {}).map(([k, v]) => (
                    <div key={k} className="flex justify-between">
                      <span className="text-[#57534E]">{k}</span>
                      <span className="font-mono font-semibold text-[#1F1B19]">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {modelPerf?.byVersion?.length > 0 && (
              <div className="overflow-x-auto pt-2">
                <table className="min-w-full divide-y divide-[#F0ECE8] text-left text-xs">
                  <thead>
                    <tr className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                      <th className="py-2 pr-3">Model / Policy</th>
                      <th className="py-2 px-3 text-right">ML / Fallback</th>
                      <th className="py-2 px-3 text-right">Verified</th>
                      <th className="py-2 px-3 text-right">Precision</th>
                      <th className="py-2 px-3 text-right">Recall</th>
                      <th className="py-2 pl-3 text-right">F1</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE8]">
                    {modelPerf.byVersion.map((g, idx) => (
                      <tr key={`${g.modelVersion}-${g.policyVersion}-${idx}`}>
                        <td className="py-2 pr-3 font-mono text-[#1F1B19]">
                          {g.modelVersion} &middot;{" "}
                          {g.policyVersion ? `Policy v${g.policyVersion}` : "Legacy"}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#57534E]">
                          {g.mlAssessments} / {g.fallbackAssessments}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#1F1B19]">
                          {g.verifiedFeedbackCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#1F1B19]">
                          {g.modelClassificationMetrics.precision !== null
                            ? `${g.modelClassificationMetrics.precision}%`
                            : "—"}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#1F1B19]">
                          {g.modelClassificationMetrics.recall !== null
                            ? `${g.modelClassificationMetrics.recall}%`
                            : "—"}
                        </td>
                        <td className="py-2 pl-3 text-right font-mono text-[#1F1B19]">
                          {g.modelClassificationMetrics.f1Score !== null
                            ? `${g.modelClassificationMetrics.f1Score}%`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
