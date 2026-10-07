import { forwardRef } from "react";
import { CommonButtonProps } from "./type";
import { cn } from "../../utils";
import Spinner from "../Spinner";

const CommonButton = forwardRef<HTMLButtonElement, CommonButtonProps>(
  (
    {
      submitText,
      extraClasses = "",
      btnType = "button",
      textColor = "text-white",
      radius = "rounded-lg",
      bgColor = "bg-primary",
      hoverBgColor = "hover:bg-primary/90",
      shadow = "shadow-md",
      padding = "px-3 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5",
      border = "border-primary",
      weight = "font-semibold",
      contentClasses = "",
      isIcon = false,
      onClick = () => {},
      Icon,
      isPending = false,
      ...rest
    },
    ref
  ) => {
    return isPending ? (
      <button
        className={cn(
          "shadow-secondary/5 border outline-none",
          hoverBgColor,
          extraClasses,
          radius,
          shadow,
          padding,
          border,
          weight
        )}
      >
        {/* <span className="loading loading-bars loading-lg"></span> */}
        <Spinner size={4} border={2}/>
      </button>
    ) : (
      <button
        {...rest}
        ref={ref}
        type={btnType}
        className={`${textColor} shadow-secondary/5 border outline-none ${bgColor} ${hoverBgColor} ${extraClasses} ${radius} ${shadow} ${padding} ${border} ${weight}`}
        onClick={onClick}
      >
        <p
          className={`flex items-center justify-center gap-2 ${contentClasses}`}
        >
          {isIcon && Icon ? (
            <>
              {submitText && <span>{submitText}</span>}
              {Icon}
            </>
          ) : (
            submitText
          )}
        </p>
      </button>
    );
  }
);

export default CommonButton;
