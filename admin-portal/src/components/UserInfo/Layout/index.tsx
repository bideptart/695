//@ts-nocheck
/* One company's pages: the company's header (who it is, its plan and wallet,
 * Manage) and its tabs across the top, and the page under them taking the
 * full width.
 *
 * The page under the tabs is a <section> each tab sizes for itself; it is
 * given the full width here, once, and the height that is left - so a tab's
 * list scrolls in its own box and the page does not scroll as well.
 */
import { Outlet, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { SideDrawer } from "@/Widgets";
import { getCompanyInfo } from "../action";
import { CompanyHeader, CompanyTabs } from "./CompanyHeader";

const UserInfoLayout = () => {
  const { pathname } = useLocation();
  const companyUUID = pathname.split("/").slice(2, 3)[0];
  const { data, isLoading } = useQuery({
    queryKey: ["getCompanyInfo", companyUUID],
    queryFn: () => getCompanyInfo(companyUUID),
    enabled: !!companyUUID,
  });

  const companyInfo = data?.data?.result;

  return (
    <div className="flex h-full w-full min-w-0 flex-col gap-3 overflow-hidden bg-[#f4f7fb] p-3 max-sm:overflow-y-auto" data-testid="company-pages">
      <CompanyHeader uuid={companyUUID} info={companyInfo ?? null} loading={isLoading} />
      <CompanyTabs uuid={companyUUID} />
      <main className="flex min-h-0 min-w-0 flex-1 max-sm:min-h-[28rem] [&>section]:h-full! [&>section]:w-full! [&>section]:min-w-0 [&>section]:rounded-2xl! [&>section]:border-[#e4e9f1]!">
        <Outlet context={{ companyInfo, companyUUID }} />
      </main>
      <SideDrawer />
    </div>
  );
};

export default UserInfoLayout;
