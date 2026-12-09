import crypto from "node:crypto";

const CORRELATION_ID_REGEX = /^[A-Za-z0-9._-]{8,64}$/;

export const requestContext = (req, res, next) => {
  const incomingId = req.headers["x-correlation-id"];
  const requestId =
    typeof incomingId === "string" && CORRELATION_ID_REGEX.test(incomingId.trim())
      ? incomingId.trim()
      : `REQ-${crypto.randomUUID()}`;

  req.requestId = requestId;
  req.startTimeMs = Date.now();
  req.integrationMeta = {};

  res.setHeader("X-Correlation-Id", requestId);
  next();
};
