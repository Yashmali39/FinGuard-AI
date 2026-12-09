import { Prisma } from "@prisma/client";
import { redactSensitiveString } from "../utils/sanitizer.js";

const PRISMA_UNAVAILABLE_CODES = new Set([
  "P1000",
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
]);

const PRISMA_SCHEMA_CODES = new Set(["P2021", "P2022"]);

const mapPrismaError = (err) => {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (PRISMA_SCHEMA_CODES.has(err.code)) {
      return {
        statusCode: 503,
        errorCode: "DATABASE_SCHEMA_INCOMPATIBLE",
        message:
          "Service database schema is not compatible or migrations are pending. Contact your system administrator.",
      };
    }
    if (PRISMA_UNAVAILABLE_CODES.has(err.code)) {
      return {
        statusCode: 503,
        errorCode: "DATABASE_UNAVAILABLE",
        message: "Database service is currently unavailable. Please retry shortly.",
      };
    }
    if (err.code === "P2002") {
      return {
        statusCode: 409,
        errorCode: "UNIQUE_CONSTRAINT_CONFLICT",
        message: "A record with this unique identifier already exists.",
      };
    }
    if (err.code === "P2003") {
      return {
        statusCode: 409,
        errorCode: "REFERENCE_CONFLICT",
        message: "Referenced record does not exist or cannot be modified.",
      };
    }
    if (err.code === "P2025") {
      return {
        statusCode: 404,
        errorCode: "RECORD_NOT_FOUND",
        message: "Requested record was not found.",
      };
    }
    return {
      statusCode: 500,
      errorCode: "DATABASE_OPERATION_FAILED",
      message: "A database operation could not be completed.",
    };
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    return {
      statusCode: 503,
      errorCode: "DATABASE_UNAVAILABLE",
      message: "Database service is currently unavailable. Please retry shortly.",
    };
  }

  if (
    err instanceof Prisma.PrismaClientValidationError ||
    err instanceof Prisma.PrismaClientUnknownRequestError ||
    err instanceof Prisma.PrismaClientRustPanicError
  ) {
    return {
      statusCode: 500,
      errorCode: "DATABASE_OPERATION_FAILED",
      message: "A database operation could not be completed.",
    };
  }

  return null;
};

const errorHandler = (err, req, res, next) => {
  const correlationId = req.requestId || null;

  const mappedPrisma = mapPrismaError(err);
  if (mappedPrisma) {
    console.error(
      `Database Error [${correlationId || "no-cid"}] (${err.code || err.name}):`,
      redactSensitiveString(err.message || "Prisma error")
    );

    return res.status(mappedPrisma.statusCode).json({
      success: false,
      message: mappedPrisma.message,
      errorCode: mappedPrisma.errorCode,
      ...(correlationId && { correlationId }),
    });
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
  if (statusCode >= 500) {
    console.error(
      `Internal Server Error [${correlationId || "no-cid"}]:`,
      redactSensitiveString(err.message || "Unknown error")
    );
  }

  // Never leak raw 5xx internal exception messages or stack traces to clients
  const clientMessage =
    statusCode >= 500
      ? "An unexpected service error occurred. Please reference the correlation ID if contacting support."
      : redactSensitiveString(err.message || "Request could not be processed.");

  if (err.retryAfterSeconds) {
    res.setHeader("Retry-After", String(err.retryAfterSeconds));
  }

  res.status(statusCode).json({
    success: false,
    message: clientMessage,
    ...(err.errorCode && { errorCode: err.errorCode }),
    ...(err.retryable !== undefined && { retryable: err.retryable }),
    ...(correlationId && { correlationId }),
    ...(err.errors && { errors: err.errors }),
  });
};

export default errorHandler;
