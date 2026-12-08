import { scheduleIntegrationRequestLog } from "../modules/audit/audit.service.js";

const mapStatusToCategory = (statusCode, meta = {}) => {
  if (meta.resultCategory) return meta.resultCategory;
  if (meta.isReplay && statusCode >= 200 && statusCode < 300) return "REPLAY";
  if (statusCode === 401) return "AUTH_FAILURE";
  if (statusCode === 403) return "FORBIDDEN";
  if (statusCode === 429) return "RATE_LIMITED";
  if (statusCode === 400 || statusCode === 422) return "VALIDATION_ERROR";
  if (statusCode === 409) return "CONFLICT";
  if (statusCode === 503) return "SERVICE_UNAVAILABLE";
  if (statusCode >= 500) return "ERROR";
  return "SUCCESS";
};

export const trackIntegrationRequest = (operation) => {
  return (req, res, next) => {
    res.on("finish", () => {
      const durationMs = req.startTimeMs ? Date.now() - req.startTimeMs : 0;
      const meta = req.integrationMeta || {};
      scheduleIntegrationRequestLog({
        requestId: req.requestId,
        credentialId: req.serviceCredential?.id || null,
        serviceName: req.serviceCredential?.name || null,
        operation,
        method: req.method,
        path: (req.originalUrl || req.path || "").split("?")[0],
        httpStatus: res.statusCode,
        durationMs,
        transactionRef: meta.transactionRef || null,
        assessmentRef: meta.assessmentRef || null,
        resultCategory: mapStatusToCategory(res.statusCode, meta),
        errorCode: meta.errorCode || null,
        isReplay: Boolean(meta.isReplay),
      });
    });

    next();
  };
};
