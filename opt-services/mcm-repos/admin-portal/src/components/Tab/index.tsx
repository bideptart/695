//@ts-nocheck

import { FC } from "react";
import { TabProps } from "./type";
// import { NoticeLine } from "../../assets/icons";
// import { Tooltip } from "../../shared";

const Tab: FC<TabProps> = ({
  tabArray,
  tabName,
  styleType,
  tabWidth = "w-full",
  bgColor = "bg-grey-100",
  border = "border border-grey-300",
  padding = "",
  showBadge = false,
}) => {
  const formatedTabName = tabName.replace(/_/g, " ");
  return (
    <div
      className={
        styleType === "type1"
          ? `bg-grey rounded-lg ${border} p-1 flex w-full`
          : `${bgColor} ${border} flex w-full`
      }
    >
      <ul
        className={
          styleType === "type1"
            ? `flex text-sm font-semibold text-center w-full ${padding}`
            : `flex font-semibold text-center w-full ${padding}`
        }
      >
        {tabArray.map(
          (tab) =>
            tab.id && (
              <li
                key={tab.id}
                role="presentation"
                className={`${styleType === "type1"
                    ? `rounded-md ${tabWidth}`
                    : `${tabWidth} border-b-2`
                  } ${tabName === tab.name
                    ? styleType === "type1"
                      ? "shadow-md shadow-secondary/5 bg-white"
                      : "border-primary"
                    : "border-transparent"
                  }`}

                onClick={() => {
                  if (!tab.disabled) {
                    tab.cb(tab.name);
                  }
                }}
              >
                <button
                  className={`xxl:p-2 xl:p-2 lg:p-1.5 md:p-1.5 sm:p-1.5 xs:p-1.5 w-full ${tabName === tab.name ? "text-primary" : "text-grey-700"
                    } ${tab.disabled ? "opacity-50" : "hover:text-primary"}`}
                  type="button"
                  role="tab"
                  aria-controls={tab.name}
                  disabled={tab.disabled}
                >
                  <p className="w-fit m-auto relative flex gap-1">
                    <span className={`${tab?.error ? "text-red" : ""}`}>
                      {tab.name}
                    </span>
                    {tab?.badgeCount > 0 ? (
                      <span className="min-w-4 h-4 w-fit p-1 rounded-full flex items-center justify-center absolute top-[-11px] right-[-10px] text-white text-xs bg-red">
                        {tab?.badgeCount}
                      </span>
                    ) : (
                      ""
                    )}
                    {/* {tab?.error && (
                      <Tooltip text={tab.error}>
                        <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                      </Tooltip>
                    )} */}
                  </p>
                </button>
              </li>
            )
        )}
      </ul>
    </div>
  );
};

export default Tab;
