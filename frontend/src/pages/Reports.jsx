import React, { useEffect, useState } from "react";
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

export const Reports = () => {
  const [summary, setSummary] = useState(null);
  const [fraudByType, setFraudByType] = useState([]);
  const [analysts, setAnalysts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchReports = async () => {
      setLoading(true);
      try {
        const [sumRes, typeRes, analystRes] = await Promise.all([
          api.get("/reports/summary"),
          api.get("/reports/fraud-by-type"),
          api.get("/reports/analyst-workload"),
        ]);

        if (sumRes.data.success) setSummary(sumRes.data.data);
        if (typeRes.data.success) setFraudByType(sumRes.data.data ? typeRes.data.data : []);
        if (analystRes.data.success) setAnalysts(analystRes.data.data);
      } catch (err) {
        console.error("Failed to load reports:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchReports();
  }, []);

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-8 flex items-center justify-center text-slate-400">
        <p className="text-sm font-medium">Generating Executive Fraud Intelligence Reports...</p>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-6 lg:p-8 text-slate-100">
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="border-b border-slate-800 pb-5">
          <h1 className="text-2xl font-black text-white tracking-tight">
            Fraud Analytics & Executive Reporting
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Aggregated institutional risk metrics, channel vulnerability breakdowns, and investigator workload statistics.
          </p>
        </div>

        {/* Executive Metrics Overview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Channel Fraud Vulnerability
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Overall Fraud Rate</span>
                <span className="font-bold text-amber-400">{summary?.transactions?.fraudRate ?? 0}%</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Declined Transactions</span>
                <span className="font-bold text-rose-400">{summary?.transactions?.fraud ?? 0}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Suspicious Step-Up Count</span>
                <span className="font-bold text-amber-400">{summary?.transactions?.suspicious ?? 0}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">Safe Approved Count</span>
                <span className="font-bold text-emerald-400">{summary?.transactions?.safe ?? 0}</span>
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Investigation Resolution Velocity
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Total Cases Opened</span>
                <span className="font-bold text-white">{summary?.cases?.total ?? 0}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Confirmed Fraud Cases</span>
                <span className="font-bold text-rose-400">{summary?.cases?.confirmedFraud ?? 0}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Resolved / Closed Cases</span>
                <span className="font-bold text-emerald-400">{summary?.cases?.closed ?? 0}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">Active Backlog</span>
                <span className="font-bold text-purple-400">{summary?.cases?.open ?? 0}</span>
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Alert Triage Efficiency
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Total Generated Alerts</span>
                <span className="font-bold text-white">{summary?.alerts?.total ?? 0}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-800">
                <span className="text-slate-400">Open / Pending Triage</span>
                <span className="font-bold text-blue-400">{summary?.alerts?.open ?? 0}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-slate-400">Resolved Alerts</span>
                <span className="font-bold text-emerald-400">{summary?.alerts?.resolved ?? 0}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Charts & Analyst Workload Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Fraud Count by Channel */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm">
            <h3 className="text-sm font-bold text-white mb-1">
              Fraud Events by Transaction Channel
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Breakdown of high-risk transactions across UPI, IMPS, NEFT, RTGS, and Card channels.
            </p>

            <div className="h-64 w-full">
              {fraudByType.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={fraudByType}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="type" stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                      labelStyle={{ color: "#94a3b8" }}
                    />
                    <Bar dataKey="count" name="Fraud Count" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                  No channel fraud distribution data logged yet.
                </div>
              )}
            </div>
          </div>

          {/* Analyst Workload Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm">
            <h3 className="text-sm font-bold text-white mb-1">
              Investigator Workload & Capacity
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Real-time distribution of open investigation cases and alerts assigned per analyst.
            </p>

            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
                <thead className="text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-2.5">Investigator</th>
                    <th className="py-2.5">Department</th>
                    <th className="py-2.5">Active Cases</th>
                    <th className="py-2.5">Active Alerts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-slate-300">
                  {analysts.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 font-semibold text-white">{a.name}</td>
                      <td className="py-2.5 text-slate-400">{a.department?.replace("_", " ")}</td>
                      <td className="py-2.5">
                        <span className="px-2 py-0.5 rounded font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                          {a.activeCases}
                        </span>
                      </td>
                      <td className="py-2.5">
                        <span className="px-2 py-0.5 rounded font-mono font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                          {a.activeAlerts}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
