import { useMemo, useState } from "react";
import api from "../services/api";
import { PageHeader } from "../components/layout/PageHeader";
import { StatusBadge } from "../components/ui/StatusBadge";
import { RiskBadge } from "../components/ui/RiskBadge";
import { TerminalIcon, RefreshIcon, CopyIcon } from "../components/ui/Icons";

const randomSuffix = () => Math.random().toString(36).slice(2, 8).toUpperCase();

export const ApiPlayground = () => {
  const [externalTransactionId, setExternalTransactionId] = useState(
    () => `SBX-TXN-${randomSuffix()}`
  );
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `idem-sbx-${randomSuffix().toLowerCase()}`
  );
  const [amount, setAmount] = useState("24500.00");
  const [transactionType, setTransactionType] = useState("UPI");
  const [senderToken, setSenderToken] = useState("SBX-CUST-101");
  const [receiverToken, setReceiverToken] = useState("SBX-BENEF-202");
  const [occurredAt, setOccurredAt] = useState(() => new Date().toISOString());
  const [deviceType, setDeviceType] = useState("Mobile");
  const [deviceId, setDeviceId] = useState("");
  const [ipAddress, setIpAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [country, setCountry] = useState("");
  const [isForeignIp, setIsForeignIp] = useState("false");
  const [locationMismatch, setLocationMismatch] = useState("false");

  const [submitting, setSubmitting] = useState(false);
  const [httpStatus, setHttpStatus] = useState(null);
  const [responseBody, setResponseBody] = useState(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  const requestPayload = useMemo(() => {
    const payload = {
      amount: amount.trim(),
      currency: "INR",
      transactionType,
      senderToken: senderToken.trim(),
      receiverToken: receiverToken.trim(),
      deviceType,
    };
    if (externalTransactionId.trim()) {
      payload.externalTransactionId = externalTransactionId.trim();
    }
    if (occurredAt.trim()) {
      payload.occurredAt = occurredAt.trim();
    }
    if (deviceId.trim()) payload.deviceId = deviceId.trim();
    if (ipAddress.trim()) payload.ipAddress = ipAddress.trim();
    if (city.trim() || stateName.trim() || country.trim()) {
      payload.location = {};
      if (city.trim()) payload.location.city = city.trim();
      if (stateName.trim()) payload.location.state = stateName.trim();
      if (country.trim()) payload.location.country = country.trim();
    }
    if (isForeignIp !== "unknown" || locationMismatch !== "unknown") {
      payload.context = {};
      if (isForeignIp !== "unknown") {
        payload.context.isForeignIp = isForeignIp === "true";
      }
      if (locationMismatch !== "unknown") {
        payload.context.locationMismatch = locationMismatch === "true";
      }
    }
    return payload;
  }, [
    externalTransactionId,
    amount,
    transactionType,
    senderToken,
    receiverToken,
    occurredAt,
    deviceType,
    deviceId,
    ipAddress,
    city,
    stateName,
    country,
    isForeignIp,
    locationMismatch,
  ]);

  const externalCurlSnippet = useMemo(() => {
    const externalSample = {
      ...requestPayload,
      externalTransactionId: (externalTransactionId || "BANK-TXN-10001").replace(
        /^SBX-/i,
        "BANK-"
      ),
    };
    return `curl -X POST "<PUBLIC_API_BASE_URL>/screening/evaluate" \\
  -H "Authorization: Bearer <SERVICE_API_KEY>" \\
  -H "Idempotency-Key: ${idempotencyKey || "req-10001"}" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(externalSample)}'`;
  }, [requestPayload, externalTransactionId, idempotencyKey]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setHttpStatus(null);
    setResponseBody(null);
    try {
      const headers = {};
      if (idempotencyKey.trim()) {
        headers["Idempotency-Key"] = idempotencyKey.trim();
      }
      const res = await api.post("/screening/sandbox/evaluate", requestPayload, {
        headers,
      });
      setHttpStatus(res.status);
      setResponseBody(res.data);
    } catch (err) {
      setHttpStatus(err.response?.status || 500);
      setResponseBody(
        err.response?.data || {
          success: false,
          message: "Failed to reach FinGuard screening service.",
        }
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleNewIdentifiers = () => {
    setExternalTransactionId(`SBX-TXN-${randomSuffix()}`);
    setIdempotencyKey(`idem-sbx-${randomSuffix().toLowerCase()}`);
    setOccurredAt(new Date().toISOString());
  };

  const handleCopyCurl = async () => {
    try {
      await navigator.clipboard.writeText(externalCurlSnippet);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const result = responseBody?.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sandbox Screening Playground"
        description="Test FinGuard's Zod validation, ML/fallback fraud scoring, and PostgreSQL idempotency without exposing service API keys to the browser."
        actions={
          <button
            type="button"
            onClick={handleNewIdentifiers}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E7E2DE] hover:bg-[#FAF8F6] text-xs font-medium text-[#1F1B19] rounded-lg"
          >
            <RefreshIcon className="w-3.5 h-3.5" />
            <span>New Transaction &amp; Key</span>
          </button>
        }
      />

      {/* Explicit Boundary & Isolation Notice */}
      <div className="bg-[#FEF3C7]/60 border border-[#FDE68A] rounded-xl p-4 text-xs text-[#78350F] space-y-1">
        <p className="font-semibold text-[#1F1B19]">
          Sandbox Execution Boundary (Isolated from Operational Data)
        </p>
        <p className="leading-relaxed">
          Requests submitted here execute <code className="font-mono">POST /api/v1/screening/sandbox/evaluate</code>{" "}
          using your ADMIN session and store records under{" "}
          <code className="font-mono">isSandbox = true</code> (prefixed{" "}
          <code className="font-mono">SBX-</code>) so they never contaminate external velocity
          features or dashboard totals. Service-key authentication, scopes, and rate limits
          require testing <code className="font-mono">POST /api/v1/screening/evaluate</code> via
          the cURL example below.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-[#E7E2DE] rounded-xl p-6 space-y-4 shadow-[0_1px_2px_rgba(31,27,25,0.04)] text-xs"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-[#E7E2DE]">
            <TerminalIcon className="w-4 h-4 text-[#620902]" />
            <h2 className="text-sm font-semibold text-[#1F1B19]">
              Screening Request Parameters
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                External Transaction ID (SBX- reserved)
              </label>
              <input
                type="text"
                value={externalTransactionId}
                onChange={(e) => setExternalTransactionId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Idempotency-Key (re-submit same key to test replay)
              </label>
              <input
                type="text"
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Amount (INR only in Phase 2)
              </label>
              <input
                type="text"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Transaction Channel
              </label>
              <select
                value={transactionType}
                onChange={(e) => setTransactionType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
              >
                <option value="UPI">UPI</option>
                <option value="IMPS">IMPS</option>
                <option value="NEFT">NEFT</option>
                <option value="RTGS">RTGS</option>
                <option value="CARD">CARD</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Sender Token
              </label>
              <input
                type="text"
                required
                value={senderToken}
                onChange={(e) => setSenderToken(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Receiver Token
              </label>
              <input
                type="text"
                required
                value={receiverToken}
                onChange={(e) => setReceiverToken(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Device Type (API Contract; Desktop/Tablet Degrade Conservatively)
              </label>
              <select
                value={deviceType}
                onChange={(e) => setDeviceType(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
              >
                <option value="Mobile">Mobile</option>
                <option value="Desktop">Desktop</option>
                <option value="Tablet">Tablet</option>
              </select>
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Occurred At (Optional ISO-8601 UTC / Offset)
              </label>
              <input
                type="text"
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                placeholder="Leave blank to use server time"
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Device ID (Optional)
              </label>
              <input
                type="text"
                value={deviceId}
                onChange={(e) => setDeviceId(e.target.value)}
                placeholder="Leave blank to store null"
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>

            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                IP Address (Optional)
              </label>
              <input
                type="text"
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                placeholder="Leave blank to store null"
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="City (optional)"
              className="px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
            />
            <input
              type="text"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="State (optional)"
              className="px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
            />
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Country (optional)"
              className="px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Context: Foreign IP / Proxy
              </label>
              <select
                value={isForeignIp}
                onChange={(e) => setIsForeignIp(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
              >
                <option value="false">False (Explicitly Domestic / Normal)</option>
                <option value="true">True (Foreign / Proxy Detected)</option>
                <option value="unknown">Unknown / Omitted (Conservative Degraded)</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-[#1F1B19] mb-1">
                Context: Location Mismatch
              </label>
              <select
                value={locationMismatch}
                onChange={(e) => setLocationMismatch(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6]"
              >
                <option value="false">False (Explicitly Consistent)</option>
                <option value="true">True (Mismatch Detected)</option>
                <option value="unknown">Unknown / Omitted (Conservative Degraded)</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-3 border-t border-[#E7E2DE]">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 bg-[#620902] hover:bg-[#4D0701] text-white font-semibold rounded-lg transition-colors disabled:opacity-50"
            >
              {submitting ? "Evaluating..." : "Submit Sandbox Screening"}
            </button>
          </div>
        </form>

        {/* Preview & Live Result */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white border border-[#E7E2DE] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(31,27,25,0.04)]">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1F1B19]">
                Screening Result
              </h2>
              {httpStatus !== null && (
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-[#FAF8F6] border border-[#E7E2DE] text-[#1F1B19]">
                  HTTP {httpStatus}
                </span>
              )}
            </div>

            {result ? (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
                  <RiskBadge
                    score={result.riskScore}
                    category={result.riskClassification || result.riskCategory}
                  />
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <StatusBadge value={result.riskClassification || "SUSPECTED"} />
                    <StatusBadge value={result.decision} />
                    {result.isReplay && <StatusBadge value="REPLAY" />}
                  </div>
                </div>

                {result.isFallback && (
                  <div className="p-2.5 rounded-lg bg-[#FEF3C7]/60 border border-[#FDE68A] text-[#92400E] text-[11px]">
                    <strong>Degraded Evaluation Active ({result.evaluationSource}):</strong>{" "}
                    ML inference bypassed or unavailable; conservative deterministic rules applied.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE]">
                  <div>
                    <span className="text-[#78716C] block">Assessment ID</span>
                    <span className="font-mono text-[#1F1B19] break-all">
                      {result.assessmentId}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#78716C] block">Evaluation Source</span>
                    <span className="font-mono text-[#1F1B19]">
                      {result.evaluationSource} ({result.modelVersion})
                    </span>
                  </div>
                  <div>
                    <span className="text-[#78716C] block">Policy &amp; Schema</span>
                    <span className="font-mono text-[#1F1B19]">
                      Policy v{result.policyVersion ?? "—"} &middot;{" "}
                      {result.featureSchemaVersion || "v1"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#78716C] block">Processing Time</span>
                    <span className="font-mono text-[#1F1B19]">
                      {result.processingTimeMs} ms
                    </span>
                  </div>
                  <div>
                    <span className="text-[#78716C] block">Payment Outcome</span>
                    <StatusBadge value={result.paymentOutcome} />
                  </div>
                  <div>
                    <span className="text-[#78716C] block">Confirmed Fraud</span>
                    <StatusBadge value={result.verifiedFraudLabel || "UNKNOWN"} />
                  </div>
                  <div className="col-span-2">
                    <span className="text-[#78716C] block">Explanation Status &amp; Confidence</span>
                    <span className="font-mono text-[#1F1B19]">
                      {result.explanationStatus || "UNAVAILABLE"} &middot;{" "}
                      {result.confidenceAvailable && typeof result.confidence === "number"
                        ? `${(result.confidence * 100).toFixed(1)}%`
                        : "Confidence unavailable (Uncalibrated/Rules)"}
                    </span>
                  </div>
                </div>

                {result.mlExplanations?.topContributors?.length > 0 && (
                  <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE] space-y-1.5">
                    <span className="font-semibold text-[#1F1B19] block">
                      SHAP Feature Contributions ({result.mlExplanations.method})
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {result.mlExplanations.topContributors.slice(0, 6).map((c) => (
                        <div
                          key={c.feature}
                          className="flex items-center justify-between px-2 py-1 rounded bg-white border border-[#E7E2DE] text-[11px]"
                        >
                          <span className="font-mono text-[#1F1B19] truncate">
                            {c.feature}
                          </span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              c.direction === "INCREASES_RISK"
                                ? "text-[#B91C1C]"
                                : c.direction === "DECREASES_RISK"
                                  ? "text-[#15803D]"
                                  : "text-[#78716C]"
                            }`}
                          >
                            {c.scorePointsContribution > 0 ? "+" : ""}
                            {c.scorePointsContribution}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-lg bg-[#FAF8F6] border border-[#E7E2DE] space-y-1">
                  <span className="font-semibold text-[#1F1B19] block">
                    Explanation &amp; Reason Codes
                  </span>
                  <p className="text-[#57534E]">{result.explanation}</p>
                  {result.reasonCodes?.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {result.reasonCodes.map((code) => (
                        <span
                          key={code}
                          className="px-1.5 py-0.5 rounded bg-white border border-[#E7E2DE] font-mono text-[10px] text-[#620902]"
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : responseBody && !responseBody.success ? (
              <div className="p-3 rounded-lg bg-[#FEE2E2]/60 border border-[#FECACA] text-xs text-[#B91C1C]">
                {responseBody.message || "Screening request failed."}
              </div>
            ) : (
              <p className="text-xs text-[#78716C]">
                Submit a screening request to inspect the live ML/fallback decision,
                reason codes, and idempotent replay behavior.
              </p>
            )}
          </div>

          <div className="bg-white border border-[#E7E2DE] rounded-xl p-5 space-y-3 shadow-[0_1px_2px_rgba(31,27,25,0.04)]">
            <h3 className="text-xs font-semibold text-[#1F1B19]">
              Request Payload Preview
            </h3>
            <pre className="p-3 rounded-lg bg-[#1F1B19] text-[#F7F5F3] font-mono text-[11px] overflow-x-auto max-h-48">
              {JSON.stringify(requestPayload, null, 2)}
            </pre>

            <div className="flex items-center justify-between pt-1">
              <h3 className="text-xs font-semibold text-[#1F1B19]">
                External Service cURL Example
              </h3>
              <button
                type="button"
                onClick={handleCopyCurl}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#620902] hover:underline"
              >
                <CopyIcon className="w-3 h-3" />
                <span>{copiedCurl ? "Copied" : "Copy cURL"}</span>
              </button>
            </div>
            <pre className="p-3 rounded-lg bg-[#1F1B19] text-[#F7F5F3] font-mono text-[11px] overflow-x-auto">
              {externalCurlSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
