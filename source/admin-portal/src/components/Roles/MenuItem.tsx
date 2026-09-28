//@ts-nocheck
import { Children, FC, ReactNode, useState } from "react";
import { Chevron } from "../../assets/Icons";

interface MenuItemProps {
  label: string;
  checked: boolean;
  children?: ReactNode;
  level?: number;
  onCheck: (checked: boolean) => void;
}

export const MenuItem: FC<MenuItemProps> = ({
  label,
  checked,
  children,
  level = 0,
  onCheck,
  disabled = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const hasChildren = Children.count(children) > 0;

  const handleCheckboxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    onCheck(e.target.checked);
  };

  return (
    <div className="select-none">
      <div
        className={`flex items-center gap-2 py-1 px-2 rounded hover:bg-gray-100 cursor-pointer
          ${level === 0 ? "font-medium" : "text-gray-700"}`}
        style={{ paddingLeft: `${level * 16 + 8}px` }}
        onClick={() => setIsOpen(!isOpen)}
      >
        <input
          type="checkbox"
          checked={checked}
          className="h-4 w-4 rounded border-gray-30 text-blue-600 focus:ring-blue-500 "
          onChange={handleCheckboxChange}
          onClick={(e) => e.stopPropagation()}
          disabled={disabled}
        />
        <span>{label}</span>
        {hasChildren && (
          <Chevron
            className={` transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        )}
      </div>
      {isOpen && children && <div className="ml-2">{children}</div>}
    </div>
  );
};
