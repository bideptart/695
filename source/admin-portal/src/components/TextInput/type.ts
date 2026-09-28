import { InputHTMLAttributes, ReactNode } from "react";

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  placeholder?: string | undefined;
  label?: string;
  error?: unknown;
  extraClasses?: string;
  height?: string;
  Icon?: ReactNode;
  radiusStyle?: string;
  inputClass?: string;
  inputClasses?: string;
  labelClass?: string;
  IconPosition?: string;
  mainClasses?: string;
  direction?: string;
  labelClasses?: string;
  padding?: string;
  labelweight?: string;
  border?: string;
  radius?: string;
  focusBorder?: string;
  hoverBorder?: string;
  placeholderColor?: string;
  inputWidth?: string;
  containerWidth?: string;
  labelExtraClasses?: string;
  labelIcon?: ReactNode;
  IconContainer?: ReactNode;
  bgClass?: ReactNode;
  shadow?: ReactNode;
  textSize?: ReactNode;
  inputmode?: "numeric";
  value?: string;
  maxLengthToValidate?: number;
  type?: "number" | "text";
  multiline?:boolean
}
