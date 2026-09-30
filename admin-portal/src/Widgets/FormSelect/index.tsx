//@ts-nocheck
import {
  forwardRef,
  useState,
  FC,
  useImperativeHandle,
  useEffect,
  useMemo,
  useRef,
} from "react";
import { FormSelectProps } from "./type";
import { cn } from "@/utils";
import Search from "@/Widgets/Search";
``;
import { Chevron } from "@/assets/Icons";

const FormSelect: FC<FormSelectProps> = forwardRef<
  HTMLDivElement,
  FormSelectProps
>(
  (
    {
      placeholder = "Select",
      label,
      error,
      extraClasses = "",
      options = [],
      optionsClass = "",
      className = "w-full",
      mainClasses = "",
      direction = "flex-col",
      labelTextColor = "text-grey-900",
      menuClasses = "",
      btnClasses = "hover:bg-white shadow-sm",
      bgClasses = "bg-white",
      dropdownClasses = "border border-primary",
      labelClasses = "",
      iconClasses = "",
      btnMinWidth = "min-w-28",
      focus = "focus:border-primary",
      padding = "px-3 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5",
      optionTextColor = "text-black",
      searchClasses = "m-3",
      btnTextSize = "text-sm",
      btnWidth = "w-full",
      btnTextColor = "text-grey-800",
      dropDownExtraClasses = "",
      optionClasses = "",
      optionExtraClasses = "px-3",
      value,
      onSelect,
      onSelectRow = () => {},
      icon = null,
      labelIcon = null,
      btnText = "",
      isSearch = false,
      threshold = 200,
      isActionDropdown = false,
      rowData = null,
      disabled = false,
      initialValue = null,
      ...rest
    },
    ref
  ) => {
    const [isOpen, setIsOpen] = useState(false);
    const [selectedOption, setSelectedOption] = useState<string>(placeholder);
    const [search, setSearch] = useState("");
    const dropdownRef = useRef<HTMLDivElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const [showDropDown, setIsDropUp] = useState(false);
    const [hoveredOption, setHoveredOption] = useState(null);

    const toggleDropdown = (e: React.MouseEvent) => {
      e.stopPropagation();
      setIsOpen((prev) => !prev);

      if (!isOpen) {
        setTimeout(() => {
          const dropdown = dropdownRef.current;
          const button = buttonRef.current;

          if (dropdown && button) {
            const dropdownRect = dropdown.getBoundingClientRect();
            const buttonRect = button.getBoundingClientRect();
            const viewportHeight = window.innerHeight;
            const dropdownBottom = dropdownRect.bottom;
            const availableSpaceBelow = viewportHeight - buttonRect.bottom;
            const availableSpaceAbove = buttonRect.top;

            if (availableSpaceBelow < dropdownRect.height + threshold) {
              setIsDropUp(availableSpaceAbove > dropdownRect.height);
            } else {
              setIsDropUp(false);
            }
          }
        }, 0);
      }
    };

    const handleOptionClick = (option: IOption) => {
      if (isActionDropdown) {
        if (option?.cb) {
          option.cb(rowData);
        }
        if (!option?.stopPropagate) {
          setIsOpen(false);
        }
      } else {
        setSelectedOption(option.name);
        if (onSelect) {
          onSelect(option.value);
          setIsOpen(false);
        }
        if (onSelectRow) {
          onSelectRow(option);
          setIsOpen(false);
        }
      }
    };

    useEffect(() => {
      if (!initialValue) {
        setSelectedOption(value || placeholder);
      } else {
        const findObj = options?.find(
          (item) => item?.value?.toLowerCase() === initialValue?.toLowerCase()
        );
        setSelectedOption(findObj?.name || placeholder);
      }
    }, [value, initialValue]);

    useImperativeHandle(ref, () => ({
      resetField: () => {
        setSelectedOption(placeholder);
      },
    }));

    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    useEffect(() => {
      document.addEventListener("mousedown", handleClickOutside);
      return () => {
        document.removeEventListener("mousedown", handleClickOutside);
      };
    }, []);

    const filteredOptions = useMemo(() => {
      if (!isSearch) return options;
      return options?.filter((item) =>
        item?.name?.toLowerCase()?.startsWith(search?.toLowerCase())
      );
    }, [search, options, isSearch]);

    const handleClearSelection = (e: React.MouseEvent) => {
      e.stopPropagation();
      setSelectedOption(placeholder);
      if (onSelect) {
        onSelect("");
      }
    };

    return (
      <div className={`flex gap-1.5 ${mainClasses} ${direction}`}>
        {label && (
          <div
            className={`flex items-center ${
              label ? "justify-between" : "justify-end"
            }`}
          >
            {label && <p className={`font-medium text-grey-900`}>{label}</p>}
            {/* {error && (
                <Tooltip text={error}>
                  <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                </Tooltip>
              )} */}
          </div>
        )}

        <div className="relative inline-block text-left">
          <button
            className={cn(
              error
                ? "border-red-900"
                : "border-grey-400 hover:border-primary focus-visible:border-primary",
              btnClasses,
              padding,
              btnWidth,
              btnTextColor,
              btnMinWidth,
              extraClasses,
              bgClasses
            )}
            ref={buttonRef}
            disabled={disabled}
            onClick={toggleDropdown}
            type="button"
          >
            {isActionDropdown ? (
              <>
                {btnText && (
                  <p className={`${optionTextColor} ${btnTextSize}`}>
                    {btnText}
                  </p>
                )}
                {btnText && icon && <span className="ml-2">{icon}</span>}
                {!btnText && icon && (
                  <span className={`${iconClasses}`}>{icon}</span>
                )}
              </>
            ) : (
              <>
                <p className={`${optionTextColor} ${btnTextSize}`}>
                  {selectedOption}
                </p>
                <div className="flex">
                  {/* {selectedOption !== placeholder && (
                      <div onClick={handleClearSelection}>
                        <CloseIcon className="w-5 h-5 text-red cursor-pointer" />
                      </div>
                    )} */}
                  <Chevron className={`w-5 h-5 ${iconClasses}`} />
                </div>
              </>
            )}
          </button>

          {/* Dropdown options */}
          {isOpen && (
            <div
              ref={dropdownRef}
              className={cn(
                "absolute right-0 z-10 mt-2 min-w-full w-max origin-top-right rounded-md bg-white border border-primary shadow-lg max-h-60 overflow-auto focus:outline-none overflow-y-auto",
                dropdownClasses,
                showDropDown ? "bottom-full mb-2" : ""
              )}
              role="menu"
              aria-orientation="vertical"
              aria-labelledby="menu-button"
            >
              <div
                role="menu"
                aria-orientation="vertical"
                aria-labelledby="menu-button"
                className={`${dropDownExtraClasses}`}
              >
                {isSearch && (
                  <Search
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    extraClasses={`${searchClasses}`}
                  />
                )}
                {isSearch ? (
                  filteredOptions.length > 0 ? (
                    filteredOptions.map((option) => (
                      <div
                        key={`${option?.id}-${option?.name}`}
                        className="flex items-center px-3 xxl:py-1 xl:py-1 lg:py-1 md:py-1 sm:py-1 xs:py-1 text-grey-900 bg-white hover:bg-grey-300 hover:text-primary gap-2 cursor-pointer first:rounded-tl-md first:rounded-tr-md last:rounded-bl-md last:rounded-br-md"
                        onClick={() => handleOptionClick(option)}
                        role="menuitem"
                      >
                        <p className={`${optionClasses}`}>{option?.name}</p>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center px-3 py-2 text-grey-700">
                      <p>No option found</p>
                    </div>
                  )
                ) : options.length > 0 ? (
                  options.map(({ access = true, ...option }, index) => {
                    if (!access) return;
                    const isEmptyOption = !option?.id;
                    const isHovered = hoveredOption === option.id;
                    const isOtherOptionHovered =
                      hoveredOption && hoveredOption !== option.id;

                    const hoverClass = isHovered
                      ? "bg-grey-300 text-primary"
                      : isEmptyOption && !isOtherOptionHovered
                      ? "bg-grey-300 text-primary"
                      : "bg-white";

                    return (
                      <div
                        key={option.id || `empty-${index}`}
                        onMouseEnter={() => setHoveredOption(option.id)}
                        onMouseLeave={() => setHoveredOption(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOptionClick(option);
                        }}
                        className={`flex items-center xxl:py-1.5 xl:py-1.5 lg:py-1 md:py-1 sm:py-1 xs:py-1 text-grey-900 gap-2 cursor-pointer first:rounded-tl-md first:rounded-tr-md last:rounded-bl-md last:rounded-br-md ${hoverClass} ${optionExtraClasses}`}
                      >
                        {option.icon && <>{option?.icon}</>}
                        <p className={`${optionClasses}`}>{option.name}</p>
                      </div>
                    );
                  })
                ) : (
                  <div className="flex items-center px-3 py-2 text-grey-700">
                    <p>No option found</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);

export default FormSelect;
