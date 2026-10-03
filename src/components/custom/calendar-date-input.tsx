import { useMemo, useState } from 'react';
import moment from 'moment';
import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import '@/pages/video-meetings/Calender/calendar-page.css';

/**
 * A date field that opens the same mini month as Interactions › Calendar
 * (pages/video-meetings/Calender, the left panel): month and year buttons,
 * arrow buttons, the Sun–Sat grid, today as a solid blue square, the chosen
 * day outlined. It reuses that page's markup and its stylesheet (every rule
 * hangs off `.mcm-cal`, which wraps the popover here), so the two match.
 *
 * Value in and out is "YYYY-MM-DD", the same as the <input type="date"> it
 * replaces; `min` and `max` grey out days the same way.
 */

type Props = {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  ariaLabel?: string;
  className?: string;
};

const MONTHS = moment.months();
const FORMAT = 'YYYY-MM-DD';

const CalendarDateInput = ({ value, onChange, min, max, ariaLabel, className = '' }: Props) => {
  const selected = value ? moment(value, FORMAT) : null;
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(() => (selected || moment()).clone().startOf('month'));
  const [pickerMode, setPickerMode] = useState<'year' | 'month' | null>(null);
  const [pickerYear, setPickerYear] = useState(shown.year());

  const days = useMemo(() => {
    const start = shown.clone().startOf('month').startOf('week');
    const end = shown.clone().endOf('month').endOf('week');
    const list: moment.Moment[] = [];
    for (const cursor = start.clone(); cursor.isSameOrBefore(end, 'day'); cursor.add(1, 'day')) {
      list.push(cursor.clone());
    }
    return list;
  }, [shown]);

  const years = useMemo(() => {
    const center = shown.year();
    return Array.from({ length: 21 }, (_, i) => center - 10 + i);
  }, [shown]);

  const isDisabled = (day: moment.Moment) =>
    (min ? day.isBefore(moment(min, FORMAT), 'day') : false) ||
    (max ? day.isAfter(moment(max, FORMAT), 'day') : false);

  const openChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      const base = (selected || moment()).clone().startOf('month');
      setShown(base);
      setPickerYear(base.year());
      setPickerMode(null);
    }
  };

  return (
    <Popover open={open} onOpenChange={openChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className={`mcm-date-input inline-flex h-9 min-w-[9.5rem] cursor-pointer items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 text-left text-sm text-gray-800 hover:border-primary ${className}`}
        >
          <span className={selected ? '' : 'text-gray-400'}>
            {selected ? selected.format('MMM D, YYYY') : 'Pick a date'}
          </span>
          <CalendarDays className="h-[15px] w-[15px] shrink-0 text-gray-500" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="w-auto border-0 bg-transparent p-0 shadow-none"
      >
        <div className="mcm-cal">
          <div className="mcm-cal__card mcm-cal__mini w-[272px]">
            <div className="mcm-cal__mini-head relative mb-3">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPickerYear(shown.year());
                      setPickerMode(pickerMode === 'month' ? null : 'month');
                    }}
                    className="mcm-cal__select cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                  >
                    {shown.format('MMMM')}
                    <ChevronDown className="w-3.5 h-3.5 text-slate-600" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerYear(shown.year());
                      setPickerMode(pickerMode === 'year' ? null : 'year');
                    }}
                    className="mcm-cal__select cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-sm font-semibold text-slate-900 hover:bg-slate-100"
                  >
                    {shown.format('YYYY')}
                    <ChevronDown className="w-3.5 h-3.5 text-slate-600" />
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous month"
                    className="mcm-cal__icon-btn h-7 w-7 rounded-md border border-slate-200 bg-white grid place-items-center hover:bg-slate-100 cursor-pointer"
                    onClick={() => {
                      setShown(shown.clone().subtract(1, 'month'));
                      setPickerMode(null);
                    }}
                  >
                    <ArrowLeft className="w-4 h-4 text-slate-700" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next month"
                    className="mcm-cal__icon-btn h-7 w-7 rounded-md border border-slate-200 bg-white grid place-items-center hover:bg-slate-100 cursor-pointer"
                    onClick={() => {
                      setShown(shown.clone().add(1, 'month'));
                      setPickerMode(null);
                    }}
                  >
                    <ArrowRight className="w-4 h-4 text-slate-700" />
                  </button>
                </div>
              </div>

              {pickerMode && (
                <div className="mcm-cal__picker absolute z-30 mt-2 w-full rounded-xl border border-slate-200 bg-white shadow-lg">
                  {pickerMode === 'year' ? (
                    <div className="p-2">
                      <p className="px-1 pb-2 text-sm font-semibold text-slate-500 tracking-wide">
                        Select Year
                      </p>
                      <div className="grid grid-cols-3 gap-1 max-h-48 overflow-y-auto pr-1">
                        {years.map((year) => (
                          <button
                            key={year}
                            type="button"
                            onClick={() => {
                              setPickerYear(year);
                              setPickerMode('month');
                            }}
                            className={`mcm-cal__picker-opt cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium transition ${
                              pickerYear === year
                                ? 'is-active bg-[var(--primary)] text-white'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {year}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-2">
                      <div className="mb-2 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setPickerMode('year')}
                          className="cursor-pointer text-sm font-semibold text-slate-600 hover:text-slate-900"
                        >
                          Change Year
                        </button>
                        <span className="text-sm font-semibold text-slate-800">{pickerYear}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {MONTHS.map((monthName, monthIndex) => (
                          <button
                            key={monthName}
                            type="button"
                            onClick={() => {
                              setShown(moment({ year: pickerYear, month: monthIndex, day: 1 }));
                              setPickerMode(null);
                            }}
                            className={`mcm-cal__picker-opt cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium transition ${
                              shown.year() === pickerYear && shown.month() === monthIndex
                                ? 'is-active bg-[var(--primary)] text-white'
                                : 'text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {monthName.slice(0, 3)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="mcm-cal__dow grid grid-cols-7 gap-1 text-[11px] text-slate-500 mb-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <span key={day} className="text-center font-medium">
                  {day}
                </span>
              ))}
            </div>
            <div className="mcm-cal__days grid grid-cols-7 gap-1">
              {days.map((day) => {
                const disabled = isDisabled(day);
                const isToday = day.isSame(moment(), 'day');
                const inMonth = day.month() === shown.month();
                return (
                  <button
                    key={day.format(FORMAT)}
                    type="button"
                    disabled={disabled}
                    data-today={isToday || undefined}
                    data-outside={!inMonth || undefined}
                    data-selected={(selected && day.isSame(selected, 'day')) || undefined}
                    aria-current={isToday ? 'date' : undefined}
                    onClick={() => {
                      onChange(day.format(FORMAT));
                      setOpen(false);
                    }}
                    className={`mcm-cal__day h-7 w-7 rounded-full grid place-items-center text-xs transition ${
                      isToday
                        ? 'bg-[var(--primary)] text-white font-semibold'
                        : inMonth
                          ? 'text-slate-800'
                          : 'text-slate-400'
                    } ${
                      disabled
                        ? 'opacity-45 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[var(--primary)]/10 hover:text-[var(--primary)]'
                    }`}
                  >
                    {day.date()}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default CalendarDateInput;
