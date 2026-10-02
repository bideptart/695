//@ts-nocheck
import { FC, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { SideDrawer } from "@/Widgets";
import WorkspaceHeader from "./WorkspaceHeader";
import LeftSidebar from "./LeftSidebar";
import LeaveBlocker from "@/Widgets/SideDrawer/LeaveBlocker";

const PrivateLayout: FC = () => {
  const { pathname } = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const isDashboardRoute = pathname === "/dashboard";

  const handleMenuToggle = () => {
    if (window.innerWidth >= 1024) {
      setIsSidebarCollapsed((prev) => !prev);
      return;
    }

    setIsSidebarOpen((prev) => !prev);
  };

  useEffect(() => {
    setIsSidebarOpen(false);
  }, [pathname]);

  return (
    <div className="min-h-screen bg-[#f4f7fb]">
      <WorkspaceHeader
        isSidebarCollapsed={isSidebarCollapsed}
        onMenuToggle={handleMenuToggle}
      />
      <LeftSidebar
        isSidebarOpen={isSidebarOpen}
        isSidebarCollapsed={isSidebarCollapsed}
        onClose={() => setIsSidebarOpen(false)}
      />

      <main
        className={`pt-[68px] ${
          isSidebarCollapsed ? "lg:pl-[88px]" : "lg:pl-[252px]"
        }`}
      >
        {isDashboardRoute ? (
          <div className="h-[calc(100vh_-_68px)] overflow-auto bg-[#f4f7fb]">
            <Outlet />
          </div>
        ) : (
          <div className="h-[calc(100vh_-_68px)] overflow-hidden p-3 sm:p-4">
            <div className="flex h-full w-full min-w-0 overflow-hidden rounded-[28px] border border-[#e8edf4] bg-white shadow-[0_24px_64px_rgba(15,23,42,0.06)]">
              <Outlet />
            </div>
          </div>
        )}
      </main>

      <SideDrawer />
      <LeaveBlocker />
    </div>
  );
};

export default PrivateLayout;
