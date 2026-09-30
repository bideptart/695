import { ReactNode } from "react";

type button = "submit" | "reset" | "button";

export type CommonButtonProps = {
    submitText?: string;
    extraClass?: string;
    btnType: button;
    textColor?: string;
    extraClasses?: string;
    radius?: string;
    padding?: string;
    shadow?: string;
    bgColor?: string;
    hoverBgColor?: string;
    border?: string;
    weight?: string;
    onClick?: () => void;
    isIcon?: boolean;
    Icon?: ReactNode;
    disabled?: boolean;
    contentClasses?: string;
    isPending?:boolean
  };