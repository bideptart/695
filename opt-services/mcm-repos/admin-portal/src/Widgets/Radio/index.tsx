import { forwardRef, FC } from "react";
import { RadioInputProps } from "../../types";

const Radio: FC<RadioInputProps> = forwardRef<
  HTMLInputElement,
  RadioInputProps
>(
  (
    {
      label,
      error,
      mainClasses = "",
      labelClasses = "",
      labelTextColor = "text-grey-900",
      mainAlignClass = "items-center",
      margin = "m-0",
      ...rest
    },
    ref
  ) => {
    return (
      <label
        className={`flex gap-1.5 cursor-pointer ${mainClasses} ${mainAlignClass}`}
      >
        <input
          type="radio"
          ref={ref}
          className={`bg-white border-primary focus:primary focus:ring-white focus:ring-0 checked:bg-primary checked:hover:bg-primary checked:focus:bg-primary rounded-full ${margin}`}
          {...rest}
        />
        {label && (
          <p className={`font-medium ${labelClasses} ${labelTextColor}`}>
            {error ? error : label}
          </p>
        )}
      </label>
    );
  }
);

Radio.displayName = "Radio";

export default Radio;
