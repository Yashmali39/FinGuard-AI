import { Router } from "express";
import rateLimit from "express-rate-limit";
import { login } from "./auth.controller.js";
import { validateRequest } from "../../middleware/validateRequest.js";
import { loginSchema } from "./auth.validation.js";
import verifyToken from "../../middleware/verifyToken.js";

const router = Router();

// Rate limiter for authentication to mitigate brute force attacks
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 30, // 30 requests per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many login attempts from this IP. Please try again after 15 minutes.",
  },
});

router.post(
  "/login",
  loginLimiter,
  validateRequest(loginSchema),
  login
);

router.get("/profile", verifyToken, (req, res) => {
  // Defensive check: ensure password is never present
  const { password, ...safeUser } = req.user;
  res.status(200).json({
    success: true,
    user: safeUser,
  });
});

export default router;