//@ts-nocheck
import { Outlet, useLocation } from "react-router";
import { useQuery } from "@tanstack/react-query";
import Sidebar from "./Sidebar";
import { SideDrawer } from "@/Widgets";
import { getCompanyInfo } from "../action";
import { FullPageLoader } from "@/components";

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
    /* Below 768px the company's menu becomes a strip across the top and the
       tab under it takes the full width: side by side, the menu left a phone
       about 120px for the tab itself. Every tab's root is a <section> sized
       for the side-by-side layout, so the narrow layout is set here, once. */
    <div className="flex gap-4 w-full h-full p-3 max-md:flex-col max-md:gap-3 max-md:[&>section]:w-full max-md:[&>section:not(:first-of-type)]:h-auto max-md:[&>section:not(:first-of-type)]:min-h-0 max-md:[&>section:not(:first-of-type)]:flex-1">
      {isLoading && <FullPageLoader />}
      <Sidebar companyUUID={companyUUID} companyInfo={companyInfo} />
      <Outlet context={{ companyInfo, companyUUID }} />
      <SideDrawer />
    </div>
  );
};

export default UserInfoLayout;
