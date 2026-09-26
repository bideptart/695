export interface FormTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  placeholder?: string;
  label?: string;
  error?: string;
  extraClasses?: string;
  textColor?: string;
  shadow?: string;
  showLength?: number;
  rows?: number;
  maxLength?: number;
  isMaxLength?: boolean;
  fieldValue?: string;
  width?: string;
  resize?: string;
}
