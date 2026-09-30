import { useState } from 'react';
import { CalendarClock, Play, Zap } from 'lucide-react';
import SharedSchedulePanel, { SCHEDULE_TIMEZONES, defaultScheduleDateTime } from '../shared/schedule-panel';

// Port of Floatchat-web-app's CascadeStartNode.vue -- Immediately/Schedule
// Time toggle, with the same 10-minute minimum lead time enforced both here
// (clamped on change) and again in builder-page.tsx on save.
export const SCHEDULE_LEAD_MINUTES = 10;

const pad = (n: number) => String(n).padStart(2, '0');
export const earliestScheduleTime = () => new Date(Date.now() + SCHEDULE_LEAD_MINUTES * 60 * 1000);

interface IProps {
  /** '' when sending immediately, else 'YYYY-MM-DDTHH:MM' in local time. */
  scheduledAt: string;
  onChange: (next: string) => void;
  error?: string;
}

const StartNode = ({ scheduledAt, onChange, error }: IProps) => {
  const isScheduled = Boolean(scheduledAt);
  const [datePart, timePart] = scheduledAt ? scheduledAt.split('T') : ['', ''];
  const [timezone, setTimezone] = useState(SCHEDULE_TIMEZONES[0].value);
  const [repeat, setRepeat] = useState('none');

  const segClass = (active: boolean) =>
    `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium ${
      active ? 'bg-primary/10 text-primary' : 'text-gray-500 dark:text-muted-foreground hover:text-gray-700'
    }`;

  const openSchedule = () => {
    const d = defaultScheduleDateTime();
    onChange(`${d.date}T${d.time}`);
  };

  const handleDateChange = (date: string) => {
    const time = timePart || (() => { const f = earliestScheduleTime(); return `${pad(f.getHours())}:${pad(f.getMinutes())}`; })();
    const candidate = new Date(`${date}T${time}`);
    const floor = earliestScheduleTime();
    if (!Number.isNaN(candidate.getTime()) && candidate < floor) {
      const fd = `${floor.getFullYear()}-${pad(floor.getMonth()+1)}-${pad(floor.getDate())}`;
      const ft = `${pad(floor.getHours())}:${pad(floor.getMinutes())}`;
      onChange(`${fd}T${ft}`);
    } else {
      onChange(`${date}T${time}`);
    }
  };

  const handleTimeChange = (time: string) => {
    const date = datePart || (() => { const f = earliestScheduleTime(); return `${f.getFullYear()}-${pad(f.getMonth()+1)}-${pad(f.getDate())}`; })();
    const candidate = new Date(`${date}T${time}`);
    const floor = earliestScheduleTime();
    if (!Number.isNaN(candidate.getTime()) && candidate < floor) {
      const ft = `${pad(floor.getHours())}:${pad(floor.getMinutes())}`;
      onChange(`${date}T${ft}`);
    } else {
      onChange(`${date}T${time}`);
    }
  };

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
          <button type="button" onClick={() => onChange('')} className={segClass(!isScheduled)}>
            <Zap className="w-3.5 h-3.5" /> Immediately
          </button>
          <button type="button" onClick={openSchedule} className={segClass(isScheduled)}>
            <CalendarClock className="w-3.5 h-3.5" /> Schedule Time
          </button>
        </div>
      </div>

      {isScheduled && (
        <div className="border-t border-dashed border-gray-200 dark:border-border pt-3 flex flex-col gap-2">
          <SharedSchedulePanel
            date={datePart}
            onDateChange={handleDateChange}
            time={timePart}
            onTimeChange={handleTimeChange}
            timezone={timezone}
            onTimezoneChange={setTimezone}
            repeat={repeat}
            onRepeatChange={setRepeat}
          />
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        </div>
      )}
    </div>
  );
};

export default StartNode;
