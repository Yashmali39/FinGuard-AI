import React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export const Navbar = () => {
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const isBankPortal = location.pathname.startsWith("/bank");

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const navLinks = [
    { name: "Dashboard", path: "/" },
    { name: "Transactions", path: "/transactions" },
    { name: "Alerts", path: "/alerts" },
    { name: "Investigation Cases", path: "/cases" },
    { name: "Reports", path: "/reports" },
  ];

  if (user?.role === "ADMIN") {
    navLinks.push({ name: "Employees", path: "/users" });
  }

  return (
    <header className="bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-50 shadow-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo & Portal Brand */}
          <div className="flex items-center space-x-4">
            <Link to="/" className="flex items-center space-x-2">
              <span className="text-2xl">🛡️</span>
              <span className="font-extrabold text-xl tracking-tight bg-gradient-to-r from-blue-400 to-indigo-300 bg-clip-text text-transparent">
                FinGuard AI
              </span>
            </Link>

            {/* Portal Switcher Pill */}
            <div className="hidden md:flex bg-slate-800 p-1 rounded-lg border border-slate-700">
              <Link
                to="/"
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                  !isBankPortal
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Analyst Portal
              </Link>
              <Link
                to="/bank"
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors ${
                  isBankPortal
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Dummy Bank Simulator
              </Link>
            </div>
          </div>

          {/* Navigation Links for Analyst Portal */}
          {!isBankPortal && isAuthenticated && (
            <nav className="hidden lg:flex space-x-1">
              {navLinks.map((link) => {
                const isActive = location.pathname === link.path;
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-slate-800 text-blue-400 font-semibold"
                        : "text-slate-300 hover:bg-slate-800/60 hover:text-white"
                    }`}
                  >
                    {link.name}
                  </Link>
                );
              })}
            </nav>
          )}

          {/* User Menu / Quick Actions */}
          <div className="flex items-center space-x-3">
            <Link
              to="/bank"
              className="md:hidden text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-md font-medium"
            >
              Bank Simulator
            </Link>

            {isAuthenticated ? (
              <div className="flex items-center space-x-3">
                <div className="hidden sm:flex flex-col text-right">
                  <span className="text-xs font-bold text-slate-200">{user?.name}</span>
                  <div className="flex items-center justify-end space-x-1">
                    <span className="text-[10px] font-mono uppercase bg-blue-500/20 text-blue-300 px-1.5 py-0.5 rounded border border-blue-500/30">
                      {user?.role}
                    </span>
                    <span className="text-[10px] text-slate-400">({user?.userId})</span>
                  </div>
                </div>

                <button
                  onClick={handleLogout}
                  className="text-xs bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 px-3 py-1.5 rounded-md font-medium transition-colors"
                >
                  Logout
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="text-xs bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 rounded-md font-semibold transition-colors"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
