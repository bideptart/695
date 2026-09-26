import { forwardRef, FC } from "react";
import { CheckboxProps } from "./types";

const Checkbox: FC<CheckboxProps> = forwardRef<HTMLInputElement, CheckboxProps>(
  (
    {
      label,
      labelIcon = null,
      name,
      error,
      mainClasses = "",
      labelClass = "",
      checkboxClasses = "",
      itemsAlign = "items-center",
      ...rest
    },
    ref
  ) => {
    return (
      <label
        className={`flex gap-1.5 cursor-pointer ${mainClasses} ${itemsAlign}`}
      >
        <input
          type="checkbox"
          ref={ref}
          name={name}
          className={`bg-white border-grey-400 focus:border-primary focus:ring-white checked:bg-primary checked:hover:bg-primary checked:focus:bg-primary rounded ${checkboxClasses}`}
          {...rest}
        />
        {label && (
          <p
            className={`flex items-center gap-1.5 text-grey-900 font-medium ${labelClass}`}
          >
            {error ? error : label}
            {labelIcon && labelIcon}
          </p>
        )}
      </label>
    );
  }
);

Checkbox.displayName = "Checkbox";

export default Checkbox;