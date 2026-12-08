import { useState } from "react";
import { useNavigate, Navigate } from "react-router-dom";
import { useAuth } from "../context/useAuth";
import {
  ShieldCheckIcon,
  EyeIcon,
  EyeOffIcon,
  AlertTriangleIcon,
} from "../components/ui/Icons";

export const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const validate = () => {
    const nextErrors = {};
    if (!email.trim()) {
      nextErrors.email = "Email address is required.";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = "Enter a valid work email address.";
    }
    if (!password) {
      nextErrors.password = "Password is required.";
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;

    setLoading(true);
    try {
      const res = await login(email.trim(), password);
      if (res.success) {
        navigate("/");
      } else {
        setError(res.message || "Invalid email or password.");
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          "Authentication failed. Verify your credentials and try again."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFill = (demoEmail, demoPassword) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setFieldErrors({});
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#F7F5F3] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-[420px]">
        {/* Brand Mark */}
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-12 h-12 rounded-2xl bg-[#620902] text-white flex items-center justify-center shadow-sm mb-4">
            <ShieldCheckIcon className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-semibold text-[#1F1B19] tracking-tight">
            FinGuard AI
          </h1>
          <p className="mt-1 text-sm text-[#78716C]">
            Fraud Detection &amp; Risk Operations Console
          </p>
        </div>

        {/* Auth Card */}
        <div className="bg-white border border-[#E7E2DE] rounded-2xl p-6 sm:p-8 shadow-[0_4px_20px_rgba(31,27,25,0.05)]">
          <div className="mb-6">
            <h2 className="text-base font-semibold text-[#1F1B19]">
              Sign in to your workspace
            </h2>
            <p className="text-xs text-[#78716C] mt-0.5">
              Authorized risk analysts, managers, and administrators only.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs p-3.5 rounded-xl"
            >
              <AlertTriangleIcon className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-medium text-[#1F1B19] mb-1.5"
              >
                Work Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
                placeholder="analyst@finguard.ai"
                className="block w-full px-3.5 py-2.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-sm text-[#1F1B19] placeholder-[#78716C] focus:bg-white focus:border-[#620902] focus:outline-none transition-colors"
              />
              {fieldErrors.email && (
                <p id="login-email-error" className="mt-1 text-xs text-[#B91C1C]">
                  {fieldErrors.email}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-[#1F1B19] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) {
                      setFieldErrors((prev) => ({ ...prev, password: undefined }));
                    }
                  }}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={
                    fieldErrors.password ? "login-password-error" : undefined
                  }
                  placeholder="Enter your password"
                  className="block w-full pl-3.5 pr-10 py-2.5 bg-[#FAF8F6] border border-[#E7E2DE] rounded-lg text-sm text-[#1F1B19] placeholder-[#78716C] focus:bg-white focus:border-[#620902] focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#78716C] hover:text-[#1F1B19]"
                >
                  {showPassword ? (
                    <EyeOffIcon className="w-4 h-4" />
                  ) : (
                    <EyeIcon className="w-4 h-4" />
                  )}
                </button>
              </div>
              {fieldErrors.password && (
                <p
                  id="login-password-error"
                  className="mt-1 text-xs text-[#B91C1C]"
                >
                  {fieldErrors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 flex justify-center items-center py-2.5 px-4 rounded-lg text-sm font-semibold text-white bg-[#620902] hover:bg-[#4D0701] disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-xs"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>

          {/* Development Quick Fill */}
          <div className="mt-6 pt-5 border-t border-[#E7E2DE]">
            <p className="text-[11px] font-medium text-[#78716C] uppercase tracking-wider mb-2.5">
              Sandbox Demo Credentials
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickFill("admin@finguard.ai", "Admin@123")}
                className="text-xs bg-[#FAF8F6] hover:bg-[#F3EFEA] text-[#1F1B19] py-2 px-3 rounded-lg border border-[#E7E2DE] font-medium transition-colors"
              >
                System Admin
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill("rahul@finguard.ai", "Analyst@123")}
                className="text-xs bg-[#FAF8F6] hover:bg-[#F3EFEA] text-[#1F1B19] py-2 px-3 rounded-lg border border-[#E7E2DE] font-medium transition-colors"
              >
                Fraud Analyst
              </button>
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-[11px] text-[#78716C]">
          Independent Fraud Screening &amp; Investigation Platform &middot; Sandbox Environment
        </p>
      </div>
    </div>
  );
};
