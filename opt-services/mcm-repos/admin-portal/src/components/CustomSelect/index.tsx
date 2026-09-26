//@ts-nocheck
import { useEffect, useRef, useState } from "react";
import { Chevron, CloseIcon, NoticeLine, SearchLine } from "../../assets/Icons";
import Tooltip from "../Tooltip";


const CustomSelect = ({
  label = "",
  onChange = (value?: any) => { },
  value = null,
  placeholder = "Select",
  options = [],
  isSearch = false,
  threshold = 200,
  error = null,
  selectWidth = "w-full",
  optionsWidth = "",
  mainWidth = "w-full",
  btnMinWidth = "min-w-28",
  radius = "rounded-lg",
  hoverBorder = "hover:border-primary",
  hoverBg = "hover:bg-white",
  border = "",
  extraClasses = "",
  positionClasses = "",
  padding = "px-3 py-1.5 sm:py-1.5 md:py-1.5 lg:py-1.5 xl:py-2 min-[1600px]:py-2",
  mainDirection = "flex-col",
  widthClasses = "w-full",
  labelExtraClasses = "",
  labelWidth = "",
  isAudio = false,
  selectKey = "value",
  tooltipClass = "",
  disabled = false,
  hideCloseIcon = false,
  showErrorBg = null,
  ...rest
} = {}) => {
  const [selectedOption, setSelectedOption] = useState(null);
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownDirection, setDropdownDirection] = useState("bottom");
  const buttonRef = useRef(null);




  useEffect(() => {
    const findObj = options?.find(
      (option) => option?.[selectKey] === value?.value
    );


    if (findObj && Object.keys(findObj)?.length) {


      setSelectedOption(findObj);
    } else {
      setSelectedOption(null);
    }
  }, [options, value]);

  useEffect(() => {
    if (isOpen && buttonRef.current) {
      const buttonRect = buttonRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;

      if (buttonRect.bottom + threshold > viewportHeight) {
        setDropdownDirection("top");
      } else {
        setDropdownDirection("bottom");
      }
    }
  }, [isOpen]);

  const handleClearSelection = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedOption(null);
    if (onChange) {
      onChange(null);
    }
  };

  return (
    <div className={`flex gap-1.5 relative ${mainWidth} ${mainDirection}`}>
      {label && (
        <div
          className={`flex items-center ${labelExtraClasses} ${label ? "justify-between" : "justify-end"
            }`}
        >
          {label && (
            <p className={`font-medium text-grey-900 ${labelWidth}`}>{label}</p>
          )}
          {error && (
            <Tooltip text={error}>
              <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
            </Tooltip>
          )}
        </div>
      )}

      <div className={`relative inline-block text-left ${positionClasses}`}>
        <div
          className={`flex justify-between items-center gap-2 ${widthClasses}`}
        >
          <>
            <button
              ref={buttonRef}
              disabled={disabled}
              onClick={(e) => {
                e.stopPropagation();
                setIsOpen((prev) => !prev);
              }}
              type="button"
              className={`${error || showErrorBg
                ? "border-red-900"
                : "border-gray-400  focus-visible:border-primary"
                } shadow-secondary/5 border border-grey-400 flex items-center gap-2 justify-between  font-normal outline-none text-gray-800 shadow-sm ${selectWidth} ${btnMinWidth} ${radius} ${hoverBorder} ${hoverBg} ${border} ${extraClasses} ${padding}`}
            >
              <div className="flex items-center gap-2 truncate">
                {selectedOption?.icon || value?.icon}
                <p className="whitespace-nowrap truncate">
                  {selectedOption
                    ? selectedOption?.label
                    : value?.label || placeholder}
                </p>
              </div>
              <div className="flex items-center">
                {selectedOption && !hideCloseIcon && (
                  <div onClick={handleClearSelection}>
                    <CloseIcon className="w-[16px] h-2 text-red cursor-pointer" />
                  </div>
                )}
                <Chevron />
              </div>
            </button>
            {isOpen && (
              <DropdownMenu
                {...{ options, onChange, setIsOpen, isSearch, selectWidth, selectedOption, optionsWidth }}
                dropdownDirection={dropdownDirection}
              />
            )}
          </>
        </div>
      </div>
    </div>
  );
};

export default CustomSelect;

const DropdownMenu = ({
  options,
  onChange,
  setIsOpen,
  isSearch,
  dropdownDirection,
  selectWidth = "w-full",
  selectedOption,
  optionsWidth
}) => {
  const [search, setSearch] = useState("");
  const searchInputRef = useRef(null);
  const dropdownRef = useRef(null);

  const handleClickOutside = (event) => {
    if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
      setIsOpen(false);
    }
  };

  useEffect(() => {
    if (isSearch) {
      searchInputRef.current.focus();
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const filteredOptions = options?.filter((option) =>
    isSearch
      ? option?.label?.toLowerCase()?.startsWith(search?.toLowerCase())
      : true
  );

  return (
    <span
      ref={dropdownRef}
      className={`absolute mt-2 ${optionsWidth} origin-top-right rounded-md bg-white shadow-lg focus:outline-none border border-primary max-h-40 overflow-y-auto z-[99] ${dropdownDirection === "top" ? "bottom-full mb-2" : "top-full mt-2"
        } ${selectWidth}`}
      role="menu"
      aria-orientation="vertical"
      aria-labelledby="menu-button"
    >
      <div
        role="menu"
        aria-orientation="vertical"
        aria-labelledby="menu-button"

      >
        {isSearch && (
          <label className="relative flex items-center m-3">
            <span className="sr-only">Search</span>
            <span className="absolute inset-y-0 flex items-center text-grey-700 left-0 pl-2">
              <SearchLine />
            </span>
            <input
              ref={searchInputRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 py-1 sm:py-1 md:py-1 lg:py-1 xl:py-1.5 min-[1600px]:py-1.5 bg-white border focus:outline-hidden border-grey-400 hover:border-primary focus:border-primary rounded-lg shadow-secondary/[5%] focus:shadow-secondary/[5%] shadow-sm text-secondary focus:ring-grey/[10%] text-sm w-full placeholder:text-grey-700"
              placeholder="Search"
            />
          </label>
        )}

        {filteredOptions?.length === 0 ? (
          <p className="px-3 py-2 text-grey-700 text-center">
            No options found
          </p>
        ) : (
          filteredOptions?.reduce((acc, option, i) => {
            const cb = option?.cb || (() => { });
            if (option?.label === "Date Range") {
              acc.push(
                <p
                  key="custom-label"
                  className="px-3 py-1 text-grey-800 font-bold"
                >
                  Custom
                </p>
              );
            }

            acc.push(
              <div
                key={`${option?.label}-${i}`}
                onClick={() => {
                  if (!option?.isDisabled) {
                    onChange(option);
                    setIsOpen(false);
                  }
                }}
                className={`flex items-center px-3 py-1 text-grey-900 gap-3 first:rounded-tl-md first:rounded-tr-md last:rounded-bl-md last:rounded-br-md
                ${option?.isDisabled
                    ? "bg-grey text-grey-800 cursor-not-allowed"
                    : option?.value === selectedOption?.value
                      ? "bg-blue-500 text-[#009FC9] cursor-pointer"
                      : "bg-white hover:bg-blue-500 hover:text-[#009FC9] cursor-pointer"
                  }`}

                role="menuitem"
              >
                {option?.icon && <span>{option?.icon}</span>}
                <p
                  className={`w-full flex gap-2 ${option?.label === "Date Range" ||
                    option?.label === "Date/Time"
                    ? "pl-4"
                    : ""
                    }`}
                  onClick={() => cb()}
                >
                  {option.label}{option?.iso_code ? ` (${option?.iso_code})` : ""}
                </p>
              </div>
            );

            return acc;
          }, [])
        )}
      </div>
    </span>
  );
};
