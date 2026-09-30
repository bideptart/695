import { REPEAT_OPTIONS, TIMEZONES } from './use-composer';

const fieldClass =
  'w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none transition-colors focus:border-primary dark:border-border dark:bg-card';

const labelClass = 'mb-1.5 block text-xs font-semibold text-gray-600 dark:text-muted-foreground';

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const nowTimeStr = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

interface SchedulePanelProps {
  date: string;
  onDateChange: (value: string) => void;
  time: string;
  onTimeChange: (value: string) => void;
  timezone: string;
  onTimezoneChange: (value: string) => void;
  repeat: string;
  onRepeatChange: (value: string) => void;
}

/**
 * When a scheduled broadcast goes out.
 *
 * The timezone is stored with the schedule rather than resolved at save time:
 * a recurring 9am send has to stay 9am local after a DST shift, which it
 * cannot do if only a UTC instant is kept.
 */
const SchedulePanel = ({
  date,
  onDateChange,
  time,
  onTimeChange,
  timezone,
  onTimezoneChange,
  repeat,
  onRepeatChange,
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
          {TIMEZONES.map((tz) => (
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
          {REPEAT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
    <p className="mt-3 text-xs text-primary">
      Recurring sends keep their local time across daylight saving changes.
    </p>
  </div>
);

export default SchedulePanel;
