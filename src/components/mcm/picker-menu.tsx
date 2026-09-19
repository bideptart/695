import { Check, ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

/* The one picker every Analytics report uses instead of a native <select>.
   A native select opens the operating system's own list - a plain box with a
   bright blue row that matches nothing else here. Same props and the same
   value handed back; only the list is ours: under the control, a tick on the
   current choice, and the People page's colours so every dropdown in the
   product reads the same. */

export type PickerOption = {
  value: string;
  label: string;
  /** Optional heading this option sits under, shown once above its run. */
  group?: string;
  /** Shown but not choosable - same as a disabled <option>. */
  disabled?: boolean;
  title?: string;
};

const PickerMenu = ({
  value,
  options,
  onChange,
  ariaLabel,
  maxWidth = 260,
  disabled = false,
}: {
  value: string;
  options: PickerOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  maxWidth?: number;
  disabled?: boolean;
}) => {
  const current = options.find((option) => option.value === value);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          height: 30,
          maxWidth,
          padding: '0 8px',
          fontSize: 12.5,
          fontWeight: 600,
          borderRadius: 8,
          border: '1px solid var(--line)',
          background: 'var(--surface)',
          color: 'var(--ink)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled ? 0.55 : 1,
          pointerEvents: disabled ? 'none' : undefined,
        }}
      >
        <span
          style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {current?.label || value}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={6}
        collisionPadding={16}
        className="max-h-[min(18rem,var(--radix-dropdown-menu-content-available-height))] min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]"
      >
        {options.map((option, index) => {
          const active = option.value === value;
          const heading = option.group && option.group !== options[index - 1]?.group ? option.group : null;
          return (
            <div key={`${option.group || ''}:${option.value}`}>
              {heading ? (
                <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-gray-400 uppercase">
                  {heading}
                </p>
              ) : null}
              <DropdownMenuItem
                onSelect={(event) => {
                  if (option.disabled) {
                    event.preventDefault();
                    return;
                  }
                  onChange(option.value);
                }}
                title={option.title}
                aria-disabled={option.disabled || undefined}
                className={`flex items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-[13px] ${
                  option.disabled
                    ? 'cursor-not-allowed text-gray-400'
                    : active
                      ? 'cursor-pointer bg-primary/15 font-semibold text-primary'
                      : 'cursor-pointer text-gray-700 hover:bg-gray-100'
                }`}
              >
                <span className="truncate">{option.label}</span>
                {active ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
              </DropdownMenuItem>
            </div>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default PickerMenu;
