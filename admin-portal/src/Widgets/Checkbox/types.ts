import { ReactNode } from "react";

export interface CheckboxProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  mainClasses?: string;
  labelClass?: string;
  checkboxClasses?: string;
  itemsAlign?: string;
  labelIcon?: ReactNode;
}
