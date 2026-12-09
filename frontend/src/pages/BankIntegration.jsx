import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { LoadingSkeleton } from "../components/ui/LoadingSkeleton";
import { ErrorState } from "../components/ui/ErrorState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import { BuildingBankIcon, CopyIcon, CheckCircleIcon } from "../components/ui/Icons";
import { formatDateTime } from "../utils/formatters";

export const BankIntegration = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [saveMessage, setSaveMessage] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [confirmToggle, setConfirmToggle] = useState(false);

  const [form, setForm] = useState({
    bankName: "",
    bankCode: "",
    technicalContactName: "",
    technicalContactEmail: "",
    officialWebsite: "",
    notificationEndpoint: "",
  });

  const fetchConfig = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/integration/config");
      if (res.data.success) {
        const payload = res.data.data;
        setData(payload);
        if (payload.config) {
          setForm({
            bankName: payload.config.bankName || "",
            bankCode: payload.config.bankCode || "",
            technicalContactName: payload.config.technicalContactName || "",
            technicalContactEmail: payload.config.technicalContactEmail || "",
            officialWebsite: payload.config.officialWebsite || "",
            notificationEndpoint: payload.config.notificationEndpoint || "",
          });
        }
      }
    } catch (err) {
      setData(null);
      setError(err.response?.data?.message || "Failed to load bank configuration.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchConfig();
    });
    return () => {
      active = false;
    };
  }, [fetchConfig]);

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const res = await api.put("/integration/config", {
        bankName: form.bankName,
        bankCode: form.bankCode,
        technicalContactName: form.technicalContactName,
        technicalContactEmail: form.technicalContactEmail,
        officialWebsite: form.officialWebsite || null,
        notificationEndpoint: form.notificationEndpoint || null,
      });
      if (res.data.success) {
        setData(res.data.data);
        setSaveMessage("Single-bank integration configuration saved and audited.");
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save configuration.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!data?.config) return;
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const nextStatus = !data.config.isEnabled;
      const res = await api.patch("/integration/config/status", {
        isEnabled: nextStatus,
      });
      if (res.data.success) {
        setData(res.data.data);
        setSaveMessage(
          `External screening integration ${nextStatus ? "activated" : "deactivated"}.`
        );
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update integration status.");
    } finally {
      setSaving(false);
      setConfirmToggle(false);
    }
  };

  const config = data?.config;
  const deployment = data?.deployment;
  const endpoints = deployment?.endpoints || {};

  const sampleScreeningCurl = `curl -X POST "${endpoints.screening || "http://localhost:3000/api/v1/screening/evaluate"}" \\
  -H "Authorization: Bearer <SERVICE_API_KEY>" \\
  -H "Idempotency-Key: req-10001" \\
  -H "Content-Type: application/json" \\
  -d '{"externalTransactionId":"BANK-TXN-10001","amount":"25000.00","currency":"INR","transactionType":"UPI","senderToken":"CUST-101","receiverToken":"BENEF-202","occurredAt":"2026-12-09T10:00:00Z","deviceType":"Mobile"}'`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bank Integration Configuration"
        description="Single-tenant deployment configuration for this bank instance. Manage bank identity, trusted API endpoints, and integration activation."
        actions={
          config && (
            <button
              type="button"
              onClick={() => setConfirmToggle(true)}
              disabled={saving}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                config.isEnabled
                  ? "bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FECACA]"
                  : "bg-[#15803D] text-white hover:bg-[#166534]"
              }`}
            >
              {config.isEnabled ? "Deactivate Integration" : "Activate Integration"}
            </button>
          )
        }
      />

      {error && (
        <ErrorState
          title="Configuration Error"
          message={error}
          onRetry={fetchConfig}
        />
      )}

      {saveMessage && (
        <div className="bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D] rounded-xl px-4 py-3 text-xs font-medium flex items-center gap-2">
          <CheckCircleIcon className="w-4 h-4 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {loading && !data ? (
        <LoadingSkeleton rows={3} />
      ) : !data ? (
        <ErrorState
          title="Bank configuration unavailable"
          message={error || "Unable to load integration settings."}
          onRetry={fetchConfig}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Bank Identity & Configuration Form */}
          <form
            onSubmit={handleSave}
            className="lg:col-span-7 bg-white border border-[#E7E2DE] rounded-xl p-6 space-y-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)]"
          >
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#E7E2DE]">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-lg bg-[#620902]/[0.08] text-[#620902] flex items-center justify-center">
                  <BuildingBankIcon className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-[#1F1B19]">
                    Bank Identity &amp; Technical Contact
                  </h2>
                  <p className="text-xs text-[#78716C]">
                    Enforced database singleton — one FinGuard deployment per bank.
                  </p>
                </div>
              </div>
              <StatusBadge
                value={config ? (config.isEnabled ? "ACTIVE" : "DEACTIVATED") : "UNKNOWN"}
                label={config ? (config.isEnabled ? "Active" : "Paused") : "Not Configured"}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Bank Name <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  placeholder="e.g. Horizon National Bank"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none text-[#1F1B19]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Bank Code <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.bankCode}
                  onChange={(e) =>
                    setForm({ ...form, bankCode: e.target.value.toUpperCase() })
                  }
                  placeholder="e.g. HNB_IN"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none font-mono text-[#1F1B19]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Technical Contact Name <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.technicalContactName}
                  onChange={(e) =>
                    setForm({ ...form, technicalContactName: e.target.value })
                  }
                  placeholder="e.g. Priya Nair"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none text-[#1F1B19]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Technical Contact Email <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={form.technicalContactEmail}
                  onChange={(e) =>
                    setForm({ ...form, technicalContactEmail: e.target.value })
                  }
                  placeholder="risk-eng@bank.example"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none text-[#1F1B19]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Official Website (Optional)
                </label>
                <input
                  type="url"
                  value={form.officialWebsite}
                  onChange={(e) =>
                    setForm({ ...form, officialWebsite: e.target.value })
                  }
                  placeholder="https://bank.example"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none text-[#1F1B19]"
                />
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-medium text-[#1F1B19]">
                    Optional Notification Endpoint (Webhook URL)
                  </label>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]">
                    Deferred &amp; Inactive in Phase 2
                  </span>
                </div>
                <input
                  type="url"
                  value={form.notificationEndpoint}
                  onChange={(e) =>
                    setForm({ ...form, notificationEndpoint: e.target.value })
                  }
                  placeholder="https://internal-gateway.bank.local/finguard-events"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-white focus:border-[#620902] focus:outline-none font-mono text-[#1F1B19]"
                />
                <p className="text-[11px] text-[#78716C] leading-relaxed">
                  Stored for Phase 5 asynchronous delivery planning. No outbound HTTP
                  requests or connectivity probes are executed from this field in
                  Phase 2. Embedded credentials are rejected.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#E7E2DE]">
              <span className="text-[11px] text-[#78716C]">
                {config?.updatedAt
                  ? `Last updated ${formatDateTime(config.updatedAt)}${
                      config.updatedBy ? ` by ${config.updatedBy.name}` : ""
                    }`
                  : "Not yet saved to PostgreSQL"}
              </span>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Configuration"}
              </button>
            </div>
          </form>

          {/* Right: Deployment Info & Endpoints */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-[#E7E2DE] rounded-xl p-5 space-y-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)]">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#1F1B19]">
                  Deployment Environment
                </h2>
                <StatusBadge value="SANDBOX" />
              </div>

              <p className="text-xs text-[#57534E] leading-relaxed">
                This deployment is locked to <strong>SANDBOX</strong> mode. Production
                switching remains disabled until ML model validation and FastAPI
                migration are completed in Phase 3.
              </p>

              <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE] text-xs space-y-1.5">
                <div className="text-[11px] font-medium text-[#78716C]">
                  Trusted API Base URL (from deployment config)
                </div>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-[#1F1B19] break-all">
                    {deployment?.publicApiBaseUrl || "Not configured (PUBLIC_API_BASE_URL)"}
                  </code>
                  {deployment?.publicApiBaseUrl && (
                    <button
                      type="button"
                      onClick={() => handleCopy("baseUrl", deployment.publicApiBaseUrl)}
                      className="p-1.5 rounded-md border border-[#E7E2DE] bg-white hover:bg-[#FAF8F6] text-[#57534E] shrink-0"
                      title="Copy API Base URL"
                    >
                      <CopyIcon className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {config && !config.isEnabled && (
                <div className="p-3 rounded-lg bg-[#FEF3C7]/70 border border-[#FDE68A] text-[11px] text-[#B45309] leading-relaxed">
                  <strong>Screening Paused:</strong> New external screening requests
                  are rejected while paused. Payment outcome reconciliation and fraud
                  feedback remain available for previously screened transactions.
                </div>
              )}
            </div>

            <div className="bg-white border border-[#E7E2DE] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(31,27,25,0.04)]">
              <h2 className="text-sm font-semibold text-[#1F1B19]">
                Service Integration Endpoints
              </h2>

              {[
                {
                  id: "screening",
                  label: "Real-Time Screening",
                  scope: "SCREENING_WRITE",
                  url: endpoints.screening,
                },
                {
                  id: "outcome",
                  label: "Payment Outcome",
                  scope: "OUTCOME_WRITE",
                  url: endpoints.paymentOutcome,
                },
                {
                  id: "feedback",
                  label: "Fraud Feedback",
                  scope: "FEEDBACK_WRITE",
                  url: endpoints.fraudFeedback,
                },
              ].map((ep) => (
                <div
                  key={ep.id}
                  className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE] space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#1F1B19]">
                      {ep.label}
                    </span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white border border-[#E7E2DE] text-[#620902]">
                      {ep.scope}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono text-[11px] text-[#57534E] break-all">
                      POST {ep.url}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(ep.id, ep.url || "")}
                      className="text-[11px] text-[#620902] font-medium hover:underline shrink-0"
                    >
                      {copiedKey === ep.id ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>
              ))}

              <div className="pt-2">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-[#1F1B19]">
                    Sample cURL Request
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy("curl", sampleScreeningCurl)}
                    className="text-[11px] font-medium text-[#620902] hover:underline"
                  >
                    {copiedKey === "curl" ? "Copied" : "Copy cURL"}
                  </button>
                </div>
                <pre className="p-3 rounded-lg bg-[#1F1B19] text-[#F7F5F3] font-mono text-[11px] overflow-x-auto leading-relaxed">
                  {sampleScreeningCurl}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={confirmToggle}
        title={
          config?.isEnabled
            ? "Deactivate External Screening Integration?"
            : "Activate External Screening Integration?"
        }
        description={
          config?.isEnabled
            ? "External banking services will immediately receive 403 Forbidden on new screening requests. Historical records are preserved, and payment outcome / fraud feedback reconciliation remains enabled."
            : "External services with valid ACTIVE credentials and SCREENING_WRITE scope will be permitted to submit SANDBOX screening requests."
        }
        confirmLabel={config?.isEnabled ? "Deactivate" : "Activate"}
        tone={config?.isEnabled ? "danger" : "primary"}
        loading={saving}
        onConfirm={handleToggleStatus}
        onCancel={() => setConfirmToggle(false)}
      />
    </div>
  );
};
