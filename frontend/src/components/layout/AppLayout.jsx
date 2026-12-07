import { useEffect, useState } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import api from "../../services/api";

export const AppLayout = ({ children }) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openAlertsCount, setOpenAlertsCount] = useState(0);

  useEffect(() => {
    let active = true;
    const loadAlertBadge = async () => {
      try {
        const res = await api.get("/dashboard/summary");
        if (active && res.data?.success) {
          setOpenAlertsCount(res.data.data?.openAlerts ?? 0);
        }
      } catch {
        // Keep silent if summary badge fails; page-level error banners handle API errors.
      }
    };
    loadAlertBadge();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#F7F5F3] text-[#1F1B19] flex">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed((prev) => !prev)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        openAlertsCount={openAlertsCount}
      />
      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar
          onOpenMobile={() => setMobileOpen(true)}
          openAlertsCount={openAlertsCount}
        />
        <main className="flex-1 w-full max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {children}
        </main>
      </div>
    </div>
  );
};
