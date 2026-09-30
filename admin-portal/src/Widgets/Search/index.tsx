import { FC } from "react";
import { SearchInputProps } from "@/Widgets/Search/type";
import { NoticeLine, SearchLine } from "@/assets/Icons";
import Tooltip from "@/components/Tooltip";

const Search: FC<SearchInputProps> = ({
  placeholder = "Search",
  onChange,
  value,
  error,
  label,
  iconPosition,
  extraClasses,
  inputClasses,
  iconClasses,
  mainClasses="",
  padding = "pl-9",
  tooltipPosition,
  ...rest
}) => (
  <div className={`flex flex-col gap-2 ${mainClasses}`}>
    {label && (
      <div
        className={`flex items-center ${
          label ? "justify-between" : "justify-end"
        }`}
      >
        {label && (
          <p className={`flex items-center gap-1.5 text-grey-900 font-medium`}>
            {label}
          </p>
        )}
        {error && (
          <Tooltip text={error} tooltipPosition={tooltipPosition}>
            <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
          </Tooltip>
        )}
      </div>
    )}
    <label className={`relative flex items-center ${extraClasses}`}>
      <span className="sr-only">{placeholder}</span>
      <span
        className={`absolute inset-y-0 flex items-center text-grey-700 ${iconClasses} ${
          iconPosition === "right" ? "right-0 pr-2" : "left-0 pl-2"
        }`}
      >
        <SearchLine />
      </span>
      <input
        className={` ${
          error
            ? "border-red-900 focus:border-red-900  focus:ring-0"
            : "border-grey-400 hover:border-primary focus:shadow-secondary/5 shadow-secondary/5"
        } xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5 bg-white border rounded-lg shadow-secondary/5 shadow-sm text-secondary focus:ring-grey/10 focus:border-[#009FC9] text-sm w-full placeholder:text-grey-700 ${inputClasses} ${padding}`}
        placeholder={placeholder}
        type="text"
        name="search"
        onChange={onChange}
        value={value}
        {...rest}
      />
    </label>
  </div>
);

export default Search;
