//@ts-nocheck
import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import { useDispatch, useSelector } from "react-redux";
import { resetUser } from "../../../services/redux/userSlice";
import {
  BillingIcon,
  CarrierIcon,
  DollarSign,
  FileIcon,
  User,
  UsersGroup,
} from "../../../assets/Icons";
import SideDrawer from "../../../Widgets/SideDrawer";
import ProfileUpload from "../../ProfileUpload";
import LogoIconWhite from "/assets/images/LogoIconWhite.svg";
import CustomSelect from "@/components/CustomSelect";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import { ConfirmationAlert } from "@/Widgets";
import { House } from "lucide-react";
import Tooltip from "@/components/Tooltip";

const initialState = {
  showProfileDropdown: false,
};
const Header = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const [value, setValue] = useState({ label: "", value: "" });
  const [reportValue, setReportValue] = useState({ label: "", value: "" });
  const [settingsValue, setSettingsValue] = useState({ label: "", value: "" });
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const [{ showProfileDropdown }, setState] = useState(initialState);
  const [isChangePassword, setIsChangePassword] = useState(false);
  //   const { auth = {} } = useSelector((state: any) => state["user"]?.user);
  const { userInfo = null } = useSelector(({ user }) => user || {});
  const handleClickOutside = (event: MouseEvent) => {
    if (
      dropdownRef.current &&
      !dropdownRef.current.contains(event.target as Node)
    ) {
      setState((prev) => ({ ...prev, showProfileDropdown }));
    }
  };

  useEffect(() => {
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const sidebarItems = [

    {
      name: "Companies",
      link: "/companies",
      isDropdown: false,
    },
    {
      name: "DID Number",
      link: "/did-numbers",
      isDropdown: true,
      dropdownKey: "did",
    },
    {
      name: "Payments",
      link: "/billing",
      isDropdown: false,
    },
    {
      name: "Plan",
      link: "/plans",
      isDropdown: false,
    },

    // {
    //   name: "Organisations",
    //   link: "/organisations",
    //   isDropdown: false,
    // },
    {
      name: "Reports",
      link: "",
      isDropdown: true,
      dropdownKey: "reports",
    },

    {
      name: "Settings",
      link: "",
      isDropdown: true,
      dropdownKey: "settings",
    },
    {
      name: "Custom Plan Request",
      link: "/custom-plan-request",
      isDropdown: false,
    }
  ];

  const RenderElements = ({ startIndex, endIndex = undefined }) => {
    const { role = null } = useSelector(({ user }) => user?.user?.auth || {});
    const location = useLocation();

    const dispatch = useDispatch();

    return (
      <>
        <NavLink
          to={'/dashboard'}
          onClick={(e) => {
            dispatch(setCloseDrawer());

          }}
          className={({ isActive }) =>
            `h-8 rounded-sm px-1 w-full flex flex-col items-center justify-center relative ${isActive ? "bg-white text-primary" : "text-white"
            } hover:${isActive
              ? "text-primary/80 bg-primary"
              : "text-white/80"
            }`
          }
        >
          <Tooltip text="Dashboard"  >

            <House />
          </Tooltip>
          {/* <p className="w-max">Dashboard</p> */}
        </NavLink>
        {sidebarItems
          ?.slice(startIndex, endIndex)
          .filter((item) => {
            if (item?.allowedRoles && item?.allowedRoles?.length) {
              return item.allowedRoles.includes(role);
            }
            return true;
          })
          .map(({ name, icon, link = "", isDropdown, dropdownKey }) => {
            if (isDropdown && dropdownKey === "did") {
              const options = [
                {
                  id: 1,
                  label: "DID Number",
                  value: "did_number",
                  cb: () => {
                    navigate("/did-numbers");
                    dispatch(setCloseDrawer());
                  },
                  path: "/did-numbers",
                },
                {
                  id: 2,
                  label: "DID Cost",
                  value: "did_packages",
                  cb: () => {
                    navigate("/did-package-list");
                    dispatch(setCloseDrawer());
                  },
                  path: "/did-package-list",
                },
                {
                  id: 3,
                  label: "DID Country",
                  value: "did_country",
                  cb: () => {
                    navigate("/did-country");
                    dispatch(setCloseDrawer());
                  },
                  path: "/did-country",
                },
              ];
              const isActive = options.some(
                (opt) => location.pathname === opt.path,
              );

              return (
                <CustomSelect
                  key="did-dropdown"
                  optionsWidth="w-[140px]!"
                  options={options}
                  placeholder={
                    "DID " +
                    (location.pathname === "/did-numbers"
                      ? "Number"
                      : location.pathname === "/did-package-list"
                        ? "Cost"
                        : location.pathname === "/did-country"
                          ? "Country"
                          : "")
                  }
                  value={value}
                  btnMinWidth="min-w-auto"
                  extraClasses={
                    isActive
                      ? "bg-white text-primary hover:text-primary rounded-sm! h-8!"
                      : "text-white hover:text-primary rounded-sm! h-8! border-0 shadow-none!"
                  }
                  selectKey="value"
                  hideCloseIcon={true}
                />
              );
            }

            if (isDropdown && dropdownKey === "reports") {
              const reportOptions = [
                {
                  id: 1,
                  label: "Video",
                  value: "video_meetings",
                  cb: () => {
                    navigate("/company-meetings");
                    dispatch(setCloseDrawer());
                  },
                  path: "/company-meetings",
                },
                {
                  id: 2,
                  label: "SMS ",
                  value: "sms_history",
                  cb: () => {
                    navigate("/sms-history");
                    dispatch(setCloseDrawer());
                  },
                  path: "/sms-history",
                },
                {
                  id: 3,
                  label: "Call ",
                  value: "call_history",
                  cb: () => {
                    navigate("/call-history");
                    dispatch(setCloseDrawer());
                  },
                  path: "/call-history",
                },
              ];
              const isReportActive = reportOptions.some(
                (opt) => location.pathname === opt.path,
              );
              const reportPlaceholder =
                "Reports" +
                (location.pathname === "/company-meetings"
                  ? " · Video"
                  : location.pathname === "/sms-history"
                    ? " · SMS"
                    : location.pathname === "/call-history"
                      ? " · Call"
                      : "");

              return (
                <CustomSelect
                  key="reports-dropdown"
                  options={reportOptions}
                  placeholder={reportPlaceholder}
                  value={reportValue}
                  btnMinWidth="min-w-auto"
                  // btnMinWidth="min-w-32"
                  extraClasses={
                    isReportActive
                      ? "bg-white text-primary hover:text-primary rounded-sm! h-8!"
                      : "text-white hover:text-primary rounded-sm! h-8! border-0 shadow-none!"
                  }
                  selectKey="value"
                  hideCloseIcon={true}
                />
              );
            }

            if (isDropdown && dropdownKey === "settings") {
              const settingsOptions = [
                {
                  id: 1,
                  label: "Carrier",
                  value: "carrier",
                  cb: () => {
                    navigate("/carrier");
                    dispatch(setCloseDrawer());
                  },
                  path: "/carrier",
                },
                {
                  id: 2,
                  label: "Rate Card",
                  value: "rate_card",
                  cb: () => {
                    navigate("/rates");
                    dispatch(setCloseDrawer());
                  },
                  path: "/rates",
                },
                {
                  id: 3,
                  label: "DNC",
                  value: "dnc",
                  cb: () => {
                    navigate("/dnc");
                    dispatch(setCloseDrawer());
                  },
                  path: "/dnc",
                },
                {
                  id: 4,
                  label: "SMPP Gateways",
                  value: "smpp_gateway",
                  cb: () => {
                    navigate("/smpp-gateway");
                    dispatch(setCloseDrawer());
                  },
                  path: "/smpp-gateway",
                },
              ];
              const isSettingsActive = settingsOptions.some(
                (opt) => location.pathname === opt.path,
              );
              const settingsPlaceholder =
                "Settings" +
                (location.pathname === "/carrier"
                  ? " · Carrier"
                  : location.pathname === "/rates"
                    ? " · Rate Card"
                    : location.pathname === "/dnc"
                      ? " · DNC"
                      : location.pathname === "/smpp-gateway"
                        ? " · SMPP Gateways"
                        : "");

              return (
                <CustomSelect
                  key="settings-dropdown"
                  options={settingsOptions}
                  placeholder={settingsPlaceholder}
                  value={settingsValue}
                  btnMinWidth="min-w-auto"
                  extraClasses={
                    isSettingsActive
                      ? "bg-white text-primary hover:text-primary rounded-sm! h-8!"
                      : "text-white hover:text-primary rounded-sm! h-8! border-0 shadow-none!"
                  }
                  selectKey="value"
                  hideCloseIcon={true}
                />
              );
            }
            return (
              <NavLink
                key={name}
                to={link || "#"}
                onClick={(e) => {
                  dispatch(setCloseDrawer());
                  if (!link) {
                    e.preventDefault();
                  }
                }}
                className={({ isActive }) =>
                  `h-8 rounded-sm px-3 w-full flex flex-col items-center justify-center relative ${link && isActive ? "bg-white text-primary" : "text-white"
                  } hover:${link && isActive
                    ? "text-primary/80 bg-primary"
                    : "text-white/80"
                  }`
                }
              >
                {icon}
                <p className="w-max">{name}</p>
              </NavLink>
            );
          })}
      </>
    );
  };

  useEffect(() => {
    if (location.pathname === "/did-numbers") {
      setValue({ label: "DID Number", value: "did_number" });
    } else if (location.pathname === "/did-package-list") {
      setValue({ label: "DID Cost", value: "did_packages" });
    } else if (location.pathname === "/did-country") {
      setValue({ label: "DID Country", value: "did_country" });
    } else {
      setValue({ label: "", value: "" });
    }
  }, [location.pathname]);

  useEffect(() => {
    if (location.pathname === "/company-meetings") {
      setReportValue({ label: "Video Meetings", value: "video_meetings" });
    } else if (location.pathname === "/sms-history") {
      setReportValue({ label: "SMS History", value: "sms_history" });
    } else if (location.pathname === "/call-history") {
      setReportValue({ label: "Call History", value: "call_history" });
    } else {
      setReportValue({ label: "", value: "" });
    }
  }, [location.pathname]);

  useEffect(() => {
    if (location.pathname === "/carrier") {
      setSettingsValue({ label: "Carrier", value: "carrier" });
    } else if (location.pathname === "/rates") {
      setSettingsValue({ label: "Rate Card", value: "rate_card" });
    } else if (location.pathname === "/dnc") {
      setSettingsValue({ label: "DNC", value: "dnc" });
    } else if (location.pathname === "/smpp-gateway") {
      setSettingsValue({ label: "SMPP Gateways", value: "smpp_gateway" });
    } else {
      setSettingsValue({ label: "", value: "" });
    }
  }, [location.pathname]);

  return (
    <>
      <div className="fixed w-full z-[20]">
        <div className="container max-w-full">
          <header className="bg-gradient-to-r from-primary-800 to-primary-900 px-3 py-2 xxl:h-16 xl:h-14 lg:h-12 md:h-12 sm:h-12 xs:h-12 flex items-center">
            <nav className="flex justify-between w-full" aria-label="Global">
              <div className="h-16 flex items-center justify-center">
                <img
                  src={LogoIconWhite}
                  alt="Logo"
                  className="h-8"
                  loading="lazy"
                />
              </div>
              <div className="flex xxl:gap-3 xl:gap-3 lg:gap-3 md:gap-3 sm:gap-1 xs:gap-1 items-center mx-auto">
                <RenderElements startIndex={0} />
              </div>
              <div className="flex gap-4 items-center">
                <div className="inline-flex items-center justify-center font-medium text-white hover:text-white/80"></div>
                <div className="relative inline-flex items-center text-left xxl:h-16 xl:h-14 lg:h-12 md:h-12 sm:h-12 xs:h-12">
                  <div className="flex items-center">
                    <span
                      onClick={() => {
                        localStorage.removeItem("organisation_uuid");
                        navigate("/organisations", { replace: true });
                      }}
                      className="cursor-pointer bg-white text-primary hover:bg-white/90 font-medium px-4 py-1.5 text-sm rounded-sm"
                    >
                      Back
                    </span>
                  </div>
                </div>
              </div>
            </nav>
          </header>
        </div>
      </div>

      <SideDrawer />
    </>
  );
};

export default Header;
