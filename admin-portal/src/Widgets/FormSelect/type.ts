import { ReactNode } from "react";

interface IOption {
    id: string | number;
    name?: string | number;
    value: string | number;
  }
  
export interface FormSelectProps {
    placeholder?: string;
    label?: string;
    error?: string;
    extraClasses?: string;
    options?: IOption[];
    className?: string;
    mainClasses?: string;
    focus?: string;
    optionsClass?: string;
    direction?: string;
    menuClasses?: string;
    btnClasses?: string;
    dropdownClasses?: string;
    labelTextColor?: string;
    labelClasses?: string;
    btnBgColor?: string;
    iconClasses?: string;
    padding?: string;
    btnText?: string;
    icon?: ReactNode;
    value?: any;
    onSelect?: (value: string) => void;
    isSearch?: boolean;
    optionTextColor?: string;
    searchClasses?: string;
    labelIcon?: ReactNode;
    isActionDropdown?: boolean;
    btnMinWidth?: string;
    btnTextSize?: string;
    btnWidth?: string;
    btnTextColor?: string;
    optionClasses?: string;
    bgClasses?: string;
    threshold?: number;
    onSelectRow?: (option: any) => void;
  }