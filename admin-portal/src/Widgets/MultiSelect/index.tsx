//@ts-nocheck
import React, { useState, useEffect, useRef, useMemo } from "react";
import { IMultiOption, MultiSelectProps } from "../../types";
import { Chevron, DoneIcon, NoticeLine, XIcon } from "../../assets/Icons";
import Search from "../Search";
import Tooltip from "../Tooltip";

const MultiSelect: React.FC<MultiSelectProps> = ({
  label = "",
  error,
  options,
  value = [],
  isValueShown = false,
  onChange = () => { },
  isSearch = false,
  isSearchOnLabel = false,
  placeholder = "Select an option",
  disabled = false,
  ...rest
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedOptions, setSelectedOptions] = useState<IMultiOption[]>(value);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState("");



  useEffect(() => {
    if (JSON.stringify(selectedOptions) !== JSON.stringify(value)) {
      setSelectedOptions(value);
    }
  }, [value]);

  const handleSelect = (option: IMultiOption) => {
    if (option?.disabled) return;

    let updatedOptions;
    if (selectedOptions.some((item) => item.label === option.label)) {
      updatedOptions = selectedOptions.filter(
        (item) => item.label !== option.label
      );
    } else {
      updatedOptions = [...selectedOptions, option];
    }
    setSelectedOptions(updatedOptions);
    onChange(updatedOptions);
  };

  const handleRemove = () => {
    setSelectedOptions([]);
    onChange([]);
  };


  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const filteredOptions = useMemo(() => {
    if (!isSearch) return options;
    return options?.filter((item) =>
      item?.label?.toLowerCase()?.includes(search?.toLowerCase())
    );
  }, [search, options, isSearch]);


  return (
    <div className="flex flex-col gap-1.5 w-full" ref={dropdownRef}>
      <div className="flex items-center justify-between">
        {label && (
          <p className="flex items-center gap-1.5 text-grey-900 font-medium">
            {label}
          </p>
        )}
        {error && (
          <Tooltip text={error}>
            <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
          </Tooltip>
        )}
      </div>
      <div className="relative inline-block text-left">
        <div
          className={`${error
            ? "border-red-900 focus:border-red-900"
            : "border-grey-400 hover:border-primary"
            } min-w-28 flex justify-between items-center w-full bg-white border text-grey-700 hover:bg-white shadow-sm px-1 font-normal min-h-9 rounded-lg cursor-pointer`}
          onClick={() => setIsOpen(!isOpen)}
        >
          {/* One chip at most ("n options selected"), on one line: the box never scrolls inside a form that does. */}
          <div className="flex min-w-0 max-h-9 flex-nowrap gap-2 overflow-hidden">
            {selectedOptions.length > 0 ? (

              <div className="inline-flex min-w-0 items-center rounded-lg bg-grey-300 px-2 py-1 text-sm font-medium text-grey-900 ring-1 ring-inset ring-grey-300 gap-1 capitalize">
                <span className="flex min-w-0 items-center gap-1"><p className="truncate whitespace-nowrap">{selectedOptions.length} {selectedOptions?.length == 1 ? "option" : "options"} Selected</p>
                  <button
                    disabled={disabled}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemove();
                    }}
                    className="text-grey-500 hover:text-grey-500/80"
                  >
                    <XIcon className="w-4 h-4 text-red cursor-pointer" />
                  </button></span>
              </div>



            ) : (
              <p className="whitespace-nowrap pl-2">{placeholder}</p>
            )}
          </div>
          <Chevron className="w-5 h-5" />
        </div>


        {isOpen && (
          <div className="absolute mt-2 origin-top-right rounded-md bg-white shadow-lg focus:outline-none border border-primary max-h-64 overflow-y-auto z-[99] w-full">
            <div role="none">
              {isSearch && (
                <Search
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  extraClasses="m-3"
                />
              )}

              {selectedOptions.length > 0 && (
                <>
                  {selectedOptions.map((option) => (
                    <div
                      key={option.value}
                      className="flex items-center px-3 py-1 text-grey-900  gap-2 cursor-pointer"
                      onClick={() => handleSelect(option)}
                    >
                      <input
                        type="checkbox"
                        checked={true}
                        readOnly
                        className="w-4 h-4 accent-primary cursor-pointer"
                      />
                      <p>
                        {option.label} {isValueShown && `(${option.value})`}
                      </p>
                    </div>
                  ))}
                  <hr className="border-t border-grey-300 my-1" />
                </>
              )}

              {filteredOptions?.length > 0 ? (
                filteredOptions
                  .filter(
                    (option) =>
                      !selectedOptions.some((item) =>
                        isSearchOnLabel
                          ? item.label.toLowerCase() ===
                          option.label.toLowerCase()
                          : item.value === option.value
                      )
                  )
                  .map((option, index) => (
                    <div
                      key={index}
                      className="flex items-center px-3 py-1 text-grey-900 bg-white hover:bg-grey-300 hover:text-primary gap-2 cursor-pointer"
                      onClick={() => handleSelect(option)}
                    >
                      <input
                        type="checkbox"
                        checked={false}
                        readOnly
                        className="w-4 h-4 accent-primary cursor-pointer"
                      />
                      <p>
                        {option.label}
                        {isValueShown && `(${option.value})`}
                      </p>
                    </div>
                  ))
              ) : (
                <p className=" flex p-2 items-center text-grey-500">
                  No data found
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default MultiSelect;
