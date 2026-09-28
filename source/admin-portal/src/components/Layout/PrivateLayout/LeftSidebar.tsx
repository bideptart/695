//@ts-nocheck
import { NavLink, useLocation } from "react-router";
import { useDispatch } from "react-redux";
import { X } from "lucide-react";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import {
  PRIVATE_NAV_SECTIONS,
  isPrivateNavItemActive,
} from "./navigation";

const LeftSidebar = ({
  isSidebarOpen = false,
  isSidebarCollapsed = false,
  onClose = () => {},
}) => {
  const { pathname } = useLocation();
  const dispatch = useDispatch();

  const handleNavClick = () => {
    dispatch(setCloseDrawer());
    onClose();
  };

  return (
    <>
      <button
        type="button"
        aria-label="Close navigation"
        onClick={onClose}
        className={`fixed inset-0 z-[34] bg-[#0f172a]/35 backdrop-blur-[1px] transition-opacity lg:hidden ${
          isSidebarOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      <aside
        className={`fixed inset-y-0 left-0 top-[68px] z-[35] w-[252px] border-r border-[#e4ebf3] bg-white transition-transform duration-200 ease-out lg:translate-x-0 lg:border-t lg:border-[#e7edf5] ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full"
        } ${isSidebarCollapsed ? "lg:w-[88px] lg:bg-[#f7f9fc]" : "lg:w-[252px]"}`}
      >
        <div className="flex h-full flex-col overflow-hidden">
          <div className="flex items-center justify-end border-b border-[#eef2f7] px-4 py-3 lg:hidden">
            <button
              type="button"
              onClick={onClose}
              className="grid h-10 w-10 place-items-center rounded-2xl border border-[#d8e0ea] text-[#6c7d96] transition hover:border-primary hover:text-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            className={`sidebar-scroll flex-1 overflow-y-auto ${
              isSidebarCollapsed ? "py-0" : "py-2"
            }`}
          >
            <div
              className={`flex flex-col ${
                isSidebarCollapsed ? "gap-5 pb-5" : "gap-6 pb-6"
              }`}
            >
              {PRIVATE_NAV_SECTIONS.map((section, sectionIndex) => (
                <div
                  key={section.title}
                  className={`flex flex-col ${
                    isSidebarCollapsed ? "gap-1" : "gap-2"
                  }`}
                >
                  {isSidebarCollapsed ? (
                    <div
                      className={`px-5 ${
                        sectionIndex === 0 ? "pt-0" : "pt-3"
                      }`}
                    >
                      <div className="h-px w-full bg-[#edf1f6]" />
                    </div>
                  ) : (
                    <p className="px-6 pt-2 text-[12px] font-semibold uppercase tracking-[0.16em] text-[#9eacc1]">
                      {section.title}
                    </p>
                  )}

                  <div className="flex flex-col">
                    {section.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = isPrivateNavItemActive(pathname, item);
                      const layoutClasses = isSidebarCollapsed
                        ? "h-12 min-h-12 justify-center px-0 py-0"
                        : "gap-3 px-4";

                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          onClick={handleNavClick}
                          title={item.label}
                          /* The active item used to be a hardcoded #1677ff, a
                             blue that appears nowhere else in the product and
                             sat next to the brand cyan in the same header. It
                             now uses the brand colour, like everything else. */
                          className={`group relative mx-2 flex min-h-[46px] items-center rounded-xl py-2.5 text-[14px] font-medium transition-all duration-200 ${layoutClasses} ${
                            isActive
                              ? "bg-primary-600 text-primary-500"
                              : "text-[#6e80a0] hover:bg-grey-100 hover:text-secondary"
                          }`}
                        >
                          {/* The marker grows out from the middle rather than
                              blinking on, so moving between pages reads as one
                              movement. */}
                          {isActive && !isSidebarCollapsed && (
                            <span
                              className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary"
                              style={{ animation: "mcm-pop 260ms var(--ease-spring) both" }}
                            />
                          )}
                          <Icon
                            className={`h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-110 ${
                              isActive
                                ? "text-primary"
                                : "text-[#8fa2bf] group-hover:text-secondary"
                            }`}
                            strokeWidth={1.9}
                          />

                          {!isSidebarCollapsed && (
                            <span className="leading-5 transition-opacity duration-150">
                              {item.label}
                            </span>
                          )}
                        </NavLink>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};

export default LeftSidebar;
