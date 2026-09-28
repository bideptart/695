import { NavLink } from "react-router";

const tabs = [
  { label: "Security Alerts", to: "/alerts" },
  { label: "Security Rules", to: "/rules" },
  { label: "Alert Recipients", to: "/alert-recipients" },
];

const AlertTabs = () => (
  <nav aria-label="Security workspace" className="border-b border-[#e5ecf5]">
    <div className="flex min-w-max gap-6 px-1">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          className={({ isActive }) =>
            `border-b-2 px-1 pb-3 pt-1 text-sm font-semibold transition ${
              isActive
                ? "border-primary text-primary"
                : "border-transparent text-grey-700 hover:text-grey-900"
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </div>
  </nav>
);

export default AlertTabs;
