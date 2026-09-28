//@ts-nocheck
import { FC, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { SideDrawer } from "@/Widgets";
import WorkspaceHeader from "./WorkspaceHeader";
import LeftSidebar from "./LeftSidebar";

const PrivateLayout: FC = () => {
  const { pathname } = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  /* Pages that lay out their own full-bleed canvas and scroll themselves,
     instead of sitting inside the white rounded card the rest of the console
     uses. That card branch is `overflow-hidden` on both wrappers, so a long
     page dropped into it is silently clipped - no scrollbar, no way to reach
     the bottom. Anything built like the dashboard belongs on this list. */
  const FULL_BLEED_ROUTES = ["/dashboard", "/did-inventory"];
  const isDashboardRoute = FULL_BLEED_ROUTES.includes(pathname);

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
        {/* `key={pathname}` is what makes the transition play on every
            navigation: React replaces the node, so the CSS entrance animation
            starts again rather than being skipped as an existing element. The
            animation is decoration only - the page is fully rendered whether or
            not it runs, and reduced-motion drops it to 1ms.

            The dashboard pane scrolls vertically only. Plain `overflow-auto`
            let a card that overhung its grid by a pixel put a horizontal
            scrollbar under the whole page and clip the right-hand column. */}
        {isDashboardRoute ? (
          <div key={pathname} className="mcm-fade h-[calc(100vh_-_68px)] min-w-0 overflow-y-auto overflow-x-hidden bg-canvas">
            <Outlet />
          </div>
        ) : (
          <div key={pathname} className="h-[calc(100vh_-_68px)] overflow-hidden p-3 sm:p-4">
            <div className="mcm-rise flex h-full w-full min-w-0 overflow-hidden rounded-[28px] border border-hairline bg-white shadow-[0_24px_64px_rgba(15,23,42,0.06)]">
              <Outlet />
            </div>
          </div>
        )}
      </main>

      <SideDrawer />
    </div>
  );
};

export default PrivateLayout;
