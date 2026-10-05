import { CSSProperties, useEffect } from "react";
import PhoneInput, { CountryData } from "react-phone-input-2";
import { NoticeLine } from "../../assets/Icons";
import Tooltip from "../Tooltip";
import { PhoneNumberInputProps } from "../../types";

const PhoneNumberInput = ({
  label = null,
  error = null,
  showErrorBg = null,
  extraClasses = "",
  country = "us",
  onCountryChange,
  ...rest
}: PhoneNumberInputProps) => {
  const isError = error || showErrorBg;

  useEffect(() => {
    const applyStyles = (
      elements: HTMLCollectionOf<Element>,
      styles: CSSProperties
    ) => {
      Array.from(elements).forEach((element) => {
        if (element instanceof HTMLElement) {
          Object.assign(element.style, styles);
        }
      });
    };
    const flagElements = document.getElementsByClassName("flag-dropdown");
    const selectedFlag = document.getElementsByClassName("selected-flag");
    const countryList = document.getElementsByClassName("country-list");

    applyStyles(flagElements, {
      borderRadius: "8px 0 0 8px",
      height: "95%",
      marginTop: "1px",
      marginLeft: "1px",
      border: "none",
    });
    applyStyles(countryList, { width: "max-content" });
    applyStyles(selectedFlag, { borderRadius: "8px 0 0 8px" });

    return () => {
      applyStyles(flagElements, { borderRadius: "" });
      applyStyles(countryList, { width: "" });
      applyStyles(selectedFlag, { borderRadius: "" });
    };
  }, []);

  return (
    <label className={`flex flex-col gap-1.5 ${extraClasses}`}>
      <div
        className={`flex items-center ${
          label ? "justify-between" : "justify-end"
        }`}
      >
        {label && (
          <span className={`text-sm font-medium text-grey-900`}>{label}</span>
        )}
        {error && (
          <Tooltip text={error}>
            <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
          </Tooltip>
        )}
      </div>
      <PhoneInput
        {...rest}
        country={country}
        inputClass="form-control xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5"
        onChange={(value, countryData: CountryData, e: any) => {
          if (onCountryChange && e._reactName === "onClick") {
            onCountryChange({
              name: countryData?.name,
              countryCode: countryData?.countryCode,
              dialCode: countryData?.dialCode,
            });
          } else if (e._reactName === "onChange" && rest.onChange) {
            rest.onChange(value);
          }
        }}
        containerClass={`w-full`}
        inputStyle={{
          width: "100%",
          border: isError ? "1px solid red" : "",
          outline: isError ? "none" : undefined,
          boxShadow: isError ? "none" : undefined,
        }}
        buttonStyle={{
          height: "100%",
        }}
      />
    </label>
  );
};

export default PhoneNumberInput;
