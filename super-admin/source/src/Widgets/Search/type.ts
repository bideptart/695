import React from "react";

export interface SearchInputProps {
    placeholder?: string;
    onChange?: React.ChangeEventHandler<HTMLInputElement>;
    value?: string;
    iconPosition?: "left" | "right";
    extraClasses?: string;
    inputClasses?: string;
    iconClasses?: string;
    padding?: string;
    error?:string
    label?:string
    mainClasses?:string
    tooltipPosition?:string
  }