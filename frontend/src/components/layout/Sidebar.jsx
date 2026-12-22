import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/useAuth";
import {
  ShieldCheckIcon,
  DashboardIcon,
  TransactionsIcon,
  AlertTriangleIcon,
  CaseFolderIcon,
  ReportsIcon,
  UsersIcon,
  LogOutIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  BuildingBankIcon,
  KeyIcon,
  TerminalIcon,
  ActivityLogIcon,
  ClipboardAuditIcon,
  PolicySlidersIcon,
} from "../ui/Icons";

export const Sidebar = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  openAlertsCount,
}) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const navGroups = [
    {
      label: "Monitoring",
      items: [
        { name: "Overview", path: "/", icon: DashboardIcon },
        { name: "Transactions", path: "/transactions", icon: TransactionsIcon },
        {
          name: "Fraud Alerts",
          path: "/alerts",
          icon: AlertTriangleIcon,
          badge: openAlertsCount > 0 ? openAlertsCount : null,
        },
        { name: "Investigations", path: "/cases", icon: CaseFolderIcon },
      ],
    },
    {
      label: "Analytics",
      items: [{ name: "Reports", path: "/reports", icon: ReportsIcon }],
    },
  ];

  if (user?.role === "ADMIN") {
    navGroups.push({
      label: "Administration",
      items: [
        { name: "Bank Integration", path: "/integration/bank", icon: BuildingBankIcon },
        { name: "Risk Policy", path: "/integration/policy", icon: PolicySlidersIcon },
        { name: "API Credentials", path: "/integration/credentials", icon: KeyIcon },
        { name: "API Playground", path: "/integration/playground", icon: TerminalIcon },
        { name: "Integration Logs", path: "/integration/logs", icon: ActivityLogIcon },
        { name: "Audit Logs", path: "/audit-logs", icon: ClipboardAuditIcon },
        { name: "Employees", path: "/users", icon: UsersIcon },
      ],
    });
  }

  const initials = (user?.name || "FG")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const sidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-white border-r border-[#E7E2DE]">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#E7E2DE] shrink-0">
        <Link
          to="/"
          onClick={isMobile ? onCloseMobile : undefined}
          className="flex items-center gap-2.5 min-w-0"
        >
          <span className="w-9 h-9 rounded-lg bg-[#620902] text-white flex items-center justify-center shrink-0 shadow-xs">
            <ShieldCheckIcon className="w-5 h-5" />
          </span>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <span className="block font-semibold text-sm text-[#1F1B19] tracking-tight truncate">
                FinGuard AI
              </span>
              <span className="block text-[11px] text-[#78716C] truncate">
                Risk Intelligence
              </span>
            </div>
          )}
        </Link>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-[#78716C] hover:text-[#1F1B19] hover:bg-[#FAF8F6]"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#78716C] hover:text-[#1F1B19] hover:bg-[#FAF8F6] transition-colors"
          >
            {collapsed ? (
              <ChevronRightIcon className="w-4 h-4" />
            ) : (
              <ChevronLeftIcon className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="Primary Navigation"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-6"
      >
        {navGroups.map((group) => (
          <div key={group.label}>
            {(!collapsed || isMobile) && (
              <p className="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                {group.label}
              </p>
            )}
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.path;
                return (
                  <li key={item.path}>
                    <Link
                      to={item.path}
                      onClick={isMobile ? onCloseMobile : undefined}
                      aria-current={isActive ? "page" : undefined}
                      title={collapsed && !isMobile ? item.name : undefined}
                      className={`group flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors relative ${
                        isActive
                          ? "bg-[#620902]/[0.08] text-[#620902] font-semibold"
                          : "text-[#57534E] hover:bg-[#FAF8F6] hover:text-[#1F1B19]"
                      }`}
                    >
                      {isActive && (
                        <span
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#620902]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isActive
                              ? "text-[#620902]"
                              : "text-[#78716C] group-hover:text-[#1F1B19]"
                          }`}
                        />
                        {(!collapsed || isMobile) && (
                          <span className="truncate">{item.name}</span>
                        )}
                      </span>
                      {(!collapsed || isMobile) && item.badge !== null && item.badge !== undefined && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEE2E2] text-[#B91C1C] tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* User Footer */}
      <div className="p-3 border-t border-[#E7E2DE] bg-[#FAF8F6] shrink-0">
        <div
          className={`flex items-center ${
            collapsed && !isMobile ? "justify-center" : "justify-between gap-2"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#620902]/10 text-[#620902] border border-[#620902]/20 flex items-center justify-center text-xs font-semibold shrink-0">
              {initials}
            </span>
            {(!collapsed || isMobile) && (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1F1B19] truncate">
                  {user?.name}
                </p>
                <p className="text-[11px] text-[#78716C] truncate">
                  {user?.role} &middot; {user?.userId}
                </p>
              </div>
            )}
          </div>

          {(!collapsed || isMobile) && (
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] hover:bg-[#FEE2E2]/60 transition-colors shrink-0"
            >
              <LogOutIcon className="w-4 h-4" />
            </button>
          )}
        </div>
        {collapsed && !isMobile && (
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            aria-label="Sign out"
            className="mt-2 w-full flex justify-center p-1.5 rounded-lg text-[#78716C] hover:text-[#B91C1C] hover:bg-[#FEE2E2]/60 transition-colors"
          >
            <LogOutIcon className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Rail */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ${
          collapsed ? "w-[72px]" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent(false)}</div>
      </aside>

      {/* Mobile & Tablet Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1F1B19]/40 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-68 max-w-[85vw] h-full shadow-xl">
            {sidebarContent(true)}
          </aside>
        </div>
      )}
    </>
  );
};
