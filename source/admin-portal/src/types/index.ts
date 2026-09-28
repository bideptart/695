export interface RadioInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  mainClasses?: string;
  labelClasses?: string;
  labelTextColor?: string;
  mainAlignClass?: string;
  margin?: string;
  onChange?: (value: any) => void;
}

export interface IMultiOption {
  region?: any;
  label?: string;
  avatar?: string;
  name?: string;
  value?: string;
  iso_code?: string;
  prefix?: string;
  disabled?: boolean;
}

export interface MultiSelectProps {
  label?: string;
  error?: string;
  options: IMultiOption[];
  onChange?: (selected: IMultiOption[]) => void;
  placeholder?: string;
  isSearchOnLabel?: boolean;
  isSearch?: boolean;
  isValueShown?: boolean;
  value?: IMultiOption[];
  disabled?: boolean;
  selectedOptions?: IMultiOption[];

}

export interface PhoneNumberInputProps {
  label?: string | null;
  error?: string | null;
  extraClasses?: string;
  country?: string;
  onCountryChange?: (country: {
    name: string;
    countryCode: string;
    dialCode: string;
  }) => void;
  tooltipClass?: string;
  onChange?: (value: string) => void;
  [key: string]: any;
}
