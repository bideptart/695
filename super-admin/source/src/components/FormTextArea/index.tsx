import { forwardRef } from "react";
import { FormTextareaProps } from "./type";
import Tooltip from "@/Widgets/Tooltip";
import { NoticeLine } from "@/assets/Icons";

const FormTextarea = forwardRef<HTMLTextAreaElement, FormTextareaProps>(
  (
    {
      placeholder,
      label = "",
      error,
      extraClasses = "",
      textColor = "text-secondary",
      shadow = "shadow-sm",
      showLength = 0,
      rows = 2,
      maxLength = 250,
      isMaxLength = true,
      fieldValue = "",
      resize = "resize-none",
      width = "full",
      ...rest
    },
    ref
  ) => {
    return (
      <>
        <div className="flex flex-col gap-1.5">
          <div
            className={`flex items-center ${
              label ? "justify-between" : "justify-end"
            }`}
          >
            {label && (
              <p className={`flex items-center gap-1.5 text-grey-900`}>
                {label}
                {/* {labelIcon && labelIcon} */}
              </p>
            )}
            {error && (
              <Tooltip text={error}>
                <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
              </Tooltip>
            )}
          </div>
          <textarea
            {...rest}
            ref={ref}
            placeholder={placeholder}
            className={`w-${width} border border-grey-400 hover:border-primary focus:border-primary rounded-lg bg-white text-base placeholder:text-grey-700 shadow-secondary/5 focus:shadow-secondary/5 focus:ring-white ${textColor} ${shadow} ${extraClasses} ${resize} ${
              error
                ? "border-red-900 focus:border-red-900  focus:ring-0"
                : "border-grey-400 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5"
            }`}
            // {...(isMaxLength ? { maxLength } : {})}
            rows={rows || undefined}
          />
        </div>
        {/* {isMaxLength && (
          <small className="text-gray-500 w-full pt-1 flex justify-end text-xs">
            {`${showLength}/${maxLength}`}
          </small>
        )} */}
      </>
    );
  }
);

export default FormTextarea;
