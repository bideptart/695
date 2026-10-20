import { createContext, useContext, type ReactNode } from 'react';
import { Ic } from '@/components/mcm/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DateFilterTypes, handleDate } from '@/components/custom/date-dropdown/constant';

/**
 * The page header every redesigned Analytics view shares: title, live line,
 * scope, the range dropdown and the Live / Wallboard / Boards switch. The
 * range writes the same `dropdownVal` the rest of Performance reads.
 */

export const RANGES = [
  { value: 'Today', label: 'Today', word: 'today' },
  { value: 'Yesterday', label: 'Yesterday', word: 'yesterday' },
  { value: 'Last 7 Days', label: 'Last 7 days', word: 'in the last 7 days' },
  { value: 'Last 30 Days', label: 'Last 30 days', word: 'in the last 30 days' },
];

export const rangeWordOf = (dateType?: string) => RANGES.find((r) => r.value === dateType)?.word || 'in this range';

/** A chip a host page puts beside the range (Analytics: whose figures these are). Nothing elsewhere. */
export const HeaderChipSlot = createContext<ReactNode>(null);

export const Zone = ({ children }: { children: ReactNode }) => (
  <div className="qp-zone">
    <span>{children}</span>
  </div>
);

const AnalyticsHeader = ({
  title,
  liveText,
  liveHint,
  scope,
  dropdownVal,
  setDropdownVal,
  onBoards,
}: {
  title: string;
  liveText: string;
  liveHint: string;
  scope: ReactNode;
  dropdownVal: any;
  setDropdownVal: (value: any) => void;
  /** Left out where there are no boards to switch to. */
  onBoards?: () => void;
}) => {
  const current = RANGES.find((r) => r.value === dropdownVal?.date_type);
  const chip = useContext(HeaderChipSlot);
  return (
    <header className="qp-head">
      <div className="qp-head-main">
        <h1>{title}</h1>
        <p className="qp-meta">
          <span className="qp-dot is-on" aria-hidden="true" />
          <span title={liveHint}>{liveText}</span>
        </p>
        <p className="qp-meta">{scope}</p>
        <p className="qp-hint">Hover any figure for what it means</p>
      </div>
      <div className="qp-head-actions">
        {chip}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger className="qp-range" aria-label="Date range">
            <Ic n="cal" size={14} />
            <span>{current?.label || dropdownVal?.date_type || 'Today'}</span>
            <Ic n="chev" size={11} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={6} className="qp-range-menu">
            {RANGES.map((r) => (
              <DropdownMenuItem
                key={r.value}
                className={`qp-range-item${dropdownVal?.date_type === r.value ? ' is-on' : ''}`}
                onClick={() => setDropdownVal({ value: handleDate(r.value), date_type: r.value, dateOptions: DateFilterTypes })}
              >
                {r.label}
                {dropdownVal?.date_type === r.value ? <Ic n="check" size={12} /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {onBoards ? (
        <div className="qp-switch" role="tablist" aria-label="View">
          <button type="button" role="tab" aria-selected className="is-on">
            Live
          </button>
          <button type="button" role="tab" aria-selected={false} onClick={onBoards}>
            Boards
          </button>
        </div>
        ) : null}
      </div>
    </header>
  );
};

export default AnalyticsHeader;
