//@ts-nocheck

import { NavLink, useLocation, useNavigate } from "react-router";
import {
  ArrowCircle,
  BillingIcon,
  DollarSign,
  FileIcon,
  Home,
  MenuLines,
  Phone,
  Reports,
  ReportsCard,
  Settings,
  User,
  UsersGroup,
  VideoCamera,
} from "../../../assets/Icons";
import { MessageSquareText } from "lucide-react";

const sidebarLinks = [
  { path: "dashboard", label: "Dashboard", icon: <Home className="w-5 h-5" /> },
  { path: "profile", label: "Profile", icon: <User className="w-5 h-5" /> },
  {
    path: "members",
    label: "Users",
    icon: <UsersGroup className="w-5 h-5" />,
  },
  {
    path: "virtual-number",
    label: "Virtual Number",
    icon: <MenuLines className="w-5 h-5" />,
  },
  {
    path: "plan-details",
    label: "Plan Details",
    icon: <FileIcon className="w-5 h-5" />,
  },
  { path: "calls", label: "Calls", icon: <Phone className="w-5 h-5" /> },
  { path: "sms", label: "SMS", icon: <MessageSquareText className="w-5 h-5" /> },
  {
    path: "meetings",
    label: "Video Meetings",
    icon: <VideoCamera className="w-5 h-5" />,
  },
  {
    path: "top-up-billing",
    label: "Billing",
    icon: <DollarSign className="w-5 h-5" />,
  },
  // {
  //   path: "did-billing",
  //   label: "DID Billing",
  //   icon: <BillingIcon className="w-5 h-4" />,
  // },
  // {
  //   path: "plan-billing",
  //   label: "Plan Billing",
  //   icon: <Reports className="w-5 h-4" />,
  // },
  {
    path: "site",
    label: "Site",
    icon: <Reports className="w-5 h-4" />,
  },
  // {
  //   path: "settings",
  //   label: "Settings",
  //   icon: <Settings className="w-5 h-5" />,
  // },
];

const Sidebar = ({ companyUUID, companyInfo }) => {
  const navigate = useNavigate();
  const redirectPath = `/company-info/${companyUUID}`;
  return (
    <section className="bg-white border rounded-lg border-grey-300 h-full sticky w-52 flex flex-col max-md:h-auto max-md:shrink-0 max-md:flex-row max-md:overflow-x-auto">
      <div className="flex gap-3 p-3 max-md:max-w-[50vw] max-md:shrink-0 max-md:items-center">
        <NavLink
          className="text-primary font-medium hover:text-primary/80"
          onClick={() => navigate("/companies")}
        >
          <ArrowCircle />
        </NavLink>
        <h6 className="text-primary font-medium truncate">
          {companyInfo?.name}
        </h6>
      </div>
      {sidebarLinks?.map(({ path, label, icon }) => (
        <NavLink
          key={path}
          to={`${redirectPath}/${path}`}
          className={({ isActive }) =>
            `h-12 w-full flex items-center relative  gap-3 px-4 hover:bg-primary/80 hover:text-white border-t border-grey-300 max-md:w-auto max-md:shrink-0 max-md:whitespace-nowrap max-md:border-t-0 max-md:border-l ${isActive ? "bg-primary text-white" : "text-gray-500"
            }`
          }
        >
          {icon}
          <p>{label}</p>
        </NavLink>
      ))}
    </section>
  );
};

export default Sidebar;
