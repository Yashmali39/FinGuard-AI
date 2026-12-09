import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { DataTable } from "../components/ui/DataTable";
import { StatusBadge } from "../components/ui/StatusBadge";
import { EmptyState } from "../components/ui/EmptyState";
import { ErrorState } from "../components/ui/ErrorState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import { KeyIcon, PlusIcon, CloseIcon, CopyIcon } from "../components/ui/Icons";
import { formatDateTime } from "../utils/formatters";

const AVAILABLE_SCOPES = [
  {
    id: "SCREENING_WRITE",
    label: "SCREENING_WRITE",
    desc: "Submit real-time transaction screening requests",
  },
  {
    id: "OUTCOME_WRITE",
    label: "OUTCOME_WRITE",
    desc: "Report payment settlement, cancellation, or decline outcomes",
  },
  {
    id: "FEEDBACK_WRITE",
    label: "FEEDBACK_WRITE",
    desc: "Submit verified fraud or legitimate labels for historical evaluation",
  },
];

export const ApiCredentials = () => {
  const [credentials, setCredentials] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: "",
    serviceIdentity: "",
    description: "",
    scopes: ["SCREENING_WRITE"],
    expiresInDays: "90",
  });

  // One-time secret kept exclusively in ephemeral component state (never localStorage)
  const [revealedSecret, setRevealedSecret] = useState(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [actionTarget, setActionTarget] = useState(null); // { type: 'rotate'|'revoke', credential }
  const [actionLoading, setActionLoading] = useState(false);

  const fetchCredentials = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = statusFilter ? { status: statusFilter } : {};
      const res = await api.get("/integration/credentials", { params });
      if (res.data.success) {
        setCredentials(res.data.data || []);
      }
    } catch (err) {
      setCredentials([]);
      setError(err.response?.data?.message || "Failed to load API credentials.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) fetchCredentials();
    });
    return () => {
      active = false;
    };
  }, [fetchCredentials]);

  const toggleScope = (scopeId) => {
    setForm((prev) => {
      const exists = prev.scopes.includes(scopeId);
      if (exists && prev.scopes.length === 1) return prev;
      return {
        ...prev,
        scopes: exists
          ? prev.scopes.filter((s) => s !== scopeId)
          : [...prev.scopes, scopeId],
      };
    });
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const payload = {
        name: form.name,
        description: form.description || null,
        scopes: form.scopes,
      };
      if (form.serviceIdentity.trim()) {
        payload.serviceIdentity = form.serviceIdentity.trim().toLowerCase();
      }
      if (form.expiresInDays) {
        payload.expiresInDays = Number(form.expiresInDays);
      }

      const res = await api.post("/integration/credentials", payload);
      if (res.data.success) {
        setRevealedSecret({
          rawKey: res.data.data.rawKey,
          name: res.data.data.credential.name,
          keyPrefix: res.data.data.credential.keyPrefix,
          action: "created",
        });
        setCopiedSecret(false);
        setShowCreateModal(false);
        setForm({
          name: "",
          serviceIdentity: "",
          description: "",
          scopes: ["SCREENING_WRITE"],
          expiresInDays: "90",
        });
        fetchCredentials();
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to generate API credential.");
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!actionTarget) return;
    setActionLoading(true);
    setError(null);
    try {
      const { type, credential } = actionTarget;
      if (type === "rotate") {
        const res = await api.post(`/integration/credentials/${credential.id}/rotate`, {});
        if (res.data.success) {
          setRevealedSecret({
            rawKey: res.data.data.rawKey,
            name: res.data.data.credential.name,
            keyPrefix: res.data.data.credential.keyPrefix,
            action: "rotated",
          });
          setCopiedSecret(false);
        }
      } else if (type === "revoke") {
        await api.post(`/integration/credentials/${credential.id}/revoke`);
      }
      setActionTarget(null);
      fetchCredentials();
    } catch (err) {
      setError(err.response?.data?.message || "Credential operation failed.");
      setActionTarget(null);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCopySecret = async () => {
    if (!revealedSecret?.rawKey) return;
    try {
      await navigator.clipboard.writeText(revealedSecret.rawKey);
      setCopiedSecret(true);
    } catch {
      // Clipboard unavailable
    }
  };

  const columns = [
    {
      key: "service",
      header: "Service",
      render: (cred) => (
        <div>
          <span className="font-semibold text-xs text-[#1F1B19] block">
            {cred.name}
          </span>
          <span className="font-mono text-[11px] text-[#78716C]">
            {cred.serviceIdentity}
          </span>
        </div>
      ),
    },
    {
      key: "prefix",
      header: "Masked Key",
      render: (cred) => (
        <code className="font-mono text-xs px-2 py-0.5 rounded bg-[#FAF8F6] border border-[#E7E2DE] text-[#1F1B19]">
          {cred.keyPrefix}_••••
        </code>
      ),
    },
    {
      key: "scopes",
      header: "Scopes",
      render: (cred) => (
        <div className="flex flex-wrap gap-1">
          {(cred.scopes || []).map((scope) => (
            <span
              key={scope}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-[#FAF8F6] border border-[#E7E2DE] text-[#57534E]"
            >
              {scope}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (cred) => <StatusBadge value={cred.status} />,
    },
    {
      key: "dates",
      header: "Lifecycle",
      render: (cred) => (
        <div className="text-[11px] text-[#57534E] leading-tight space-y-0.5">
          <div>Created: {formatDateTime(cred.createdAt)}</div>
          <div>Expires: {cred.expiresAt ? formatDateTime(cred.expiresAt) : "Never"}</div>
          <div>Last used: {cred.lastUsedAt ? formatDateTime(cred.lastUsedAt) : "Unused"}</div>
        </div>
      ),
    },
    {
      key: "actions",
      header: "Actions",
      align: "right",
      render: (cred) =>
        cred.status === "ACTIVE" ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setActionTarget({ type: "rotate", credential: cred })}
              className="px-2.5 py-1.5 rounded-lg border border-[#E7E2DE] bg-white hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19]"
            >
              Rotate
            </button>
            <button
              type="button"
              onClick={() => setActionTarget({ type: "revoke", credential: cred })}
              className="px-2.5 py-1.5 rounded-lg border border-[#FECACA] bg-[#FEE2E2]/60 hover:bg-[#FEE2E2] text-xs font-medium text-[#B91C1C]"
            >
              Revoke
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-[#78716C]">Inactive</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="API Credentials"
        description="Issue, rotate, and revoke scoped machine-to-machine credentials for internal banking services within this deployment."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter credentials by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 bg-white border border-[#E7E2DE] rounded-lg text-xs text-[#1F1B19] focus:border-[#620902] focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="ROTATED">Rotated</option>
              <option value="REVOKED">Revoked</option>
            </select>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold rounded-lg transition-colors"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              <span>Generate Credential</span>
            </button>
          </div>
        }
      />

      {error && (
        <ErrorState
          title="Credential Management Error"
          message={error}
          onRetry={fetchCredentials}
        />
      )}

      {/* One-time secret banner */}
      {revealedSecret && (
        <div
          role="region"
          aria-label="Generated API Secret"
          className="bg-[#FEF3C7]/70 border border-[#F59E0B] rounded-xl p-5 space-y-3 shadow-xs"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#1F1B19]">
                One-Time API Secret ({revealedSecret.name})
              </h2>
              <p className="text-xs text-[#78716C] mt-0.5">
                This credential was just {revealedSecret.action}. Copy and store it
                in your banking service&apos;s secret manager now. FinGuard stores
                only an HMAC-SHA256 digest and cannot retrieve this secret again.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="px-2.5 py-1 rounded-lg bg-white border border-[#E7E2DE] text-xs font-medium text-[#1F1B19] hover:bg-[#FAF8F6]"
            >
              Dismiss &amp; Clear
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-white border border-[#E7E2DE]">
            <code className="font-mono text-xs text-[#620902] break-all select-all">
              {revealedSecret.rawKey}
            </code>
            <button
              type="button"
              onClick={handleCopySecret}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#620902] text-white text-xs font-semibold shrink-0"
            >
              <CopyIcon className="w-3.5 h-3.5" />
              <span>{copiedSecret ? "Copied" : "Copy Secret"}</span>
            </button>
          </div>
        </div>
      )}

      {error ? (
        <ErrorState
          title="Credential Management Error"
          message={error}
          onRetry={fetchCredentials}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={credentials}
          loading={loading}
          emptyState={
            <EmptyState
              icon={KeyIcon}
              title="No API credentials provisioned"
              description="Generate scoped credentials for internal payment services such as UPI, Card Processing, or Internet Banking."
            />
          }
        />
      )}

      {/* Create Credential Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F1B19]/45 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-cred-title"
        >
          <div className="bg-white border border-[#E7E2DE] rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-xl">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7E2DE]">
              <h2 id="create-cred-title" className="text-base font-semibold text-[#1F1B19]">
                Generate Service API Credential
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
                aria-label="Close modal"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Service Name <span className="text-[#B91C1C]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. UPI Payment Service"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#1F1B19] mb-1">
                    Service Identity Slug (Optional)
                  </label>
                  <input
                    type="text"
                    value={form.serviceIdentity}
                    onChange={(e) =>
                      setForm({ ...form, serviceIdentity: e.target.value })
                    }
                    placeholder="upi-payment-service"
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#1F1B19] mb-1">
                    Expiration (Days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={form.expiresInDays}
                    onChange={(e) =>
                      setForm({ ...form, expiresInDays: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#1F1B19] mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Used by core UPI switch for pre-authorization risk screening"
                  className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] focus:bg-white focus:border-[#620902] focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <span className="block font-medium text-[#1F1B19]">
                  Permission Scopes <span className="text-[#B91C1C]">*</span>
                </span>
                {AVAILABLE_SCOPES.map((scope) => (
                  <label
                    key={scope.id}
                    className="flex items-start gap-2.5 p-2.5 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.scopes.includes(scope.id)}
                      onChange={() => toggleScope(scope.id)}
                      className="mt-0.5 accent-[#620902]"
                    />
                    <div>
                      <span className="font-mono font-semibold text-[#1F1B19] block">
                        {scope.label}
                      </span>
                      <span className="text-[11px] text-[#78716C]">{scope.desc}</span>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E7E2DE]">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-[#E7E2DE] bg-white hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-[#620902] hover:bg-[#4D0701] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {creating ? "Generating..." : "Generate Key"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(actionTarget)}
        title={
          actionTarget?.type === "rotate"
            ? "Rotate API Credential?"
            : "Revoke API Credential?"
        }
        description={
          actionTarget?.type === "rotate"
            ? `Rotating "${actionTarget?.credential?.name}" immediately invalidates key prefix ${actionTarget?.credential?.keyPrefix} and generates a replacement key with identical scopes and service identity.`
            : `Revoking "${actionTarget?.credential?.name}" (${actionTarget?.credential?.keyPrefix}) will immediately reject all future requests using this credential.`
        }
        confirmLabel={actionTarget?.type === "rotate" ? "Rotate Key" : "Revoke Key"}
        tone="danger"
        loading={actionLoading}
        onConfirm={handleConfirmAction}
        onCancel={() => setActionTarget(null)}
      />
    </div>
  );
};
