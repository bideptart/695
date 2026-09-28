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
    <div className="flex gap-4 w-full h-full p-3">
      {isLoading && <FullPageLoader />}
      <Sidebar companyUUID={companyUUID} companyInfo={companyInfo} />
      <Outlet context={{ companyInfo, companyUUID }} />
      <SideDrawer />
    </div>
  );
};

export default UserInfoLayout;
