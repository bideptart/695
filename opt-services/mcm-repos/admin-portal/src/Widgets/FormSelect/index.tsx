//@ts-nocheck
import {
  forwardRef,
  useState,
  FC,
  useImperativeHandle,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { createPortal } from "react-dom";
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
      /* A breathing margin, not a required surplus. This was 200, and line ~91
         read it as "there must be this much space below the menu as well as
         room for the menu itself" - so a 116px row-action menu demanded 316px
         of clear space below its button or it flipped upwards over the rows
         above it. Every action menu in a table below the halfway line did
         that. 8px is what the name was always meant to describe. */
      threshold = 8,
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
    const [menuStyle, setMenuStyle] = useState<React.CSSProperties | null>(null);
    const [hoveredOption, setHoveredOption] = useState(null);

    const toggleDropdown = (e: React.MouseEvent) => {
      e.stopPropagation();
      setIsOpen((prev) => !prev);
    };

    /* The panel is rendered into document.body and positioned in viewport
       coordinates rather than absolutely inside its trigger.
       
       It has to be. The trigger usually sits in a table cell, and the table
       wrapper is `overflow-auto` - which clips any absolutely positioned
       child that reaches past its edge, whatever its z-index. The old 200px
       flip threshold was hiding that: by throwing the menu upwards at the
       slightest excuse it kept it inside the wrapper. Lower the threshold
       without moving the panel out and the last row's menu is simply cut off
       instead. So both halves change together.
       
       Right edge and offset are preserved exactly as `absolute right-0 mt-1.5`
       drew them, so nothing about the panel's appearance moves. */
    const positionMenu = useCallback(() => {
      const panel = dropdownRef.current;
      const button = buttonRef.current;
      if (!panel || !button) return;

      const b = button.getBoundingClientRect();
      const panelHeight = panel.offsetHeight;
      const spaceBelow = window.innerHeight - b.bottom;
      const spaceAbove = b.top;
      const dropUp =
        spaceBelow < panelHeight + threshold &&
        spaceAbove > panelHeight + threshold;

      setIsDropUp(dropUp);
      setMenuStyle({
        position: "fixed",
        right: Math.max(8, window.innerWidth - b.right),
        ...(dropUp
          ? { bottom: window.innerHeight - b.top + 6 }
          : { top: b.bottom + 6 }),
        maxHeight: Math.min(
          240,
          Math.max(120, (dropUp ? spaceAbove : spaceBelow) - 16)
        ),
      });
    }, [threshold]);

    /* Measure after the panel exists but before the browser paints, so it is
       never seen in the wrong place. Until it is measured it stays hidden. */
    useLayoutEffect(() => {
      if (!isOpen) {
        setMenuStyle(null);
        return;
      }
      positionMenu();
    }, [isOpen, positionMenu]);

    useEffect(() => {
      if (!isOpen) {
        /* A search typed into one opening must not filter the next. */
        setSearch("");
        return;
      }
      const reposition = () => positionMenu();
      /* Escape closes the menu and hands focus back to the button that
         opened it, so the keyboard is not stranded in document.body. */
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        setIsOpen(false);
        buttonRef.current?.focus();
      };
      /* capture: true, so scrolling the table itself moves the menu with it */
      window.addEventListener("scroll", reposition, true);
      window.addEventListener("resize", reposition);
      document.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("scroll", reposition, true);
        window.removeEventListener("resize", reposition);
        document.removeEventListener("keydown", onKeyDown);
      };
    }, [isOpen, positionMenu]);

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

          {/* Dropdown options, rendered into document.body - see positionMenu */}
          {isOpen &&
            createPortal(
            <div
              ref={dropdownRef}
              style={{
                ...(menuStyle ?? { position: "fixed", top: 0, right: 0 }),
                /* hidden, not unmounted, until it has been measured: the
                   measurement needs a real box to measure. */
                visibility: menuStyle ? "visible" : "hidden",
              }}
              className={cn(
                /* z-[9998]: above every stacking context in the app (the next
                   highest is z-[99]) but below react-hot-toast at 9999, so a
                   menu never covers an error message. py-1 gives the items
                   room to breathe inside the panel rather than touching its
                   edges. */
                "z-[9998] min-w-[180px] w-max origin-top-right rounded-lg bg-white border border-grey-300 py-1 shadow-[0_12px_28px_rgba(16,24,40,0.16)] overflow-auto focus:outline-none overflow-y-auto",
                dropdownClasses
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
                        className="flex items-center whitespace-nowrap px-3.5 py-2 text-[13px] text-grey-900 bg-white hover:bg-grey-100 hover:text-primary gap-2.5 cursor-pointer transition-colors"
                        /* The panel lives in document.body, but React still
                           bubbles this click to the row that owns the button;
                           stop it here as the other branch already does. */
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOptionClick(option);
                        }}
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
                      ? "bg-grey-100 text-primary"
                      : isEmptyOption && !isOtherOptionHovered
                      ? "bg-grey-100 text-primary"
                      : "bg-white";

                    return (
                      <div
                        key={option.id || `empty-${index}`}
                        onMouseEnter={() => setHoveredOption(option.id)}
                        onMouseLeave={() => setHoveredOption(null)}
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOptionClick(option);
                        }}
                        /* px-3.5 is the fix for the action menus: this branch
                           had no horizontal padding at all, so "Login to
                           Dashboard" ran flush to both edges and collided with
                           whatever sat behind the panel. */
                        className={`flex items-center whitespace-nowrap px-3.5 py-2 text-[13px] text-grey-900 gap-2.5 cursor-pointer transition-colors ${hoverClass} ${optionExtraClasses}`}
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
            </div>,
            document.body
          )}
        </div>
      </div>
    );
  }
);

export default FormSelect;
