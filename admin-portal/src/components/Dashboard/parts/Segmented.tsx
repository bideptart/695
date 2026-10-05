/* A row of tabs drawn as one control: which series a chart shows. The arrow
   keys move between them, as tabs do. */
import { useRef, type KeyboardEvent } from "react";

export interface SegmentedOption<Key extends string> {
  key: Key;
  label: string;
}

const Segmented = <Key extends string>({
  label,
  options,
  value,
  onChange,
  panelId,
}: {
  label: string;
  options: SegmentedOption<Key>[];
  value: Key;
  onChange: (key: Key) => void;
  panelId: string;
}) => {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = options.findIndex((option) => option.key === value);
    let next = -1;
    if (event.key === "ArrowRight") next = (at + 1) % options.length;
    else if (event.key === "ArrowLeft") next = (at - 1 + options.length) % options.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = options.length - 1;
    if (next < 0) return;
    event.preventDefault();
    onChange(options[next].key);
    buttons.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={step} className="inline-flex max-w-full shrink-0 items-center gap-0.5 rounded-[10px] bg-[#f2f5f9] p-[3px]">
      {options.map((option, index) => {
        const on = option.key === value;
        return (
          <button
            key={option.key}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`${panelId}-tab-${option.key}`}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(option.key)}
            className={`h-7 whitespace-nowrap rounded-[8px] px-2.5 text-[12.5px] font-medium outline-none transition-[background-color,color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-primary/40 motion-reduce:transition-none ${
              on ? "bg-white text-secondary shadow-[0_1px_2px_rgba(16,24,40,0.08),0_0_0_1px_rgba(16,24,40,0.04)]" : "text-grey-700 hover:text-secondary"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
};

export default Segmented;
