import { CalendarClock, Play, Zap } from 'lucide-react';

// Port of Floatchat-web-app's CascadeStartNode.vue -- Immediately/Schedule
// Time toggle, with the same 10-minute minimum lead time enforced both here
// (clamped on change) and again in builder-page.tsx on save.
export const SCHEDULE_LEAD_MINUTES = 10;

const pad = (n: number) => String(n).padStart(2, '0');
export const earliestScheduleTime = () => new Date(Date.now() + SCHEDULE_LEAD_MINUTES * 60 * 1000);
const asLocalDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const asLocalTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const defaultScheduleValue = () => {
  const at = earliestScheduleTime();
  return `${asLocalDate(at)}T${asLocalTime(at)}`;
};

interface IProps {
  /** '' when sending immediately, else 'YYYY-MM-DDTHH:MM' in local time. */
  scheduledAt: string;
  onChange: (next: string) => void;
  error?: string;
}

const StartNode = ({ scheduledAt, onChange, error }: IProps) => {
  const isScheduled = Boolean(scheduledAt);
  const [datePart, timePart] = scheduledAt ? scheduledAt.split('T') : ['', ''];

  const choose = (scheduled: boolean) => onChange(scheduled ? defaultScheduleValue() : '');

  const commit = (date: string, time: string) => {
    if (!date || !time) {
      onChange(`${date}T${time}`);
      return;
    }
    const floor = earliestScheduleTime();
    const candidate = new Date(`${date}T${time}`);
    if (Number.isNaN(candidate.getTime()) || candidate < floor) {
      onChange(`${asLocalDate(floor)}T${asLocalTime(floor)}`);
      return;
    }
    onChange(`${date}T${time}`);
  };

  const minTime = (() => {
    const floor = earliestScheduleTime();
    return datePart === asLocalDate(floor) ? asLocalTime(floor) : '00:00';
  })();
  const today = asLocalDate(new Date());

  const fieldClass =
    'appearance-none rounded-lg border border-gray-200 dark:border-border outline-none focus:border-primary bg-white dark:bg-card text-sm text-gray-900 dark:text-foreground py-1.5 px-2.5';
  const segClass = (active: boolean) =>
    `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
      active ? 'bg-primary/10 text-primary' : 'text-gray-500 dark:text-muted-foreground hover:text-gray-700'
    }`;

  return (
    <div className="rounded-xl border border-gray-200 dark:border-border bg-white dark:bg-card p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <Play className="w-3.5 h-3.5" />
          </span>
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Start flow</p>
        </div>
        <div className="flex items-center rounded-lg border border-gray-200 dark:border-border p-0.5">
          <button type="button" onClick={() => choose(false)} className={segClass(!isScheduled)}>
            <Zap className="w-3.5 h-3.5" /> Immediately
          </button>
          <button type="button" onClick={() => choose(true)} className={segClass(isScheduled)}>
            <CalendarClock className="w-3.5 h-3.5" /> Schedule Time
          </button>
        </div>
      </div>

      {isScheduled && (
        <div className="border-t border-dashed border-gray-200 dark:border-border pt-3 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <input type="date" min={today} value={datePart} onChange={(e) => commit(e.target.value, timePart || asLocalTime(earliestScheduleTime()))} className={fieldClass} />
            <input type="time" min={minTime} value={timePart} onChange={(e) => commit(datePart || asLocalDate(earliestScheduleTime()), e.target.value)} className={fieldClass} />
          </div>
          {datePart && timePart && !Number.isNaN(new Date(`${datePart}T${timePart}`).getTime()) && (
            <p className="text-xs text-gray-500 dark:text-muted-foreground">
              {new Date(`${datePart}T${timePart}`).toLocaleString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
          )}
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
};

export default StartNode;
