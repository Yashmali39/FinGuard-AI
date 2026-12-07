import React, { useEffect, useState } from "react";
import api from "../services/api";

export const Transactions = () => {
  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedTx, setSelectedTx] = useState(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadLoading, setUploadLoading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);
  const [uploadError, setUploadError] = useState(null);

  const fetchTransactions = async (page = 1) => {
    setLoading(true);
    try {
      const params = { page, limit: 10 };
      if (search) params.search = search;
      if (statusFilter) params.status = statusFilter;
      if (typeFilter) params.transactionType = typeFilter;

      const res = await api.get("/transactions", { params });
      if (res.data.success) {
        setTransactions(res.data.data);
        setPagination(res.data.pagination);
      }
    } catch (err) {
      console.error("Failed to fetch transactions:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTransactions(1);
  }, [statusFilter, typeFilter]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    fetchTransactions(1);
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
      setUploadError(err.response?.data?.message || "CSV upload failed");
    } finally {
      setUploadLoading(false);
    }
  };

  const getRiskScoreBadge = (score) => {
    if (score === null || score === undefined) {
      return <span className="text-slate-500 text-xs">Unscored</span>;
    }
    if (score >= 71) {
      return (
        <span className="px-2 py-0.5 rounded text-xs font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">
          {score} • HIGH
        </span>
      );
    }
    if (score >= 31) {
      return (
        <span className="px-2 py-0.5 rounded text-xs font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
          {score} • MED
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
        {score} • LOW
      </span>
    );
  };

  const getStatusBadge = (status) => {
    const map = {
      COMPLETED: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
      PENDING: "bg-blue-500/10 text-blue-400 border-blue-500/30",
      OTP_REQUIRED: "bg-amber-500/10 text-amber-400 border-amber-500/30",
      UNDER_REVIEW: "bg-purple-500/10 text-purple-400 border-purple-500/30",
      REJECTED: "bg-rose-500/10 text-rose-400 border-rose-500/30",
    };
    return (
      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${map[status] || "text-slate-400 border-slate-700"}`}>
        {status}
      </span>
    );
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-6 lg:p-8 text-slate-100">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header & Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">
              Transaction Explorer
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Search, filter, and review monitored banking transactions and their risk assessments.
            </p>
          </div>

          <button
            onClick={() => {
              setUploadResult(null);
              setUploadError(null);
              setShowUploadModal(true);
            }}
            className="self-start sm:self-auto text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3.5 py-2 rounded-lg transition-colors flex items-center gap-1.5 shadow-sm"
          >
            <span>📁 Upload Bulk CSV</span>
          </button>
        </div>

        {/* Filters & Search Bar */}
        <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 flex flex-col md:flex-row items-center gap-3">
          <form onSubmit={handleSearchSubmit} className="flex-1 w-full flex gap-2">
            <input
              type="text"
              placeholder="Search by Transaction ID, Ref, or Account Number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white placeholder-slate-500 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-3 py-1.5 rounded-lg border border-slate-700 text-xs font-semibold"
            >
              Search
            </button>
          </form>

          <div className="flex w-full md:w-auto gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="PENDING">Pending</option>
              <option value="OTP_REQUIRED">OTP Required</option>
              <option value="UNDER_REVIEW">Under Review</option>
              <option value="REJECTED">Rejected</option>
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:outline-none"
            >
              <option value="">All Payment Types</option>
              <option value="UPI">UPI</option>
              <option value="IMPS">IMPS</option>
              <option value="NEFT">NEFT</option>
              <option value="RTGS">RTGS</option>
              <option value="CARD">Card</option>
            </select>
          </div>
        </div>

        {/* Transactions Table */}
        <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3">Transaction ID</th>
                  <th className="px-4 py-3">Sender &rarr; Receiver</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Risk Score</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-slate-500">
                      Loading transactions...
                    </td>
                  </tr>
                ) : transactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8 text-slate-500">
                      No transactions match the selected criteria.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-[11px] font-bold text-blue-400">
                        {tx.transactionId}
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-mono text-slate-200">{tx.senderAccountNumber}</span>
                        <span className="text-slate-500 mx-1">&rarr;</span>
                        <span className="font-mono text-slate-200">{tx.receiverAccountNumber}</span>
                      </td>
                      <td className="px-4 py-3 font-semibold text-white">
                        ₹{Number(tx.amount).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[10px]">
                          {tx.transactionType}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {getRiskScoreBadge(tx.riskAssessment?.riskScore)}
                      </td>
                      <td className="px-4 py-3">
                        {getStatusBadge(tx.status)}
                      </td>
                      <td className="px-4 py-3 text-slate-400 text-[11px]">
                        {new Date(tx.createdAt).toLocaleDateString()} {new Date(tx.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setSelectedTx(tx)}
                          className="text-xs bg-slate-800 hover:bg-slate-700 text-blue-400 hover:text-blue-300 px-2 py-1 rounded border border-slate-700 font-medium"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="bg-slate-800/40 px-4 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <span>
              Showing {transactions.length} of {pagination.total} records (Page {pagination.page} of {pagination.totalPages || 1})
            </span>
            <div className="flex gap-1.5">
              <button
                disabled={pagination.page <= 1}
                onClick={() => fetchTransactions(pagination.page - 1)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded disabled:opacity-40"
              >
                Previous
              </button>
              <button
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => fetchTransactions(pagination.page + 1)}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>

        {/* Transaction Detail Drawer / Modal */}
        {selectedTx && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-start border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-lg font-bold text-white flex items-center gap-2">
                    <span>Transaction Details</span>
                    <span className="font-mono text-xs bg-slate-800 text-blue-400 px-2 py-0.5 rounded">
                      {selectedTx.transactionId}
                    </span>
                  </h3>
                  <span className="text-xs text-slate-400">Reference: {selectedTx.referenceNumber}</span>
                </div>
                <button
                  onClick={() => setSelectedTx(null)}
                  className="text-slate-400 hover:text-white text-lg font-bold"
                >
                  &times;
                </button>
              </div>

              {/* Core Info Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-slate-800/40 p-3 rounded-lg border border-slate-800">
                <div>
                  <span className="text-slate-400 block">Amount</span>
                  <span className="text-base font-bold text-white">₹{Number(selectedTx.amount).toLocaleString("en-IN")}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Payment Type</span>
                  <span className="font-semibold text-slate-200">{selectedTx.transactionType}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Status</span>
                  {getStatusBadge(selectedTx.status)}
                </div>
                <div>
                  <span className="text-slate-400 block">Sender Account</span>
                  <span className="font-mono text-slate-200">{selectedTx.senderAccountNumber}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Receiver Account</span>
                  <span className="font-mono text-slate-200">{selectedTx.receiverAccountNumber}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Location</span>
                  <span className="text-slate-200">{selectedTx.city}, {selectedTx.country}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">IP Address</span>
                  <span className="font-mono text-slate-200">{selectedTx.ipAddress}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Device</span>
                  <span className="text-slate-200">{selectedTx.deviceType} ({selectedTx.deviceId})</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Recorded At</span>
                  <span className="text-slate-200">{new Date(selectedTx.createdAt).toLocaleString()}</span>
                </div>
              </div>

              {/* Risk Assessment Box */}
              <div className="border border-slate-800 rounded-lg p-4 bg-slate-950/60 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                  <span>FinGuard Fraud Intelligence Assessment</span>
                  {selectedTx.riskAssessment && getRiskScoreBadge(selectedTx.riskAssessment.riskScore)}
                </h4>

                {selectedTx.riskAssessment ? (
                  <div className="space-y-2 text-xs">
                    <div className="flex gap-4">
                      <div>
                        <span className="text-slate-500">Classification:</span>{" "}
                        <span className="font-bold text-slate-200">{selectedTx.riskAssessment.prediction}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Confidence:</span>{" "}
                        <span className="text-slate-200">{(selectedTx.riskAssessment.confidence * 100).toFixed(1)}%</span>
                      </div>
                      <div>
                        <span className="text-slate-500">Model:</span>{" "}
                        <span className="font-mono text-[11px] text-blue-400">{selectedTx.riskAssessment.modelVersion}</span>
                      </div>
                    </div>

                    <div className="bg-slate-900 p-3 rounded border border-slate-800 text-slate-300">
                      <span className="font-semibold text-slate-400 block mb-1">Reason / Indicators:</span>
                      <p className="leading-relaxed">
                        {(() => {
                          try {
                            const parsed = JSON.parse(selectedTx.riskAssessment.explanation);
                            return parsed.explanation || selectedTx.riskAssessment.explanation;
                          } catch {
                            return selectedTx.riskAssessment.explanation;
                          }
                        })()}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No Risk Assessment recorded for this legacy transaction.</p>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  onClick={() => setSelectedTx(null)}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg font-medium"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CSV Upload Modal */}
        {showUploadModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
              <div className="flex justify-between items-center border-b border-slate-800 pb-3">
                <h3 className="text-base font-bold text-white">Bulk Ingest Transactions (CSV)</h3>
                <button
                  onClick={() => setShowUploadModal(false)}
                  className="text-slate-400 hover:text-white text-lg font-bold"
                >
                  &times;
                </button>
              </div>

              {uploadError && (
                <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs p-3 rounded-md">
                  {uploadError}
                </div>
              )}

              {uploadResult ? (
                <div className="bg-emerald-500/10 border border-emerald-500/30 p-4 rounded-lg text-xs space-y-2">
                  <span className="font-bold text-emerald-400 block">Processing Complete!</span>
                  <div className="grid grid-cols-2 gap-2 text-slate-300">
                    <div>Total CSV Rows: <strong className="text-white">{uploadResult.totalRows}</strong></div>
                    <div>Valid Rows: <strong className="text-emerald-400">{uploadResult.validRows}</strong></div>
                    <div>Duplicate Skipped: <strong className="text-amber-400">{uploadResult.duplicateRows}</strong></div>
                    <div>Inserted: <strong className="text-white">{uploadResult.insertedRows}</strong></div>
                  </div>
                  <button
                    onClick={() => setShowUploadModal(false)}
                    className="w-full mt-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded font-semibold text-xs"
                  >
                    Done
                  </button>
                </div>
              ) : (
                <form onSubmit={handleFileUpload} className="space-y-4">
                  <div className="border-2 border-dashed border-slate-700 hover:border-blue-500/50 p-6 rounded-lg text-center bg-slate-950/40">
                    <input
                      type="file"
                      accept=".csv"
                      required
                      onChange={(e) => setUploadFile(e.target.files[0])}
                      className="block w-full text-xs text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-700"
                    />
                    <p className="text-[11px] text-slate-500 mt-2">
                      CSV must contain: transactionId, referenceNumber, senderAccountNumber, receiverAccountNumber, amount, currency, transactionType, deviceId, deviceType, ipAddress.
                    </p>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowUploadModal(false)}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-md"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={uploadLoading || !uploadFile}
                      className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-md disabled:opacity-50"
                    >
                      {uploadLoading ? "Uploading & Ingesting..." : "Upload & Ingest"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
