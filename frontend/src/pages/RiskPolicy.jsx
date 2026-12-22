import { useCallback, useEffect, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { LoadingSkeleton } from "../components/ui/LoadingSkeleton";
import { ErrorState } from "../components/ui/ErrorState";
import { ConfirmationDialog } from "../components/ui/ConfirmationDialog";
import { PolicySlidersIcon, RefreshIcon } from "../components/ui/Icons";
import { formatDateTime } from "../utils/formatters";

export const RiskPolicy = () => {
  const [activePolicy, setActivePolicy] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Editable draft configuration
  const [policyName, setPolicyName] = useState("Custom Sandbox Risk Policy");
  const [suspicionThreshold, setSuspicionThreshold] = useState(31);
  const [scoreBasedDeclineEnabled, setScoreBasedDeclineEnabled] = useState(false);
  const [declineThreshold, setDeclineThreshold] = useState(71);
  const [changeReason, setChangeReason] = useState("");
  const [validationError, setValidationError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);

  // Local simulation only (no DB writes)
  const [sampleScore, setSampleScore] = useState(95);

  // Confirmation dialogs
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [restoreReason, setRestoreReason] = useState("");
  const [restoring, setRestoring] = useState(false);

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/policies");
      const data = res.data?.data;
      if (data?.activePolicy) {
        setActivePolicy(data.activePolicy);
        setPolicyName(data.activePolicy.name || "Default Sandbox Policy");
        setSuspicionThreshold(data.activePolicy.suspicionThreshold);
        setScoreBasedDeclineEnabled(Boolean(data.activePolicy.scoreBasedDeclineEnabled));
        setDeclineThreshold(
          data.activePolicy.declineThreshold === null ||
            data.activePolicy.declineThreshold === undefined
            ? ""
            : data.activePolicy.declineThreshold
        );
      }
      setHistory(data?.policies || []);
    } catch (err) {
      setActivePolicy(null);
      setHistory([]);
      setError(err.response?.data?.message || "Failed to load risk policy configuration.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadPolicies();
    });
    return () => {
      active = false;
    };
  }, [loadPolicies]);

  const validateDraft = () => {
    const s = Number(suspicionThreshold);

    if (!Number.isInteger(s) || s < 1 || s > 100) {
      return "Suspicion threshold must be an integer between 1 and 100.";
    }
    if (scoreBasedDeclineEnabled) {
      if (declineThreshold === "" || declineThreshold === null || declineThreshold === undefined) {
        return "Decline threshold is required when score-based decline is enabled.";
      }
      const d = Number(declineThreshold);
      if (!Number.isInteger(d) || d <= s || d > 100) {
        return "Decline threshold must be strictly greater than suspicion threshold and at most 100.";
      }
    }
    if (!changeReason || changeReason.trim().length < 3) {
      return "A change reason (minimum 3 characters) is required for audit compliance.";
    }
    return null;
  };

  const handleOpenSaveConfirm = (e) => {
    e.preventDefault();
    setActionSuccess(null);
    const err = validateDraft();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setConfirmSaveOpen(true);
  };

  const handleActivatePolicy = async () => {
    setSaving(true);
    setValidationError(null);
    try {
      const payload = {
        name: policyName.trim() || "Sandbox Risk Policy",
        suspicionThreshold: Number(suspicionThreshold),
        scoreBasedDeclineEnabled: Boolean(scoreBasedDeclineEnabled),
        declineThreshold: scoreBasedDeclineEnabled ? Number(declineThreshold) : null,
        changeReason: changeReason.trim(),
      };
      const res = await api.put("/policies/active", payload);
      setActionSuccess(
        res.data?.message || "New risk policy version activated and recorded in audit log."
      );
      setChangeReason("");
      setConfirmSaveOpen(false);
      await loadPolicies();
    } catch (err) {
      setValidationError(err.response?.data?.message || "Failed to activate risk policy.");
      setConfirmSaveOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreTarget) return;
    const reason =
      restoreReason.trim().length >= 3
        ? restoreReason.trim()
        : `Restore configuration from Policy v${restoreTarget.version}`;
    setRestoring(true);
    setValidationError(null);
    setActionSuccess(null);
    try {
      const res = await api.post(`/policies/${restoreTarget.id}/restore`, {
        changeReason: reason,
      });
      setActionSuccess(
        res.data?.message ||
          `Restored policy v${restoreTarget.version} as a new active audited version.`
      );
      setRestoreTarget(null);
      setRestoreReason("");
      await loadPolicies();
    } catch (err) {
      setValidationError(err.response?.data?.message || "Failed to restore risk policy.");
      setRestoreTarget(null);
    } finally {
      setRestoring(false);
    }
  };

  const draftSusp = Math.min(Math.max(Number(suspicionThreshold) || 31, 1), 100);
  const draftDec = Math.min(
    Math.max(Number(declineThreshold) || 71, draftSusp + 1),
    100
  );

  // Purely local simulation preview — creates zero records
  const simulatedOutcome = (() => {
    const sc = Number(sampleScore) || 0;
    if (sc < draftSusp) {
      return {
        classification: "LOW_RISK",
        recommendation: "APPROVE",
        confirmedFraud: "UNKNOWN",
        note: `Score ${sc} < suspicion threshold ${draftSusp}. Payment allowed subject to bank controls.`,
      };
    }
    if (scoreBasedDeclineEnabled && sc >= draftDec) {
      return {
        classification: "SUSPECTED",
        recommendation: "DECLINE",
        confirmedFraud: "UNKNOWN",
        note: `Score ${sc} >= enabled decline threshold ${draftDec}. Opens alert/case; does NOT confirm fraud.`,
      };
    }
    return {
      classification: "SUSPECTED",
      recommendation: "STEP_UP",
      confirmedFraud: "UNKNOWN",
      note: scoreBasedDeclineEnabled
        ? `Score ${sc} is in [${draftSusp}, ${draftDec}). Bank performs customer step-up authentication.`
        : `Verification-first policy active (score-based decline disabled). Even score ${sc}/100 routes to STEP_UP.`,
    };
  })();

  const approvePct = Math.max(0, Math.min(100, draftSusp));
  const stepUpPct = scoreBasedDeclineEnabled
    ? Math.max(0, draftDec - draftSusp)
    : Math.max(0, 100 - draftSusp);
  const declinePct = scoreBasedDeclineEnabled ? Math.max(0, 100 - draftDec) : 0;

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      <PageHeader
        title="Risk Policy Configuration"
        description="Versioned hybrid risk thresholds for single-bank transaction screening recommendations (SANDBOX only)."
        actions={
          <button
            type="button"
            onClick={loadPolicies}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E7E2DE] hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19] rounded-lg transition-colors disabled:opacity-50"
          >
            <RefreshIcon className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        }
      />

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState title="Risk policy unavailable" message={error} onRetry={loadPolicies} />
      ) : (
        <>
          {/* Separation Disclaimer */}
          <div className="bg-[#FEF3C7]/45 border border-[#FDE68A] rounded-xl p-4 text-xs text-[#78350F] space-y-1">
            <p className="font-semibold">
              Verification-First Hybrid Policy Boundary (SANDBOX)
            </p>
            <p>
              Model scores (<span className="font-mono">0–100</span>) indicate suspicion relative to synthetic training features—they are not calibrated probabilities and never independently confirm fraud. Confirmed fraud requires verified <span className="font-mono">FraudFeedback</span> or investigation evidence.
            </p>
          </div>

          {actionSuccess && (
            <div className="bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D] rounded-xl px-4 py-3 text-xs font-medium">
              {actionSuccess}
            </div>
          )}

          {validationError && (
            <div className="bg-[#FEE2E2] border border-[#FECACA] text-[#B91C1C] rounded-xl px-4 py-3 text-xs font-medium">
              {validationError}
            </div>
          )}

          {/* Active Policy & Visual Risk Band */}
          {activePolicy && (
            <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-[#620902]/10 text-[#620902] flex items-center justify-center">
                    <PolicySlidersIcon className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-[#1F1B19]">
                      Active Policy v{activePolicy.version} — {activePolicy.name}
                    </h2>
                    <p className="text-xs text-[#78716C]">
                      Activated {formatDateTime(activePolicy.activatedAt || activePolicy.createdAt)}{" "}
                      &middot;{" "}
                      {activePolicy.createdBy
                        ? `${activePolicy.createdBy.name} (${activePolicy.createdBy.userId})`
                        : "System Initialization"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge value="ACTIVE" label={`ACTIVE v${activePolicy.version}`} />
                  <StatusBadge
                    value={activePolicy.scoreBasedDeclineEnabled ? "DECLINE" : "STEP_UP"}
                    label={
                      activePolicy.scoreBasedDeclineEnabled
                        ? "Score Decline Enabled"
                        : "Verification-First Default"
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
                  <span className="block text-[#78716C]">Suspicion Threshold</span>
                  <span className="text-base font-bold text-[#1F1B19] tabular-nums">
                    &ge; {activePolicy.suspicionThreshold}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
                  <span className="block text-[#78716C]">Score-Based Decline</span>
                  <span className="text-base font-bold text-[#1F1B19]">
                    {activePolicy.scoreBasedDeclineEnabled ? "Enabled" : "Disabled"}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
                  <span className="block text-[#78716C]">Decline Threshold</span>
                  <span className="text-base font-bold text-[#1F1B19] tabular-nums">
                    {activePolicy.declineThreshold !== null
                      ? `≥ ${activePolicy.declineThreshold}${activePolicy.scoreBasedDeclineEnabled ? "" : " (Inactive)"}`
                      : "None"}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
                  <span className="block text-[#78716C]">Audit Reason</span>
                  <span className="text-[#1F1B19] line-clamp-2" title={activePolicy.changeReason}>
                    {activePolicy.changeReason}
                  </span>
                </div>
              </div>

              {/* Visual Risk Score Ranges (Reflects Draft Form Live) */}
              <div className="space-y-2 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium text-[#78716C]">
                  <span>Draft Score Range Mapping (0 – 100)</span>
                  <span className="tabular-nums">
                    APPROVE: 0–{draftSusp - 1} &middot; STEP_UP: {draftSusp}–
                    {scoreBasedDeclineEnabled ? draftDec - 1 : 100}
                    {scoreBasedDeclineEnabled ? ` · DECLINE: ${draftDec}–100` : ""}
                  </span>
                </div>
                <div className="h-4 w-full rounded-full overflow-hidden flex border border-[#E7E2DE]">
                  <div
                    style={{ width: `${approvePct}%` }}
                    className="bg-[#15803D] h-full transition-all"
                    title={`LOW_RISK -> APPROVE (0 to ${draftSusp - 1})`}
                  />
                  <div
                    style={{ width: `${stepUpPct}%` }}
                    className="bg-[#D97706] h-full transition-all"
                    title={`SUSPECTED -> STEP_UP`}
                  />
                  {scoreBasedDeclineEnabled && declinePct > 0 && (
                    <div
                      style={{ width: `${declinePct}%` }}
                      className="bg-[#B91C1C] h-full transition-all"
                      title={`SUSPECTED -> DECLINE (${draftDec} to 100)`}
                    />
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Editor + Local Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-w-0">
            <form
              onSubmit={handleOpenSaveConfirm}
              className="lg:col-span-7 min-w-0 bg-white border border-[#E7E2DE] rounded-xl p-6 space-y-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] text-xs"
            >
              <h2 className="text-sm font-semibold text-[#1F1B19] pb-2 border-b border-[#E7E2DE]">
                Create &amp; Activate New Policy Version
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="policy-name" className="block font-medium text-[#1F1B19] mb-1">
                    Policy Label
                  </label>
                  <input
                    id="policy-name"
                    type="text"
                    value={policyName}
                    onChange={(e) => setPolicyName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="suspicion-threshold"
                    className="block font-medium text-[#1F1B19] mb-1"
                  >
                    Suspicion Threshold (1–100)
                  </label>
                  <input
                    id="suspicion-threshold"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={suspicionThreshold}
                    onChange={(e) => setSuspicionThreshold(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
                  />
                  <span className="block text-[11px] text-[#78716C] mt-1">
                    Scores &ge; threshold classify as SUSPECTED and trigger at least STEP_UP.
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="decline-threshold"
                    className="block font-medium text-[#1F1B19] mb-1"
                  >
                    Score-Based Decline Threshold
                  </label>
                  <input
                    id="decline-threshold"
                    type="number"
                    min={2}
                    max={100}
                    disabled={!scoreBasedDeclineEnabled}
                    placeholder="Inactive (null)"
                    value={scoreBasedDeclineEnabled ? declineThreshold : ""}
                    onChange={(e) => setDeclineThreshold(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono disabled:opacity-50"
                  />
                  <span className="block text-[11px] text-[#78716C] mt-1">
                    Active only when score-based decline is explicitly enabled (submits null when disabled).
                  </span>
                </div>

                <div className="sm:col-span-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-[#1F1B19]">
                    <input
                      type="checkbox"
                      checked={scoreBasedDeclineEnabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setScoreBasedDeclineEnabled(checked);
                        setValidationError(null);
                        if (!checked) {
                          setDeclineThreshold("");
                        } else if (
                          declineThreshold === "" ||
                          declineThreshold === null ||
                          Number(declineThreshold) <= Number(suspicionThreshold || 31)
                        ) {
                          const sNum = Number(suspicionThreshold) || 31;
                          setDeclineThreshold(sNum < 100 ? Math.min(100, Math.max(71, sNum + 1)) : "");
                        }
                      }}
                      className="rounded border-[#E7E2DE] text-[#620902] focus:ring-[#620902]"
                    />
                    <span>
                      Enable automatic score-based DECLINE recommendations (off by default for verification-first)
                    </span>
                  </label>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="change-reason" className="block font-medium text-[#1F1B19] mb-1">
                    Audited Change Reason (Required)
                  </label>
                  <textarea
                    id="change-reason"
                    rows={2}
                    required
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                    placeholder="Document authorization and rationale for activating this policy version..."
                    className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2 border-t border-[#E7E2DE]">
                <button
                  type="submit"
                  className="px-4 py-2.5 bg-[#620902] hover:bg-[#4D0701] text-white font-semibold rounded-lg transition-colors"
                >
                  Review &amp; Activate Policy Version
                </button>
              </div>
            </form>

            {/* Local Policy Simulator */}
            <section className="lg:col-span-5 bg-white border border-[#E7E2DE] rounded-xl p-6 space-y-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] text-xs">
              <div>
                <h2 className="text-sm font-semibold text-[#1F1B19]">
                  Local Policy Preview (Client Simulation)
                </h2>
                <p className="text-[11px] text-[#78716C] mt-0.5">
                  Previews draft threshold decisions locally without creating transactions, alerts, or audit logs.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="sim-score" className="font-medium text-[#1F1B19]">
                    Sample ML Risk Score
                  </label>
                  <span className="font-mono font-bold text-[#620902] text-sm tabular-nums">
                    {sampleScore}/100
                  </span>
                </div>
                <input
                  id="sim-score"
                  type="range"
                  min={0}
                  max={100}
                  value={sampleScore}
                  onChange={(e) => setSampleScore(Number(e.target.value))}
                  className="w-full accent-[#620902]"
                />
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F6] border border-[#E7E2DE] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[#78716C]">Risk Classification</span>
                  <StatusBadge value={simulatedOutcome.classification} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#78716C]">Screening Recommendation</span>
                  <StatusBadge value={simulatedOutcome.recommendation} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#78716C]">Confirmed Fraud</span>
                  <StatusBadge value={simulatedOutcome.confirmedFraud} />
                </div>
                <p className="text-[11px] text-[#57534E] pt-2 border-t border-[#E7E2DE]">
                  {simulatedOutcome.note}
                </p>
              </div>
            </section>
          </div>

          {/* Policy Version History */}
          <section className="bg-white border border-[#E7E2DE] rounded-xl p-5 shadow-[0_1px_2px_rgba(31,27,25,0.04)] space-y-4 min-w-0 overflow-hidden">
            <h2 className="text-sm font-semibold text-[#1F1B19]">Policy Version History</h2>
            <div className="w-full overflow-x-auto">
              <table className="min-w-full divide-y divide-[#F0ECE8] text-left text-xs">
                <thead>
                  <tr className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                    <th className="py-2.5 pr-3">Version</th>
                    <th className="py-2.5 px-3">Thresholds</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Author &amp; Reason</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0ECE8]">
                  {history.map((pol) => (
                    <tr key={pol.id} className="hover:bg-[#FAF8F6]">
                      <td className="py-3 pr-3 font-mono font-semibold text-[#1F1B19]">
                        v{pol.version}
                        <span className="block font-sans font-normal text-[11px] text-[#78716C]">
                          {pol.name}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-[#57534E]">
                        Susp &ge; {pol.suspicionThreshold} &middot;{" "}
                        {pol.scoreBasedDeclineEnabled
                          ? `Decline ≥ ${pol.declineThreshold}`
                          : "Verification-first"}
                      </td>
                      <td className="py-3 px-3">
                        {pol.isActive ? (
                          <StatusBadge value="ACTIVE" label="ACTIVE" />
                        ) : (
                          <span className="text-[#78716C]">Historical</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[#57534E] max-w-xs">
                        <span className="block font-medium text-[#1F1B19]">
                          {pol.createdBy ? `${pol.createdBy.name} (${pol.createdBy.userId})` : "System Init"}
                        </span>
                        <span>{pol.changeReason}</span>
                      </td>
                      <td className="py-3 px-3 text-[#78716C] whitespace-nowrap">
                        {formatDateTime(pol.createdAt)}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        {!pol.isActive && (
                          <button
                            type="button"
                            onClick={() => {
                              setRestoreReason(`Restore configuration from Policy v${pol.version}`);
                              setRestoreTarget(pol);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-[#E7E2DE] bg-white hover:bg-[#FAF8F6] text-[#620902] font-medium"
                          >
                            Restore
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <ConfirmationDialog
        open={confirmSaveOpen}
        title="Activate New Risk Policy Version?"
        description={`This creates a new audited policy version (Suspicion ≥ ${draftSusp}, Score-Based Decline ${
          scoreBasedDeclineEnabled ? `Enabled at ≥ ${draftDec}` : "Disabled (STEP_UP only)"
        }). Historical assessments and completed idempotent replays remain untouched.`}
        confirmLabel="Activate Policy"
        loading={saving}
        onConfirm={handleActivatePolicy}
        onCancel={() => setConfirmSaveOpen(false)}
      />

      <ConfirmationDialog
        open={Boolean(restoreTarget)}
        title={restoreTarget ? `Restore Policy v${restoreTarget.version} as New Version?` : ""}
        description={
          restoreTarget
            ? `Creates a new active version copying thresholds from v${restoreTarget.version} (Suspicion ≥ ${restoreTarget.suspicionThreshold}, Decline ${
                restoreTarget.scoreBasedDeclineEnabled ? `Enabled ≥ ${restoreTarget.declineThreshold}` : "Disabled"
              }) while preserving immutable version history.`
            : ""
        }
        confirmLabel="Restore as New Version"
        loading={restoring}
        onConfirm={handleConfirmRestore}
        onCancel={() => setRestoreTarget(null)}
      />
    </div>
  );
};
