import React, { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";

export const Cases = () => {
  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [selectedCase, setSelectedCase] = useState(null);
  const [newNote, setNewNote] = useState("");
  const [submittingNote, setSubmittingNote] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [searchParams] = useSearchParams();
  const targetCaseNumber = searchParams.get("caseNumber");
  const { user } = useAuth();

  const fetchCases = async () => {
    setLoading(true);
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      if (priorityFilter) params.priority = priorityFilter;

      const res = await api.get("/cases", { params });
      if (res.data.success) {
        setCases(res.data.data);
        if (targetCaseNumber) {
          const match = res.data.data.find((c) => c.caseNumber === targetCaseNumber);
          if (match) fetchCaseDetails(match.id);
        }
      }
    } catch (err) {
      console.error("Failed to fetch cases:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCaseDetails = async (caseId) => {
    try {
      const res = await api.get(`/cases/${caseId}`);
      if (res.data.success) {
        setSelectedCase(res.data.data);
      }
    } catch (err) {
      alert("Failed to load case details: " + err.message);
    }
  };

  useEffect(() => {
    fetchCases();
  }, [statusFilter, priorityFilter]);

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim() || !selectedCase) return;

    setSubmittingNote(true);
    try {
      const res = await api.post(`/cases/${selectedCase.id}/notes`, {
        content: newNote.trim(),
      });
      if (res.data.success) {
        setNewNote("");
        // Reload details to show updated notes list
        fetchCaseDetails(selectedCase.id);
      }
    } catch (err) {
      alert("Failed to add note: " + (err.response?.data?.message || err.message));
    } finally {
      setSubmittingNote(false);
    }
  };

  const handleUpdateStatus = async (newStatus) => {
    if (!selectedCase) return;
    setUpdatingStatus(true);
    try {
      const res = await api.patch(`/cases/${selectedCase.id}`, { status: newStatus });
      if (res.data.success) {
        setSelectedCase(res.data.data);
        setCases((prev) =>
          prev.map((c) => (c.id === selectedCase.id ? { ...c, status: newStatus } : c))
        );
      }
    } catch (err) {
      alert("Failed to update status: " + (err.response?.data?.message || err.message));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const getPriorityBadge = (priority) => {
    const map = {
      URGENT: "bg-rose-500/20 text-rose-400 border-rose-500/30",
      HIGH: "bg-orange-500/20 text-orange-400 border-orange-500/30",
      MEDIUM: "bg-amber-500/20 text-amber-400 border-amber-500/30",
      LOW: "bg-blue-500/20 text-blue-400 border-blue-500/30",
    };
    return (
      <span className={`px-2 py-0.5 rounded text-[11px] font-bold border ${map[priority] || ""}`}>
        {priority}
      </span>
    );
  };

  const getStatusBadge = (status) => {
    const map = {
      OPEN: "bg-blue-500/10 text-blue-400 border-blue-500/30",
      UNDER_INVESTIGATION: "bg-amber-500/10 text-amber-400 border-amber-500/30",
      CONFIRMED_FRAUD: "bg-rose-500/10 text-rose-400 border-rose-500/30",
      CLOSED: "bg-emerald-500/10 text-emerald-400 border-emerald-500/30",
    };
    return (
      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${map[status] || ""}`}>
        {status?.replace("_", " ")}
      </span>
    );
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-6 lg:p-8 text-slate-100">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-black text-white tracking-tight">
              Fraud Investigation Cases
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Investigate suspicious transactions, record analyst findings, and resolve fraud dossiers.
            </p>
          </div>

          <div className="flex gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="OPEN">Open</option>
              <option value="UNDER_INVESTIGATION">Under Investigation</option>
              <option value="CONFIRMED_FRAUD">Confirmed Fraud</option>
              <option value="CLOSED">Closed / False Positive</option>
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-2.5 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-white text-xs focus:outline-none"
            >
              <option value="">All Priorities</option>
              <option value="URGENT">Urgent</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </div>
        </div>

        {/* Main Content Layout: List on Left, Detail Dossier on Right */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Case List Column */}
          <div className="lg:col-span-1 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Active Cases ({cases.length})
            </h3>

            {loading ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-center text-slate-500 text-xs">
                Loading cases...
              </div>
            ) : cases.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-center text-slate-500 text-xs">
                No investigation cases found.
              </div>
            ) : (
              cases.map((c) => (
                <div
                  key={c.id}
                  onClick={() => fetchCaseDetails(c.id)}
                  className={`bg-slate-900 border rounded-xl p-4 cursor-pointer transition-all ${
                    selectedCase?.id === c.id
                      ? "border-blue-500 shadow-md ring-1 ring-blue-500/50 bg-slate-850"
                      : "border-slate-800 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-xs font-bold text-white">
                      {c.caseNumber}
                    </span>
                    {getPriorityBadge(c.priority)}
                  </div>

                  <p className="text-xs text-slate-300 line-clamp-2 mb-3">
                    {c.description}
                  </p>

                  <div className="flex items-center justify-between text-[11px] pt-2 border-t border-slate-800 text-slate-400">
                    {getStatusBadge(c.status)}
                    <span>{c.assignedTo?.name || "Unassigned"}</span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Case Detail Dossier Column */}
          <div className="lg:col-span-2">
            {selectedCase ? (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-sm space-y-6">
                {/* Dossier Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
                  <div>
                    <div className="flex items-center space-x-2">
                      <h2 className="text-xl font-bold text-white font-mono">
                        {selectedCase.caseNumber}
                      </h2>
                      {getPriorityBadge(selectedCase.priority)}
                      {getStatusBadge(selectedCase.status)}
                    </div>
                    <span className="text-xs text-slate-400 block mt-1">
                      Investigator: <strong className="text-slate-200">{selectedCase.assignedTo?.name}</strong> ({selectedCase.assignedTo?.department})
                    </span>
                  </div>

                  {/* Status Transition Action Buttons */}
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button
                      disabled={updatingStatus}
                      onClick={() => handleUpdateStatus("UNDER_INVESTIGATION")}
                      className="px-2.5 py-1 bg-amber-600/20 text-amber-300 border border-amber-500/30 rounded font-semibold hover:bg-amber-600/30 disabled:opacity-50"
                    >
                      Investigating
                    </button>
                    <button
                      disabled={updatingStatus}
                      onClick={() => handleUpdateStatus("CONFIRMED_FRAUD")}
                      className="px-2.5 py-1 bg-rose-600/20 text-rose-300 border border-rose-500/30 rounded font-semibold hover:bg-rose-600/30 disabled:opacity-50"
                    >
                      Confirm Fraud
                    </button>
                    <button
                      disabled={updatingStatus}
                      onClick={() => handleUpdateStatus("CLOSED")}
                      className="px-2.5 py-1 bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 rounded font-semibold hover:bg-emerald-600/30 disabled:opacity-50"
                    >
                      Close (False Positive)
                    </button>
                  </div>
                </div>

                {/* Evidence & Transaction Summary */}
                <div className="bg-slate-950/60 p-4 rounded-lg border border-slate-800 space-y-3 text-xs">
                  <h4 className="font-bold text-slate-300 uppercase tracking-wider text-[11px]">
                    Flagged Transaction Evidence
                  </h4>
                  {selectedCase.alert?.transaction ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <span className="text-slate-500 block">Transaction ID</span>
                        <span className="font-mono text-blue-400">{selectedCase.alert.transaction.transactionId}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Amount</span>
                        <span className="font-bold text-white">₹{Number(selectedCase.alert.transaction.amount).toLocaleString("en-IN")}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Sender Account</span>
                        <span className="font-mono text-slate-300">{selectedCase.alert.transaction.senderAccountNumber}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Beneficiary</span>
                        <span className="font-mono text-slate-300">{selectedCase.alert.transaction.receiverAccountNumber}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-500">Transaction details unavailable.</p>
                  )}

                  <div className="pt-2 border-t border-slate-800/80">
                    <span className="text-slate-400 font-semibold block mb-1">Alert Detection Trigger:</span>
                    <p className="text-slate-300 bg-slate-900 p-2.5 rounded border border-slate-800">
                      {selectedCase.alert?.reason || selectedCase.description}
                    </p>
                  </div>
                </div>

                {/* Investigation Notes & Timeline */}
                <div className="space-y-4">
                  <h3 className="text-sm font-bold text-white flex items-center justify-between">
                    <span>Investigation Notes & Activity Audit</span>
                    <span className="text-xs text-slate-400 font-normal">
                      {selectedCase.investigationNotes?.length || 0} entries
                    </span>
                  </h3>

                  {/* Add Note Form */}
                  <form onSubmit={handleAddNote} className="space-y-2">
                    <textarea
                      rows={3}
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Add case observation, beneficiary verification notes, or customer contact log..."
                      className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={submittingNote || !newNote.trim()}
                        className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-semibold disabled:opacity-50 transition-colors"
                      >
                        {submittingNote ? "Saving Note..." : "Add Case Note"}
                      </button>
                    </div>
                  </form>

                  {/* Notes Timeline List */}
                  <div className="space-y-3 pt-2">
                    {selectedCase.investigationNotes && selectedCase.investigationNotes.length > 0 ? (
                      selectedCase.investigationNotes.map((note) => (
                        <div
                          key={note.id}
                          className="bg-slate-950/40 p-3 rounded-lg border border-slate-800/80 space-y-1 text-xs"
                        >
                          <div className="flex items-center justify-between text-[11px] text-slate-400">
                            <span className="font-semibold text-blue-400">
                              {note.user?.name} ({note.user?.role})
                            </span>
                            <span>{new Date(note.createdAt).toLocaleString()}</span>
                          </div>
                          <p className="text-slate-200 leading-relaxed whitespace-pre-wrap">
                            {note.content}
                          </p>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-slate-500 italic py-2">
                        No case notes recorded yet. Add the first note above.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center text-slate-500 text-xs">
                Select an investigation case on the left to inspect evidence, case timeline, and analyst notes.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
