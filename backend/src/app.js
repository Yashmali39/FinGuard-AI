import express from "express";
import env from "./config/env.js";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import errorHandler from "./middleware/errorHandler.js";
import { requestContext } from "./middleware/requestContext.js";
import { checkDatabaseReadiness } from "./config/schemaReadiness.js";

import authRouter from "./modules/auth/auth.routes.js";
import userRouter from "./modules/users/user.routes.js";
import transactionRouter from "./modules/transaction/transaction.route.js";
import dashboardRouter from "./modules/dashboard/dashboard.routes.js";
import screeningRouter from "./modules/screening/screening.routes.js";
import alertRouter from "./modules/alerts/alert.routes.js";
import investigationRouter from "./modules/investigation/investigation.routes.js";
import reportRouter from "./modules/reports/report.routes.js";
import integrationRouter from "./modules/integration/integration.routes.js";
import auditRouter from "./modules/audit/audit.routes.js";

const app = express();

// Correlation ID and request timing context
app.use(requestContext);

// Body Parser with safe size limits
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// Strict configurable CORS (no permissive fallback)
// Requests without an Origin header (e.g., server-to-server API callers) are allowed
// and remain protected by route-level service credential or JWT authentication.
const allowedOriginsSet = new Set(env.ALLOWED_ORIGINS);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOriginsSet.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS policy violation: Origin not allowed"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "X-Correlation-Id",
    ],
  })
);

app.use(cookieParser());
app.use(helmet());
app.use(morgan("dev"));

// Root & Health Check Endpoints
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "FinGuard AI Fraud Screening & Investigation Platform Running",
    version: "v1",
    environment: "SANDBOX",
  });
});

const readinessHandler = async (_req, res) => {
  const dbStatus = await checkDatabaseReadiness();
  const isReady = dbStatus.connected && dbStatus.schemaReady;
  res.status(isReady ? 200 : 503).json({
    status: isReady ? "healthy" : "not_ready",
    ready: isReady,
    environment: "SANDBOX",
    database: {
      connected: dbStatus.connected,
      schemaReady: dbStatus.schemaReady,
      code: dbStatus.code,
      message: dbStatus.message,
    },
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
};

app.get("/health", readinessHandler);
app.get("/health/ready", readinessHandler);

// Unified API v1 Endpoints
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/transactions", transactionRouter);
app.use("/api/v1/dashboard", dashboardRouter);
app.use("/api/v1/screening", screeningRouter);
app.use("/api/v1/alerts", alertRouter);
app.use("/api/v1/cases", investigationRouter);
app.use("/api/v1/reports", reportRouter);
app.use("/api/v1/integration", integrationRouter);
app.use("/api/v1/audit-logs", auditRouter);

// Backward Compatibility Aliases for Legacy Client Integrations
app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
app.use("/api/dashboard", dashboardRouter);

// Centralized Error Handling
app.use(errorHandler);

export default app;
