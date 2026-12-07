import React, { useEffect, useState } from "react";
import api from "../../services/api";

export const BankDashboard = () => {
  const [accounts, setAccounts] = useState([]);
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [recipientAccount, setRecipientAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [txType, setTxType] = useState("UPI");
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferResult, setTransferResult] = useState(null);
  const [transferError, setTransferError] = useState(null);

  // Step-Up OTP state
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otpInput, setOtpInput] = useState("123456");
  const [pendingTxId, setPendingTxId] = useState(null);
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState(null);

  // Fetch accounts on load
  const fetchAccounts = async () => {
    try {
      const res = await api.get("/bank/accounts");
      if (res.data.success && res.data.data.length > 0) {
        setAccounts(res.data.data);
        if (!selectedAccount) {
          setSelectedAccount(res.data.data[0]);
        } else {
          const updated = res.data.data.find(
            (a) => a.accountNumber === selectedAccount.accountNumber
          );
          if (updated) setSelectedAccount(updated);
        }
      }
    } catch (err) {
      console.error("Failed to load bank accounts:", err);
    } finally {
      setLoading(false);
    }
  };

  const fetchTransactions = async (accountNumber) => {
    if (!accountNumber) return;
    try {
      const res = await api.get(`/bank/transactions/${accountNumber}`);
      if (res.data.success) {
        setTransactions(res.data.data);
      }
    } catch (err) {
      console.error("Failed to load transactions:", err);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  useEffect(() => {
    if (selectedAccount) {
      fetchTransactions(selectedAccount.accountNumber);
      // Auto select a different recipient if available
      const other = accounts.find((a) => a.accountNumber !== selectedAccount.accountNumber);
      if (other && !recipientAccount) {
        setRecipientAccount(other.accountNumber);
      }
    }
  }, [selectedAccount]);

  const handleAccountChange = (e) => {
    const acc = accounts.find((a) => a.accountNumber === e.target.value);
    if (acc) {
      setSelectedAccount(acc);
      setTransferResult(null);
      setTransferError(null);
      setShowOtpModal(false);
    }
  };

  const handleTransferSubmit = async (e) => {
    e.preventDefault();
    if (!selectedAccount || !recipientAccount || !amount) return;

    setTransferLoading(true);
    setTransferError(null);
    setTransferResult(null);
    setShowOtpModal(false);

    try {
      const res = await api.post("/bank/transfer", {
        senderAccountNumber: selectedAccount.accountNumber,
        receiverAccountNumber: recipientAccount,
        amount: Number(amount),
        transactionType: txType,
      });

      const data = res.data.data;
      setTransferResult(data);

      if (data.decision === "STEP_UP") {
        setPendingTxId(data.transactionId);
        setShowOtpModal(true);
      } else if (data.decision === "APPROVE") {
        // Refresh balance & statement
        fetchAccounts();
        fetchTransactions(selectedAccount.accountNumber);
      }
    } catch (err) {
      if (err.response?.data?.data) {
        // Declined response from FinGuard
        setTransferResult(err.response.data.data);
      } else {
        setTransferError(err.response?.data?.message || "Transfer initiation failed.");
      }
    } finally {
      setTransferLoading(false);
    }
  };

  const handleConfirmOtp = async (e) => {
    e.preventDefault();
    if (!pendingTxId || !otpInput) return;

    setOtpLoading(true);
    setOtpError(null);

    try {
      const res = await api.post("/bank/transfer/confirm-otp", {
        transactionId: pendingTxId,
        otp: otpInput,
      });

      if (res.data.success) {
        setShowOtpModal(false);
        setTransferResult({
          decision: "APPROVE",
          status: "COMPLETED",
          transactionId: pendingTxId,
          message: "Step-up OTP verified! Funds debited and transferred successfully.",
          screening: {
            riskScore: 45,
            decision: "APPROVE_AFTER_AUTH",
            decisionReason: "Step-up authentication successfully satisfied by customer.",
          },
        });
        fetchAccounts();
        fetchTransactions(selectedAccount.accountNumber);
      }
    } catch (err) {
      setOtpError(err.response?.data?.message || "Invalid OTP. Verification failed.");
    } finally {
      setOtpLoading(false);
    }
  };

  // Quick Preset Scenarios
  const applyPreset = (presetType) => {
    const regularRecipient = accounts.find(
      (a) => a.accountNumber !== selectedAccount.accountNumber && a.accountNumber !== "ACC999999"
    );
    const muleRecipient = accounts.find((a) => a.accountNumber === "ACC999999");

    setTransferResult(null);
    setTransferError(null);

    if (presetType === "legit") {
      setRecipientAccount(regularRecipient?.accountNumber || "ACC100102");
      setAmount("2500");
      setTxType("UPI");
    } else if (presetType === "suspicious") {
      setRecipientAccount(regularRecipient?.accountNumber || "ACC100102");
      setAmount("85000");
      setTxType("IMPS");
    } else if (presetType === "fraud") {
      setRecipientAccount(muleRecipient?.accountNumber || "ACC999999");
      setAmount("600000");
      setTxType("RTGS");
    }
  };

  if (loading) {
    return (
      <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-8 flex items-center justify-center text-slate-400">
        <p className="text-sm font-medium">Connecting to Dummy Banking Simulator Core...</p>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-950 p-6 lg:p-8 text-slate-100">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Simulator Banner */}
        <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <span className="text-3xl">🏦</span>
            <div>
              <h2 className="text-base font-bold text-emerald-300">
                Dummy Banking System & Payment Simulator
              </h2>
              <p className="text-xs text-emerald-400/80">
                Simulates customer accounts, balances, payment initiation, and real-time screening through the FinGuard AI fraud engine.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-400">Active Customer:</span>
            <select
              value={selectedAccount?.accountNumber || ""}
              onChange={handleAccountChange}
              className="px-3 py-1.5 bg-slate-900 border border-emerald-500/40 rounded-lg text-xs font-bold text-white focus:outline-none"
            >
              {accounts.map((a) => (
                <option key={a.accountNumber} value={a.accountNumber}>
                  {a.accountHolder} ({a.accountNumber})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Account Balance & Fund Transfer Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Account Card Column */}
          <div className="lg:col-span-1 space-y-4">
            <div className="bg-gradient-to-br from-slate-900 to-slate-850 border border-slate-800 rounded-xl p-6 shadow-md space-y-4">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                    Available Account Balance
                  </span>
                  <div className="mt-1 text-3xl font-black text-white">
                    ₹{Number(selectedAccount?.balance || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <span className="text-xs font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded font-bold">
                  ACTIVE
                </span>
              </div>

              <div className="pt-3 border-t border-slate-800 text-xs space-y-2 text-slate-300">
                <div className="flex justify-between">
                  <span className="text-slate-500">Account Holder:</span>
                  <span className="font-semibold text-white">{selectedAccount?.accountHolder}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Account Number:</span>
                  <span className="font-mono text-slate-200">{selectedAccount?.accountNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Currency:</span>
                  <span className="font-semibold text-slate-200">{selectedAccount?.currency}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Linked Phone:</span>
                  <span className="text-slate-300">{selectedAccount?.phone}</span>
                </div>
              </div>
            </div>

            {/* Quick Demo Scenarios Card */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
                Quick Demonstration Scenarios
              </span>
              <div className="space-y-2 text-xs">
                <button
                  type="button"
                  onClick={() => applyPreset("legit")}
                  className="w-full text-left p-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 font-medium transition-colors"
                >
                  🟢 <strong>Scenario A: Legitimate Payment</strong>
                  <span className="block text-[11px] text-emerald-400/80 mt-0.5">
                    ₹2,500 UPI &rarr; FinGuard returns <strong>APPROVE</strong> & completes transfer.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => applyPreset("suspicious")}
                  className="w-full text-left p-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 font-medium transition-colors"
                >
                  🟡 <strong>Scenario B: Suspicious Step-Up</strong>
                  <span className="block text-[11px] text-amber-400/80 mt-0.5">
                    ₹85,000 to new contact &rarr; FinGuard requires <strong>OTP (123456)</strong>.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => applyPreset("fraud")}
                  className="w-full text-left p-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 font-medium transition-colors"
                >
                  🔴 <strong>Scenario C: Critical Fraud Block</strong>
                  <span className="block text-[11px] text-rose-400/80 mt-0.5">
                    ₹600,000 to Mule Account &rarr; FinGuard returns <strong>DECLINE</strong> & opens Case.
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Transfer Form Column */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 shadow-md space-y-5">
              <div>
                <h3 className="text-lg font-bold text-white tracking-tight">
                  Initiate Funds Transfer
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Payments are transparently intercepted and screened by FinGuard AI before any debit occurs.
                </p>
              </div>

              {transferError && (
                <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs p-3.5 rounded-lg">
                  {transferError}
                </div>
              )}

              {/* Transfer Result Banner */}
              {transferResult && (
                <div
                  className={`p-4 rounded-xl border space-y-2 text-xs ${
                    transferResult.decision === "APPROVE"
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                      : transferResult.decision === "STEP_UP"
                      ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                      : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-sm">
                    <span className="flex items-center gap-1.5">
                      <span>{transferResult.decision === "APPROVE" ? "✅" : transferResult.decision === "STEP_UP" ? "⚠️" : "🛑"}</span>
                      <span>FinGuard Decision: {transferResult.decision}</span>
                    </span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-black/30 border border-white/10">
                      Risk Score: {transferResult.screening?.riskScore ?? "N/A"}/100
                    </span>
                  </div>

                  <p className="leading-relaxed font-medium">
                    {transferResult.message}
                  </p>

                  <div className="text-[11px] opacity-80 pt-1 border-t border-current/20 flex flex-wrap gap-4">
                    <span>TXN ID: <strong>{transferResult.transactionId}</strong></span>
                    <span>Status: <strong>{transferResult.status}</strong></span>
                    {transferResult.screening?.caseNumber && (
                      <span>Fraud Case Opened: <strong>{transferResult.screening.caseNumber}</strong></span>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleTransferSubmit} className="space-y-4 text-xs">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">
                    Beneficiary / Recipient Account
                  </label>
                  <select
                    value={recipientAccount}
                    onChange={(e) => setRecipientAccount(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select Recipient Account</option>
                    {accounts
                      .filter((a) => a.accountNumber !== selectedAccount?.accountNumber)
                      .map((a) => (
                        <option key={a.accountNumber} value={a.accountNumber}>
                          {a.accountHolder} — {a.accountNumber}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">
                      Transfer Amount (INR)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2 text-slate-400 font-bold">₹</span>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="e.g. 5000"
                        className="w-full pl-7 pr-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white font-bold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">
                      Payment Channel / Type
                    </label>
                    <select
                      value={txType}
                      onChange={(e) => setTxType(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white focus:outline-none"
                    >
                      <option value="UPI">UPI (Unified Payments Interface)</option>
                      <option value="IMPS">IMPS (Immediate Payment Service)</option>
                      <option value="NEFT">NEFT (National Electronic Funds Transfer)</option>
                      <option value="RTGS">RTGS (Real Time Gross Settlement)</option>
                      <option value="CARD">Card Payment</option>
                    </select>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={transferLoading || !recipientAccount || !amount}
                    className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-sm shadow-md disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
                  >
                    {transferLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                        <span>Screening with FinGuard AI & Processing...</span>
                      </>
                    ) : (
                      <span>Execute Secure Transfer &rarr;</span>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        {/* Step-Up OTP Verification Modal */}
        {showOtpModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
            <div className="bg-slate-900 border border-amber-500/40 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <div className="flex justify-between items-start border-b border-slate-800 pb-3">
                <div className="flex items-center space-x-2">
                  <span className="text-xl">🛡️</span>
                  <div>
                    <h3 className="text-base font-bold text-white">FinGuard Step-Up Challenge</h3>
                    <span className="text-xs text-amber-400">Intermediate Risk Detected (Simulated OTP: 123456)</span>
                  </div>
                </div>
                <button
                  onClick={() => setShowOtpModal(false)}
                  className="text-slate-400 hover:text-white text-lg font-bold"
                >
                  &times;
                </button>
              </div>

              {otpError && (
                <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs p-3 rounded-md">
                  {otpError}
                </div>
              )}

              <p className="text-xs text-slate-300 leading-relaxed">
                FinGuard AI has flagged this transaction for step-up verification. For testing purposes, enter the standard simulated OTP <strong>123456</strong> below to authorize funds transfer.
              </p>

              <form onSubmit={handleConfirmOtp} className="space-y-4 text-xs">
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Enter 6-Digit OTP</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otpInput}
                    onChange={(e) => setOtpInput(e.target.value)}
                    placeholder="123456"
                    className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white font-mono text-center tracking-widest text-lg font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowOtpModal(false)}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={otpLoading || !otpInput}
                    className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded disabled:opacity-50"
                  >
                    {otpLoading ? "Verifying..." : "Verify & Authorize Payment"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Account Transaction History */}
        <div className="bg-slate-900 rounded-xl border border-slate-800 p-5 space-y-4 shadow-sm">
          <h3 className="text-sm font-bold text-white flex items-center justify-between">
            <span>Account Activity & Transfer History</span>
            <span className="text-xs text-slate-400 font-normal">
              Showing recent activity for {selectedAccount?.accountHolder}
            </span>
          </h3>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
              <thead className="bg-slate-800/60 text-slate-400 uppercase font-semibold text-[11px]">
                <tr>
                  <th className="px-4 py-2.5">TXN ID</th>
                  <th className="px-4 py-2.5">Flow</th>
                  <th className="px-4 py-2.5">Counterparty</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">FinGuard Risk Score</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-slate-300">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-6 text-slate-500">
                      No transfer activity recorded for this account.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => {
                    const isDebit = tx.senderAccountNumber === selectedAccount?.accountNumber;
                    return (
                      <tr key={tx.id} className="hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono text-[11px] font-bold text-blue-400">
                          {tx.transactionId}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isDebit ? "bg-rose-500/10 text-rose-400" : "bg-emerald-500/10 text-emerald-400"
                            }`}
                          >
                            {isDebit ? "SENT" : "RECEIVED"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-300">
                          {isDebit ? tx.receiverAccountNumber : tx.senderAccountNumber}
                        </td>
                        <td className={`px-4 py-2.5 font-bold ${isDebit ? "text-rose-400" : "text-emerald-400"}`}>
                          {isDebit ? "-" : "+"}₹{Number(tx.amount).toLocaleString("en-IN")}
                        </td>
                        <td className="px-4 py-2.5 text-slate-400">{tx.transactionType}</td>
                        <td className="px-4 py-2.5">
                          {tx.riskAssessment ? (
                            <span
                              className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                                tx.riskAssessment.riskScore >= 71
                                  ? "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                                  : tx.riskAssessment.riskScore >= 31
                                  ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                                  : "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                              }`}
                            >
                              {tx.riskAssessment.riskScore} • {tx.riskAssessment.prediction}
                            </span>
                          ) : (
                            <span className="text-slate-500 text-[10px]">Unscored</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                              tx.status === "COMPLETED"
                                ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                                : tx.status === "REJECTED"
                                ? "bg-rose-500/10 text-rose-400 border-rose-500/30"
                                : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                            }`}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right text-slate-400 text-[11px]">
                          {new Date(tx.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
