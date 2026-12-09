import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import { MenuIcon, BellIcon } from "../ui/Icons";

const ROUTE_META = {
  "/": { title: "Risk Overview", section: "Monitoring" },
  "/transactions": { title: "Transactions", section: "Monitoring" },
  "/alerts": { title: "Fraud Alerts", section: "Monitoring" },
  "/cases": { title: "Investigations", section: "Monitoring" },
  "/reports": { title: "Reports & Analytics", section: "Analytics" },
  "/integration/bank": { title: "Bank Integration", section: "Administration" },
  "/integration/credentials": { title: "API Credentials", section: "Administration" },
  "/integration/playground": { title: "API Playground", section: "Administration" },
  "/integration/logs": { title: "Integration Logs", section: "Administration" },
  "/audit-logs": { title: "Audit Logs", section: "Administration" },
  "/users": { title: "Employee Management", section: "Administration" },
};

export const Topbar = ({ onOpenMobile, openAlertsCount }) => {
  const { user } = useAuth();
  const location = useLocation();
  const meta = ROUTE_META[location.pathname] || {
    title: "FinGuard AI",
    section: "Platform",
  };

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-xs border-b border-[#E7E2DE] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 rounded-lg text-[#57534E] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
        >
          <MenuIcon className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] text-[#78716C]">
            <span>FinGuard AI</span>
            <span aria-hidden="true">/</span>
            <span>{meta.section}</span>
          </div>
          <p className="text-sm font-semibold text-[#1F1B19] truncate">
            {meta.title}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <Link
          to="/alerts"
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E7E2DE] bg-[#FAF8F6] hover:bg-[#F3EFEA] text-xs font-medium text-[#1F1B19] transition-colors"
          aria-label="View open fraud alerts"
        >
          <BellIcon className="w-3.5 h-3.5 text-[#620902]" />
          <span className="hidden sm:inline">Open Alerts</span>
          <span className="px-1.5 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-[#E7E2DE] text-[#1F1B19] tabular-nums">
            {openAlertsCount ?? 0}
          </span>
        </Link>

        <div className="hidden md:flex items-center gap-2 pl-3 border-l border-[#E7E2DE]">
          <div className="text-right">
            <p className="text-xs font-semibold text-[#1F1B19] leading-tight">
              {user?.name}
            </p>
            <p className="text-[11px] text-[#78716C] leading-tight">
              {user?.department?.replace(/_/g, " ")}
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide bg-[#620902]/[0.08] text-[#620902] border border-[#620902]/15">
            {user?.role}
          </span>
        </div>
      </div>
    </header>
  );
};
