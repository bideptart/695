//@ts-nocheck
import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router";
import { ChevronDown, LogOut, Menu } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
/* ucaas.in branding (this build is ucaas.in-only) - was the generic
   "My Country Mobile" mark, changed 11 Sep 2026 at the user's request
   after seeing it on the login page. */
import Logo from "/assets/images/Logo.svg";
import { getPrivatePageTitle } from "./navigation";
import conf from "@/conf";
import { resetUser } from "@/services/redux/userSlice";
import { logout } from "@/services/redux/authSlice";

const formatRoleLabel = (role) => {
  if (!role) {
    return "Super Admin";
  }

  return role
    .toString()
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const getDisplayName = (user) => {
  return (
    user?.name ||
    user?.full_name ||
    user?.first_name ||
    user?.email ||
    user?.auth?.name ||
    "Super Admin"
  );
};

const getInitials = (displayName) => {
  const cleanedName = displayName?.trim?.() || "SA";
  const parts = cleanedName.split(" ").filter(Boolean);

  if (parts.length === 1) {
    return cleanedName.slice(0, 2).toUpperCase();
  }

  return `${parts[0][0] || ""}${parts[1][0] || ""}`.toUpperCase();
};

const getCurrentDateLabel = () => {
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(new Date());

  return `${dateLabel} \u00B7 IST`;
};

const WorkspaceHeader = ({
  onMenuToggle = () => { },
  isSidebarCollapsed = false,
}) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const profileButtonRef = useRef(null);
  const currentUser = useSelector(({ user }) => user?.user || {});
  const large_logo = localStorage.getItem("organisation_large_logo") || "";
  const small_logo = localStorage.getItem("organisation_small_logo") || "";
  const pageTitle = getPrivatePageTitle(pathname);
  const roleLabel = formatRoleLabel(currentUser?.auth?.role);
  const displayName = getDisplayName(currentUser);
  const dateLabel = getCurrentDateLabel();
  const displayRole =
    currentUser?.auth?.role_description ||
    currentUser?.role_description ||
    (roleLabel === displayName ? "Administrator" : roleLabel);
  const desktopRailClasses = isSidebarCollapsed
    ? "lg:w-[88px] lg:px-4"
    : "lg:w-[252px] lg:px-5";

  const handleBackToOrganizations = () => {
    localStorage.removeItem("organisation_uuid");
    navigate("/organisations", { replace: true });
  };

  const handleLogout = () => {
    setIsProfileMenuOpen(false);
    queryClient.clear();
    dispatch(resetUser());
    dispatch(logout());
    window.localStorage.clear();
    window.sessionStorage.clear();
    navigate("/", { replace: true });
  };

  useEffect(() => {
    if (!isProfileMenuOpen) {
      return;
    }

    const handlePointerDown = (event) => {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target)
      ) {
        setIsProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsProfileMenuOpen(false);
        profileButtonRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isProfileMenuOpen]);

  return (
    <header className="fixed inset-x-0 top-0 z-[30] border-b border-[#e7edf5] bg-white/95 backdrop-blur">
      <div className="flex h-[68px] w-full">
        <div
          className={`hidden shrink-0 items-center border-r border-[#e7edf5] lg:flex ${desktopRailClasses}`}
        >
          <button
            type="button"
            title="Back to Organisations"
            onClick={handleBackToOrganizations}
            className={`flex min-w-0 items-center transition ${isSidebarCollapsed ? "justify-center" : "gap-3"
              }`}
          >
            <img
              src={isSidebarCollapsed ? `${conf.VITE_API_BASE_URL}/${small_logo}` : `${conf.VITE_API_BASE_URL}/${large_logo}`}
              alt="MCM"
              className={`w-auto shrink-0 ${isSidebarCollapsed ? "h-9" : "h-10"
                }`}
              loading="lazy"
            />


          </button>
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <div className="flex items-center gap-3 lg:hidden">
              <img src={Logo} alt="MCM" className="h-8 w-auto" loading="lazy" />
            </div>

            <button
              type="button"
              onClick={onMenuToggle}
              className="grid h-10 w-10 place-items-center rounded-xl text-[#8ba0bd] transition hover:bg-[#f4f7fb] hover:text-primary"
              title={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <Menu className="h-5 w-5" strokeWidth={2} />
            </button>

            <div className="h-10 w-px bg-[#e5ecf5]" />

            <div className="min-w-0">
              <h1 className="flex min-w-0 items-center gap-2 truncate !text-base font-bold text-[#1f2f46]">
                {/* A brand mark against the title. Every page had a plain white
                    bar and read as the same page; this gives each one an anchor
                    and puts the brand colour on screen above the fold. */}
                <span
                  key={pageTitle}
                  className="h-4 w-1 shrink-0 rounded-full bg-gradient-to-b from-primary-800 to-primary"
                  style={{ animation: "mcm-pop 300ms var(--ease-spring) both" }}
                />
                <span className="truncate">{pageTitle}</span>
              </h1>
              <p className="truncate pt-0.5 !text-xs font-medium text-[#8a9ab1]">
                {dateLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            {/* <label className="hidden min-w-[272px] items-center gap-3 rounded-[14px] border border-[#dce5f0] bg-[#f8fbff] px-4 py-2.5 text-sm text-[#8a9ab1] lg:flex">
              <Search className="h-[18px] w-[18px]" />
              <input
                type="text"
                readOnly
                value=""
                placeholder="Search companies..."
                className="w-full border-0 bg-transparent text-sm font-medium text-[#24354d] placeholder:text-[#93a3ba]"
              />
            </label>

            <button
              type="button"
              onClick={handleBackToOrganizations}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#f4f7fb] text-[#7b8da6] transition hover:bg-primary-600 hover:text-primary lg:hidden"
              title="Back to Organisations"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              className="relative hidden h-11 w-11 items-center justify-center rounded-2xl bg-[#f4f7fb] text-[#7b8aa0] transition hover:bg-primary-600 hover:text-primary lg:inline-flex"
            >
              <Bell className="h-[18px] w-[18px]" />
              <span className="absolute -right-1 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#ff3b30] px-1 text-[10px] font-semibold leading-none text-white">
                3
              </span>
            </button>

            <button
              type="button"
              className="hidden h-11 w-11 items-center justify-center rounded-2xl bg-[#f4f7fb] text-[#7b8aa0] transition hover:bg-primary-600 hover:text-primary lg:inline-flex"
            >
              <Moon className="h-[18px] w-[18px]" />
            </button> */}

            <div ref={profileMenuRef} className="relative">
              <button
                ref={profileButtonRef}
                type="button"
                onClick={() => setIsProfileMenuOpen((isOpen) => !isOpen)}
                className="flex items-center gap-3 rounded-2xl p-1 text-left transition hover:bg-[#f4f7fb]"
                aria-haspopup="menu"
                aria-expanded={isProfileMenuOpen}
                aria-controls="profile-menu"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[#2f6fed] text-sm font-semibold text-white">
                  {getInitials(displayName)}
                </span>

                <span className="hidden sm:block">
                  <span className="block max-w-[160px] truncate text-sm font-semibold text-[#25364d]">
                    {displayName}
                  </span>
                  <span className="block text-xs font-medium text-[#8a9ab1]">
                    {displayRole}
                  </span>
                </span>

                <ChevronDown
                  className={`hidden h-4 w-4 text-[#8a9ab1] transition-transform sm:block ${
                    isProfileMenuOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {isProfileMenuOpen && (
                <div
                  id="profile-menu"
                  role="menu"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-52 rounded-2xl border border-[#e2e9f2] bg-white p-2 shadow-[0_16px_40px_rgba(31,47,70,0.14)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-[#d92d20] transition hover:bg-[#fff5f4] focus:bg-[#fff5f4]"
                  >
                    <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};

export default WorkspaceHeader;

