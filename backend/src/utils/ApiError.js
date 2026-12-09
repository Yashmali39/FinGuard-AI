class ApiError extends Error {
  constructor(statusCode, message, options = {}) {
    super(message);

    this.statusCode = statusCode;
    this.success = false;
    if (options.errorCode) this.errorCode = options.errorCode;
    if (options.errors) this.errors = options.errors;
    if (options.retryable !== undefined) this.retryable = options.retryable;
    if (options.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }

    Error.captureStackTrace(this, this.constructor);
  }
}

export default ApiError;
