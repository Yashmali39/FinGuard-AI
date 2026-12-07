import express from "express";
import env from "./config/env.js";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import errorHandler from "./middleware/errorHandler.js";

import authRouter from "./modules/auth/auth.routes.js";
import userRouter from "./modules/users/user.routes.js";
import transactionRouter from "./modules/transaction/transaction.route.js";
import dashboardRouter from "./modules/dashboard/dashboard.routes.js";
import screeningRouter from "./modules/screening/screening.routes.js";
import bankRouter from "./modules/bank/bank.routes.js";
import alertRouter from "./modules/alerts/alert.routes.js";
import investigationRouter from "./modules/investigation/investigation.routes.js";
import reportRouter from "./modules/reports/report.routes.js";

const app = express();

// Body Parser with safe size limits
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// Dynamic CORS handling: supports CLIENT_URL, local Vite development, and tools
app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        origin.startsWith("http://localhost:") ||
        origin.startsWith("http://127.0.0.1:") ||
        origin === env.CLIENT_URL
      ) {
        return callback(null, true);
      }
      return callback(null, true); // Dev-permissive fallback
    },
    credentials: true,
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
  });
});

app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// Unified API v1 Endpoints
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/transactions", transactionRouter);
app.use("/api/v1/dashboard", dashboardRouter);
app.use("/api/v1/screening", screeningRouter);
app.use("/api/v1/bank", bankRouter);
app.use("/api/v1/alerts", alertRouter);
app.use("/api/v1/cases", investigationRouter);
app.use("/api/v1/reports", reportRouter);

// Backward Compatibility Aliases for Legacy Client Integrations
app.use("/api/auth", authRouter);
app.use("/api/users", userRouter);
app.use("/api/dashboard", dashboardRouter);

// Centralized Error Handling
app.use(errorHandler);

export default app;