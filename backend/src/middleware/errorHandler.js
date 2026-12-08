import { redactSensitiveString } from "../utils/sanitizer.js";

const errorHandler = (err, req, res, next) => {
  const correlationId = req.requestId || null;

  // Log server errors without leaking raw API keys or secrets
  if (!err.statusCode || err.statusCode >= 500) {
    console.error(
      `Internal Server Error [${correlationId || "no-cid"}]:`,
      redactSensitiveString(err.message || "Unknown error")
    );
  }

  // Handle CORS rejection cleanly
  if (err.message && err.message.startsWith("CORS policy violation")) {
    return res.status(403).json({
      success: false,
      message: "Origin is not permitted by FinGuard AI CORS policy.",
      errorCode: "CORS_ORIGIN_DENIED",
      ...(correlationId && { correlationId }),
    });
  }

  // Handle Prisma unique constraint violation (P2002)
  if (err.code === "P2002") {
    const target = Array.isArray(err.meta?.target)
      ? err.meta.target.join(", ")
      : err.meta?.target || "Field";
    return res.status(409).json({
      success: false,
      message: `A record with this ${target} already exists.`,
      errorCode: "UNIQUE_CONSTRAINT_CONFLICT",
      ...(correlationId && { correlationId }),
    });
  }

  // Handle Prisma record not found (P2025)
  if (err.code === "P2025") {
    return res.status(404).json({
      success: false,
      message: err.meta?.cause || "Record not found.",
      errorCode: "RECORD_NOT_FOUND",
      ...(correlationId && { correlationId }),
    });
  }

  // Handle Multer upload errors
  if (err.name === "MulterError") {
    return res.status(400).json({
      success: false,
      message: err.message,
      errorCode: "FILE_UPLOAD_ERROR",
      ...(correlationId && { correlationId }),
    });
  }

  // Handle JWT errors
  if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
    return res.status(401).json({
      success: false,
      message: err.message || "Invalid or expired authentication token.",
      errorCode: "INVALID_JWT",
      ...(correlationId && { correlationId }),
    });
  }

  const statusCode = err.statusCode || 500;
  const message =
    statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "Internal Server Error"
      : redactSensitiveString(err.message || "Internal Server Error");

  if (err.retryAfterSeconds) {
    res.setHeader("Retry-After", String(err.retryAfterSeconds));
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(err.errorCode && { errorCode: err.errorCode }),
    ...(err.retryable !== undefined && { retryable: err.retryable }),
    ...(correlationId && { correlationId }),
    ...(err.errors && { errors: err.errors }),
  });
};

export default errorHandler;
