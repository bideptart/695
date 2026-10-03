import { useEffect, useMemo, useState } from 'react';
import moment from 'moment';
import { Calendar as CalendarIcon, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { Label } from '../ui/label';
import { cn } from '@/lib/utils';

/* The platform's own date field.
 *
 * A native <input type="date"> draws whatever calendar the browser ships -
 * Chrome's grey panel with its own type and its own Clear/Today row - so a
 * filter bar that also holds one of our selects reads as two products stuck
 * together. This is that panel, drawn the way the rest of the console is: the
 * month and its arrows on one line, a day grid, and a footer that commits.
 *
 * The selection is held as a draft until Apply, so a mis-click costs nothing
 * and, on a range, the field does not refetch the report on every stray day.
 * Today moves the view and marks the day; it still needs Apply.
 */

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = moment.monthsShort();

export interface DateFieldProps {
  /** YYYY-MM-DD, or empty for no date. */
  value?: string;
  onChange: (value: string) => void;
  /** Earliest selectable day, YYYY-MM-DD. */
  min?: string;
  /** Latest selectable day, YYYY-MM-DD. */
  max?: string;
  placeholder?: string;
  label?: React.ReactNode;
  disabled?: boolean;
  /** Whether the field offers a clear button. A required filter should not. */
  clearable?: boolean;
  className?: string;
}

export function DateField({
  value = '',
  onChange,
  min,
  max,
  placeholder = 'Select date',
  label = null,
  disabled = false,
  clearable = true,
  className,
}: DateFieldProps) {
  const [open, setOpen] = useState(false);
  /* The day the panel is showing, and the day it has marked. Both start from
     the committed value each time the panel opens, so closing without Apply
     leaves nothing behind. */
  const [draft, setDraft] = useState<string>(value);
  const [cursor, setCursor] = useState<moment.Moment>(
    value ? moment(value, 'YYYY-MM-DD') : moment(),
  );
  const [pickingMonth, setPickingMonth] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(value);
      setCursor(value ? moment(value, 'YYYY-MM-DD') : moment());
      setPickingMonth(false);
    }
  }, [open, value]);

  const minDay = min ? moment(min, 'YYYY-MM-DD').startOf('day') : null;
  const maxDay = max ? moment(max, 'YYYY-MM-DD').endOf('day') : null;
  const isBlocked = (day: moment.Moment) =>
    Boolean((minDay && day.isBefore(minDay)) || (maxDay && day.isAfter(maxDay)));

  /* Six rows always, so the panel does not change height from month to month
     and the footer does not jump under the pointer. */
  const days = useMemo(() => {
    const firstCell = cursor.clone().startOf('month').startOf('week');
    return Array.from({ length: 42 }, (_, i) => firstCell.clone().add(i, 'day'));
  }, [cursor]);

  const commit = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label ? <Label>{label}</Label> : null}
      <Popover open={open} onOpenChange={disabled ? undefined : setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className={cn(
              /* 36px / 10px radius, not Tailwind's h-10/rounded-xl (40px /
                 12px): every other filter-bar control in the app - the campaign
                 select beside this field on Compliance included - is sized by
                 the shared `.filters` CSS at exactly 36px with a 10px corner.
                 Matching that here, rather than introducing a second sizing
                 convention, is what actually lines the two controls up. */
              'flex h-9 w-full items-center gap-2 rounded-[10px] border bg-white px-3 text-sm shadow-sm transition-colors',
              'text-gray-900 hover:border-primary disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400',
              open ? 'border-primary' : 'border-gray-300',
            )}
          >
            <CalendarIcon className="h-4 w-4 shrink-0 text-primary" />
            <span className={cn('flex-1 truncate text-left', !value && 'text-gray-400')}>
              {value ? moment(value, 'YYYY-MM-DD').format('MM/DD/YYYY') : placeholder}
            </span>
            {clearable && value && !disabled ? (
              <span
                role="button"
                tabIndex={-1}
                aria-label="Clear date"
                onClick={(event) => {
                  /* The trigger would otherwise open the panel behind it. */
                  event.stopPropagation();
                  onChange('');
                }}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="h-3.5 w-3.5" />
              </span>
            ) : null}
          </button>
        </PopoverTrigger>

        <PopoverContent align="start" className="w-[308px] rounded-2xl border-gray-100 p-4 shadow-xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setPickingMonth((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[15px] font-semibold text-gray-900 hover:bg-gray-50"
            >
              {cursor.format('MMMM YYYY')}
              <ChevronDown
                className={cn('h-4 w-4 text-gray-500 transition-transform', pickingMonth && 'rotate-180')}
              />
            </button>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setCursor(cursor.clone().subtract(1, 'month'))}
                className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setCursor(cursor.clone().add(1, 'month'))}
                className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {pickingMonth ? (
            /* Jumping a year at a time beats thirty clicks on the arrow. */
            <div className="mt-3">
              <div className="mb-2 flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Previous year"
                  onClick={() => setCursor(cursor.clone().subtract(1, 'year'))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-semibold text-gray-900">{cursor.format('YYYY')}</span>
                <button
                  type="button"
                  aria-label="Next year"
                  onClick={() => setCursor(cursor.clone().add(1, 'year'))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {MONTHS.map((month, index) => (
                  <button
                    key={month}
                    type="button"
                    onClick={() => {
                      setCursor(cursor.clone().month(index));
                      setPickingMonth(false);
                    }}
                    className={cn(
                      'h-9 rounded-lg text-sm text-gray-700 hover:bg-gray-100',
                      cursor.month() === index && 'bg-primary font-semibold text-white hover:bg-primary',
                    )}
                  >
                    {month}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-7">
                {WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className="pb-1 text-center text-[11px] font-semibold uppercase tracking-wide text-gray-400"
                  >
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-1">
                {days.map((day) => {
                  const outside = day.month() !== cursor.month();
                  const blocked = isBlocked(day);
                  const selected = Boolean(draft) && day.isSame(moment(draft, 'YYYY-MM-DD'), 'day');
                  const isToday = day.isSame(moment(), 'day');
                  return (
                    <button
                      key={day.format('YYYY-MM-DD')}
                      type="button"
                      disabled={blocked}
                      onClick={() => setDraft(day.format('YYYY-MM-DD'))}
                      className={cn(
                        'mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm transition-colors',
                        outside ? 'text-gray-300' : 'text-gray-800',
                        !blocked && !selected && 'hover:bg-gray-100',
                        isToday && !selected && !blocked && 'font-semibold text-primary',
                        selected && 'bg-primary font-semibold text-white shadow-sm hover:bg-primary',
                        blocked && 'cursor-not-allowed text-gray-200 hover:bg-transparent',
                      )}
                    >
                      {day.date()}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-3">
            <button
              type="button"
              onClick={() => commit('')}
              className="text-sm font-medium text-red-500 hover:text-red-600"
            >
              Clear
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const today = moment();
                  if (isBlocked(today)) return;
                  setCursor(today.clone());
                  setDraft(today.format('YYYY-MM-DD'));
                  setPickingMonth(false);
                }}
                className="h-9 rounded-full bg-gray-100 px-4 text-sm font-medium text-gray-700 hover:bg-gray-200"
              >
                Today
              </button>
              <button
                type="button"
                disabled={!draft}
                onClick={() => commit(draft)}
                className="h-9 rounded-full bg-primary px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40"
              >
                Apply
              </button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export default DateField;
