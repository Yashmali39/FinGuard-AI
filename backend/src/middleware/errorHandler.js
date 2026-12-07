const errorHandler = (err, req, res, next) => {
  // Log server errors for debugging
  if (!err.statusCode || err.statusCode >= 500) {
    console.error("Internal Server Error:", err);
  }

  // Handle Prisma unique constraint violation (P2002)
  if (err.code === "P2002") {
    const target = Array.isArray(err.meta?.target)
      ? err.meta.target.join(", ")
      : err.meta?.target || "Field";
    return res.status(409).json({
      success: false,
      message: `A record with this ${target} already exists.`,
    });
  }

  // Handle Prisma record not found (P2025)
  if (err.code === "P2025") {
    return res.status(404).json({
      success: false,
      message: err.meta?.cause || "Record not found.",
    });
  }

  // Handle Multer upload errors
  if (err.name === "MulterError") {
    return res.status(400).json({
      success: false,
      message: err.message,
    });
  }

  // Handle JWT errors
  if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
    return res.status(401).json({
      success: false,
      message: err.message || "Invalid or expired authentication token.",
    });
  }

  const statusCode = err.statusCode || 500;
  const message = err.message || "Internal Server Error";

  res.status(statusCode).json({
    success: false,
    message,
    ...(err.errors && { errors: err.errors }),
  });
};

export default errorHandler;