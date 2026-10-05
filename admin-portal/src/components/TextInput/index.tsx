//@ts-nocheck
import React, { forwardRef, FC } from "react";
import { TextInputProps } from "./type";
import Tooltip from "@/components/Tooltip";
import { NoticeLine } from "@/assets/Icons";

const TextInput: FC<TextInputProps> = forwardRef<
  HTMLInputElement | HTMLTextAreaElement,
  TextInputProps
>(
  (
    {
      placeholder,
      label,
      error,
      extraClasses = "",
      mainClasses = "w-full",
      labelClass = "",
      direction = "flex-col",
      IconPosition = "left-0 inset-y-0 pl-2",
      inputClass = "text-grey-700 placeholder:text-grey-700",
      inputClasses = "",
      bgClass = "bg-white",
      labelClasses = "",
      IconContainer = "",
      shadow = "shadow-sm",
      padding = "xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5",
      labelweight = "font-medium",
      textSize = "text-sm",
      border = "",
      radius = "rounded-lg",
      focusBorder = "focus:border-primary",
      hoverBorder = "hover:border-primary",
      containerWidth = "w-full",
      labelExtraClasses = "",
      Icon = null,
      type = "text",
      labelIcon = null,
      maxLengthToValidate = 10,
      onClick,
      onChange,
      value,
      multiline = false,
      rows = 4,
      ...rest
    },
    ref
  ) => {
    const isClearableV = false;

    // Common input styles
    const inputStyles = `w-full border normal-case ${
      error
        ? "border-red-900 focus:border-red-900 focus:ring-0"
        : "border-grey-400 focus:shadow-secondary/5 focus:ring-white shadow-secondary/5"
    } disabled:bg-grey-300 disabled:text-slate-500 disabled:border-grey-300 disabled:shadow-none ${inputClass} ${inputClasses} ${bgClass} ${shadow} ${textSize} ${border} ${hoverBorder} ${radius} ${focusBorder} px-3 ${
      Icon && !isClearableV && !IconPosition ? "pl-9" : ""
    } ${extraClasses} ${padding}`;

    // Handle input events for both input and textarea
    const handleInput = (
      e: React.FormEvent<HTMLInputElement | HTMLTextAreaElement>
    ) => {
      const input = e.target as HTMLInputElement | HTMLTextAreaElement;
      
      // Trim leading/trailing whitespace
      if (/^\s+$/.test(input.value)) {
        input.value = input.value.trim();
      }
      
      // For number inputs, allow decimal points
      if (!multiline && type === "number" && input instanceof HTMLInputElement) {
        // Replace any non-numeric characters except decimal point and minus sign
        input.value = input.value.replace(/[^0-9.-]/g, '');
        
        // Ensure only one decimal point
        const parts = input.value.split('.');
        if (parts.length > 2) {
          input.value = parts[0] + '.' + parts.slice(1).join('');
        }
        
        // Ensure minus sign is only at the beginning
        if (input.value.includes('-') && !input.value.startsWith('-')) {
          input.value = input.value.replace(/-/g, '');
        }
        
        // Limit whole number part (before decimal) to maxLengthToValidate
        const decimalIndex = input.value.indexOf('.');
        if (decimalIndex === -1) {
          // No decimal point, limit the whole string
          if (input.value.length > maxLengthToValidate) {
            input.value = input.value.slice(0, maxLengthToValidate);
          }
        } else {
          // Has decimal point, limit only the whole number part
          const wholePart = input.value.substring(0, decimalIndex);
          const decimalPart = input.value.substring(decimalIndex + 1);
          
          if (wholePart.length > maxLengthToValidate) {
            input.value = wholePart.slice(0, maxLengthToValidate) + '.' + decimalPart;
          }
        }
      }
    };

    // Handle keydown to prevent non-numeric characters
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (type === "number") {
        // Allow: backspace, delete, tab, escape, enter, decimal point, minus
        if ([46, 8, 9, 27, 13, 110, 190, 189].includes(e.keyCode)) {
          // Allow decimal point and minus
          if (e.keyCode === 190 || e.keyCode === 110) {
            // Check if decimal point already exists
            const input = e.target as HTMLInputElement;
            if (input.value.includes('.')) {
              e.preventDefault();
            }
            return;
          }
          // Allow minus only at the beginning
          if (e.keyCode === 189) {
            const input = e.target as HTMLInputElement;
            if (input.selectionStart !== 0 || input.value.includes('-')) {
              e.preventDefault();
            }
            return;
          }
          return;
        }
        
        // Ensure that it is a number and stop the keypress if not
        if ((e.shiftKey || (e.keyCode < 48 || e.keyCode > 57)) && (e.keyCode < 96 || e.keyCode > 105)) {
          e.preventDefault();
        }
      }
    };

    return (
      <div className={`flex gap-1.5 ${mainClasses} ${direction}`}>
        {label && (
          <div
            className={`flex items-center ${labelExtraClasses} ${
              label ? "justify-between" : "justify-end"
            }`}
          >
            {label && (
              <p
                className={`flex items-center gap-1.5 text-grey-900 ${labelClasses} ${labelweight}`}
              >
                {label}
                {labelIcon && labelIcon}
              </p>
            )}
            {error && (
              <Tooltip text={error}>
                <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
              </Tooltip>
            )}
          </div>
        )}

        <div className={`relative ${IconContainer} ${containerWidth}`}>
          {Icon && (
            <span
              onClick={onClick}
              className={`absolute ${IconPosition} cursor-pointer text-grey-500 flex items-center`}
            >
              {Icon}
            </span>
          )}
          
          {multiline ? (
            // Textarea component
            <textarea
              {...rest}
              ref={ref as React.Ref<HTMLTextAreaElement>}
              placeholder={placeholder}
              value={value}
              rows={rows}
              onInput={handleInput}
              className={`${inputStyles} resize-y min-h-[80px]`}
              onChange={onChange}
              disabled={rest.disabled}
            />
          ) : (
            // Regular input component - Use type="text" with pattern for better control
            <input
              {...rest}
              ref={ref as React.Ref<HTMLInputElement>}
              type={type === "number" ? "text" : type} // Use text type for better control
              inputMode={type === "number" ? "decimal" : undefined}
              /* The hyphen escaped: the browser checks a pattern with the v flag, where a bare "-" in a class is an invalid expression (a console error). */
              pattern={type === "number" ? "[0-9.\\-]*" : undefined}
              placeholder={placeholder}
              value={value}
              onInput={handleInput}
              onKeyDown={handleKeyDown}
              className={inputStyles}
              onChange={onChange}
              disabled={rest.disabled}
            />
          )}
        </div>
      </div>
    );
  }
);

export default TextInput;