import { FC } from "react";
import { SwitchButtonProps } from "./type";

const SwitchButton: FC<SwitchButtonProps> = ({
  label,
  labelClass = "",
  extraClasses = "",
  btnColor = "bg-primary",
  onChange = () => {},
  checked,
}) => {
  return (
    <label className={`flex gap-2 items-center cursor-pointer ${extraClasses}`}>
      <input type="checkbox" className="sr-only peer" checked={checked} onChange={onChange} />
      <div
        className={`relative w-9 h-5 bg-white border border-grey-400 peer-focus:outline-none peer-focus:ring-white peer-focus:ring-0 rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full after:content-[''] after:absolute xxl:after:top-[1px] xs:after:top-[1.2px] xxl:after:start-[1px] xs:after:start-[1.2px] after:bg-grey-400 after:border-grey-400 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:${btnColor} peer-checked:after:bg-primary peer-checked:after:border-primary peer-checked:after:shadow-sm peer-checked:after:shadow-secondary/5"`}
      ></div>
      {label && (
        <p className={`text-grey-900 font-medium ${labelClass}`}>{label}</p>
      )}
    </label>
  );
};

export default SwitchButton;
