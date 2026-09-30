export const SCHEDULE_REPEAT_OPTIONS = [
  { value: 'none', label: "Doesn't repeat" },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
];

export const SCHEDULE_TIMEZONES = [
  { value: 'Asia/Kolkata', label: '(GMT+05:30) India Standard Time' },
  { value: 'UTC', label: '(GMT+00:00) UTC' },
  { value: 'Asia/Dubai', label: '(GMT+04:00) Gulf Standard Time' },
  { value: 'Europe/London', label: '(GMT+00:00) London' },
  { value: 'America/New_York', label: '(GMT-05:00) New York' },
  { value: 'America/Los_Angeles', label: '(GMT-08:00) Los Angeles' },
  { value: 'Asia/Singapore', label: '(GMT+08:00) Singapore' },
  { value: 'Australia/Sydney', label: '(GMT+11:00) Sydney' },
];

const pad = (n: number) => String(n).padStart(2, '0');

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const nowTimeStr = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Returns { date, time } defaulted to now + 1 minute, suitable for pre-filling the schedule panel. */
export const defaultScheduleDateTime = () => {
  const at = new Date(Date.now() + 60_000);
  return {
    date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  };
};

const fieldClass =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-primary dark:border-border dark:bg-card';

const labelClass = 'mb-1.5 block text-xs font-semibold text-gray-600 dark:text-muted-foreground';

export interface SchedulePanelProps {
  date: string;
  onDateChange: (v: string) => void;
  time: string;
  onTimeChange: (v: string) => void;
  timezone: string;
  onTimezoneChange: (v: string) => void;
  repeat: string;
  onRepeatChange: (v: string) => void;
  note?: string;
}

const SchedulePanel = ({
  date,
  onDateChange,
  time,
  onTimeChange,
  timezone,
  onTimezoneChange,
  repeat,
  onRepeatChange,
  note = 'Please note that SMSLocal automatically considers daylight saving time (DST) changes.',
}: SchedulePanelProps) => (
  <div className="rounded-lg border border-gray-200 p-4 dark:border-border">
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <label className={labelClass}>First send date</label>
        <input
          type="date"
          value={date}
          min={todayStr()}
          onChange={(e) => onDateChange(e.target.value)}
          className={fieldClass}
        />
      </div>
      <div>
        <label className={labelClass}>Time</label>
        <input
          type="time"
          value={time}
          min={date === todayStr() ? nowTimeStr() : undefined}
          onChange={(e) => onTimeChange(e.target.value)}
          className={fieldClass}
        />
      </div>
      <div>
        <label className={labelClass}>Timezone</label>
        <select
          value={timezone}
          onChange={(e) => onTimezoneChange(e.target.value)}
          className={fieldClass}
        >
          {SCHEDULE_TIMEZONES.map((tz) => (
            <option key={tz.value} value={tz.value}>
              {tz.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelClass}>Repeat</label>
        <select
          value={repeat}
          onChange={(e) => onRepeatChange(e.target.value)}
          className={fieldClass}
        >
          {SCHEDULE_REPEAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    </div>
    {note && <p className="mt-3 text-xs text-gray-500 dark:text-muted-foreground">{note}</p>}
  </div>
);

export default SchedulePanel;
