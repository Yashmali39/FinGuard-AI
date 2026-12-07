import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await login(email, password);
      if (res.success) {
        navigate("/");
      } else {
        setError(res.message || "Invalid credentials.");
      }
    } catch (err) {
      setError(err.response?.data?.message || "Login failed. Please check your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleQuickFill = (demoEmail, demoPassword) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError(null);
  };

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-950 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <span className="text-4xl">🛡️</span>
        <h2 className="mt-3 text-3xl font-extrabold text-white tracking-tight">
          FinGuard AI
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Enterprise Fraud Detection & Investigation Platform
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
        <div className="bg-slate-900 py-8 px-6 shadow-xl rounded-xl border border-slate-800 sm:px-10">
          {error && (
            <div className="mb-4 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm p-3 rounded-md">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="analyst@finguard.ai"
                className="mt-1 block w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-md text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Password
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 block w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-md text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 transition-colors"
            >
              {loading ? "Authenticating..." : "Sign In to Analyst Portal"}
            </button>
          </form>

          {/* Demo Quick Fill Helper */}
          <div className="mt-6 border-t border-slate-800 pt-5">
            <p className="text-xs font-semibold text-slate-400 mb-2 uppercase tracking-wider">
              Quick Fill Demo Accounts:
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleQuickFill("admin@finguard.ai", "Admin@12345")}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 py-1.5 px-2 rounded border border-slate-700 font-medium transition-colors"
              >
                System Admin
              </button>
              <button
                type="button"
                onClick={() => handleQuickFill("rahul@finguard.ai", "Analyst@123")}
                className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 py-1.5 px-2 rounded border border-slate-700 font-medium transition-colors"
              >
                Fraud Analyst
              </button>
            </div>
          </div>

          <div className="mt-6 text-center border-t border-slate-800 pt-4">
            <Link
              to="/bank"
              className="text-xs text-emerald-400 hover:text-emerald-300 font-medium"
            >
              Go to Dummy Banking Simulator (No login required) &rarr;
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
