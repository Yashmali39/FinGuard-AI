import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

export const Dashboard = () => {
  const [summary, setSummary] = useState(null);
  const [riskDistribution, setRiskDistribution] = useState(null);
  const [fraudTrends, setFraudTrends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const fetchDashboardData = async () => {
      setLoading(true);
      setError(null);
      try {
        const [sumRes, riskRes, trendsRes] = await Promise.all([
          api.get("/dashboard/summary"),
          api.get("/dashboard/risk-distribution"),
          api.get("/dashboard/fraud-trends"),
        ]);

        if (sumRes.data.success) setSummary(sumRes.data.data);
        if (riskRes.data.success) setRiskDistribution(riskRes.data.data);
        if (trendsRes.data.success) setFraudTrends(trendsRes.data.data || []);
      } catch (err) {
        console.error("Dashboard data fetch error:", err);
        setError("Failed to load dashboard metrics. Ensure backend server is running.");
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();
  }, []);

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-8 flex items-center justify-center text-slate-400">
        <div className="flex flex-col items-center space-y-3">
          <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-sm font-medium">Loading FinGuard Intelligence Dashboard...</p>
        </div>
      </div>
    );
  }

  const riskData = [
    { name: "Low Risk (0-30)", count: riskDistribution?.lowRisk || 0, color: "#10b981" },
    { name: "Medium Risk (31-70)", count: riskDistribution?.mediumRisk || 0, color: "#f59e0b" },
    { name: "High Risk (71-100)", count: riskDistribution?.highRisk || 0, color: "#ef4444" },
  ];

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-6 lg:p-8 text-slate-100">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <span>Financial Fraud Monitoring & Analytics</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Real-time transaction risk screening, machine learning scoring, and active investigation metrics.
            </p>
          </div>

          <div className="flex items-center space-x-3">
            <Link
              to="/bank"
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-2 rounded-lg transition-colors shadow-sm flex items-center gap-1.5"
            >
              <span>💳 Test In Simulator</span>
            </Link>
            <Link
              to="/transactions"
              className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium px-3 py-2 rounded-lg transition-colors"
            >
              View Transactions &rarr;
            </Link>
          </div>
        </div>

        {error && (
          <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 p-4 rounded-lg text-sm">
            {error}
          </div>
        )}

        {/* KPI Cards Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Total Screened
            </span>
            <div className="mt-2 text-2xl font-black text-white">
              {summary?.totalTransactions?.toLocaleString() ?? 0}
            </div>
            <span className="text-[10px] text-slate-500">Live transactions recorded</span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
            <span className="text-[11px] font-bold text-rose-400 uppercase tracking-wider">
              Fraud Detected
            </span>
            <div className="mt-2 text-2xl font-black text-rose-400">
              {summary?.fraudTransactions?.toLocaleString() ?? 0}
            </div>
            <span className="text-[10px] text-slate-500">High-risk transactions declined</span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
            <span className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">
              Fraud Rate
            </span>
            <div className="mt-2 text-2xl font-black text-amber-400">
              {summary?.fraudRate ?? 0}%
            </div>
            <span className="text-[10px] text-slate-500">Ratio of total throughput</span>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm">
            <span className="text-[11px] font-bold text-blue-400 uppercase tracking-wider">
              Open Alerts
            </span>
            <div className="mt-2 text-2xl font-black text-blue-400">
              {summary?.openAlerts ?? 0}
            </div>
            <Link to="/alerts" className="text-[10px] text-blue-400 hover:underline">
              Review active alerts &rarr;
            </Link>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 shadow-sm col-span-2 sm:col-span-1">
            <span className="text-[11px] font-bold text-purple-400 uppercase tracking-wider">
              Active Cases
            </span>
            <div className="mt-2 text-2xl font-black text-purple-400">
              {summary?.pendingCases ?? 0}
            </div>
            <Link to="/cases" className="text-[10px] text-purple-400 hover:underline">
              View investigation cases &rarr;
            </Link>
          </div>
        </div>

        {/* Charts Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Fraud Trends Chart */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm">
            <h3 className="text-sm font-bold text-white mb-1">
              Fraud Activity Trends Over Time
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Daily frequency of transactions classified as FRAUD by AI & Rule Engine.
            </p>

            <div className="h-64 w-full">
              {fraudTrends.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={fraudTrends}>
                    <defs>
                      <linearGradient id="fraudGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" stroke="#64748b" tick={{ fontSize: 11 }} />
                    <YAxis stroke="#64748b" tick={{ fontSize: 11 }} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                      labelStyle={{ color: "#94a3b8" }}
                    />
                    <Area
                      type="monotone"
                      dataKey="fraudCount"
                      name="Fraud Count"
                      stroke="#ef4444"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#fraudGradient)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-full flex items-center justify-center text-slate-500 text-xs">
                  No time-series fraud events logged yet. Execute simulated payments to populate trends.
                </div>
              )}
            </div>
          </div>

          {/* Risk Distribution Chart */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-sm">
            <h3 className="text-sm font-bold text-white mb-1">
              Risk Score Distribution
            </h3>
            <p className="text-xs text-slate-400 mb-4">
              Categorization across Low (&lt;30), Medium (31-70), and High (71+) risk scores.
            </p>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={riskData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#64748b" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#64748b" tick={{ fontSize: 11 }} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                    labelStyle={{ color: "#94a3b8" }}
                  />
                  <Bar dataKey="count" name="Transactions" radius={[4, 4, 0, 0]}>
                    {riskData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Quick Screening Architecture Summary */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5 text-xs text-slate-400">
          <h4 className="text-sm font-bold text-slate-200 mb-2">
            🛡️ FinGuard Active Screening Architecture
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-3">
            <div className="bg-slate-800/40 p-3 rounded-lg border border-slate-700/50">
              <span className="font-semibold text-emerald-400 block mb-1">1. Low Risk (&lt;30)</span>
              <p>Immediate <strong>APPROVE</strong> decision. Forwards to bank processor for atomic debit & credit.</p>
            </div>
            <div className="bg-slate-800/40 p-3 rounded-lg border border-slate-700/50">
              <span className="font-semibold text-amber-400 block mb-1">2. Intermediate Risk (31-70)</span>
              <p><strong>STEP-UP AUTHENTICATION</strong> challenge. Payment held pending simulated OTP verification.</p>
            </div>
            <div className="bg-slate-800/40 p-3 rounded-lg border border-slate-700/50">
              <span className="font-semibold text-rose-400 block mb-1">3. High Risk (&gt;70 / Critical Rules)</span>
              <p>Immediate <strong>DECLINE</strong>. Generates an Alert and automatically opens an Investigation Case.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
