import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

export interface EventModalData {
  topic: string;
  countryCode: string;
  timezone: string;
  date: string;
  hour: string;
  minute: string;
  durationLabel: string;
  allowJoinBeforeHost: boolean;
  needPassword: boolean;
  password: string;
}

interface EventModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSend: (eventData: EventModalData) => void;
}

const COUNTRY_OPTIONS = [
  { code: 'US', label: 'United States (+1)' },
  { code: 'GB', label: 'United Kingdom (+44)' },
  { code: 'IN', label: 'India (+91)' },
  { code: 'CA', label: 'Canada (+1)' },
  { code: 'AU', label: 'Australia (+61)' },
  { code: 'DE', label: 'Germany (+49)' },
  { code: 'AE', label: 'United Arab Emirates (+971)' },
];

const TIMEZONE_OPTIONS = [
  'Pacific Time (US & Canada)',
  'Mountain Time (US & Canada)',
  'Central Time (US & Canada)',
  'Eastern Time (US & Canada)',
  'Greenwich Mean Time',
  'Central European Time',
  'India Standard Time',
  'Australian Eastern Time',
];

// Keyed by COUNTRY_OPTIONS' code -- which of the zones above that country
// actually uses, so picking a country narrows the Timezone dropdown
// instead of always showing every zone regardless of country. No new
// zones invented here, only a per-country subset of TIMEZONE_OPTIONS
// (AE has none of the 8 that fit, so it gets an empty list -- and is
// filtered out of the Country dropdown below rather than being pickable
// into a dead-end empty Timezone dropdown).
const COUNTRY_TIMEZONES: Record<string, string[]> = {
  US: [
    'Pacific Time (US & Canada)',
    'Mountain Time (US & Canada)',
    'Central Time (US & Canada)',
    'Eastern Time (US & Canada)',
  ],
  CA: [
    'Pacific Time (US & Canada)',
    'Mountain Time (US & Canada)',
    'Central Time (US & Canada)',
    'Eastern Time (US & Canada)',
  ],
  GB: ['Greenwich Mean Time'],
  IN: ['India Standard Time'],
  AU: ['Australian Eastern Time'],
  DE: ['Central European Time'],
  AE: [],
};

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const MINUTE_OPTIONS = ['00', '15', '30', '45'];

const DURATION_OPTIONS = [
  { label: '15 min' },
  { label: '30 min' },
  { label: '45 min' },
  { label: '1 hr' },
  { label: '1:30 hr' },
  { label: '2 hr' },
  { label: '2:30 hr' },
  { label: '3 hr' },
];

/** Today as YYYY-MM-DD in the browser's local time (not toISOString(),
 * which is UTC and would be a day off near midnight in e.g. IST). */
const getTodayIso = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const fieldClassName =
  'h-11 w-full appearance-none rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100';

/**
 * Mock "Create Event" modal for the composer's Calendar button. Visually
 * matches the reference (Meeting Topic, Country Code/Timezone, Meeting
 * Date/Start Time, Estimated Duration pills, two toggles), but is a
 * from-scratch mock component rather than a reuse of the real
 * create-event-modal.tsx / ScheduleEventModal -- those are deeply wired to
 * real APIs (createEventAndTask, createMeeting), react-hook-form + yup
 * validation, and the AI/invite flows, which is out of scope for a
 * mock-data-only workspace. Submitting here just hands a plain data object
 * to `onSend` -- see ./message-thread.tsx, which turns it into a local
 * chat message instead of a real scheduled meeting.
 */
const EventModal = ({ open, onOpenChange, onSend }: EventModalProps) => {
  const [topic, setTopic] = useState('');
  const [countryCode, setCountryCode] = useState('');
  const [timezone, setTimezone] = useState('');
  const [date, setDate] = useState('');
  const [hour, setHour] = useState('');
  const [minute, setMinute] = useState('');
  const [durationLabel, setDurationLabel] = useState('15 min');
  const [allowJoinBeforeHost, setAllowJoinBeforeHost] = useState(false);
  const [needPassword, setNeedPassword] = useState(false);
  const [password, setPassword] = useState('');

  if (!open) return null;

  // No country picked yet -- fall back to the full list (previous
  // behavior) rather than an empty dropdown.
  const availableTimezones = countryCode ? COUNTRY_TIMEZONES[countryCode] ?? [] : TIMEZONE_OPTIONS;

  const handleCountryChange = (code: string) => {
    setCountryCode(code);
    // Drop a timezone that no longer belongs to the newly picked country
    // instead of silently keeping a mismatched selection.
    if (timezone && !(code ? COUNTRY_TIMEZONES[code] ?? [] : TIMEZONE_OPTIONS).includes(timezone)) {
      setTimezone('');
    }
  };

  const reset = () => {
    setTopic('');
    setCountryCode('');
    setTimezone('');
    setDate('');
    setHour('');
    setMinute('');
    setDurationLabel('15 min');
    setAllowJoinBeforeHost(false);
    setNeedPassword(false);
    setPassword('');
  };

  const close = () => {
    reset();
    onOpenChange(false);
  };

  // Past dates can't be picked (min on the date input below), and on
  // today's date the hours/minutes that have already passed are disabled.
  const today = getTodayIso();
  const isToday = date === today;
  const now = new Date();
  const currentHour = now.getHours();
  const currentMinute = now.getMinutes();
  const isPastHour = (h: string) => isToday && Number(h) < currentHour;
  const isPastMinute = (m: string) =>
    isToday && hour !== '' && (Number(hour) < currentHour || (Number(hour) === currentHour && Number(m) <= currentMinute));
  const isDateInPast = date !== '' && date < today;
  const isTimeInPast = hour !== '' && (isPastHour(hour) || (minute !== '' && isPastMinute(minute)));

  const handleDateChange = (value: string) => {
    // Don't reject past values here: while typing the year digit by
    // digit the input briefly reports e.g. "0002-09-28", and bouncing that
    // would make the field untypeable. A past date is flagged below and
    // blocks submit instead; the picker itself greys them out via `min`.
    setDate(value);
    if (value === today) {
      if (hour !== '' && Number(hour) < currentHour) {
        setHour('');
        setMinute('');
      } else if (hour !== '' && minute !== '' && Number(hour) === currentHour && Number(minute) <= currentMinute) {
        setMinute('');
      }
    }
  };

  const handleHourChange = (value: string) => {
    setHour(value);
    if (
      isToday &&
      minute !== '' &&
      (Number(value) < currentHour || (Number(value) === currentHour && Number(minute) <= currentMinute))
    ) {
      setMinute('');
    }
  };

  const canSubmit = topic.trim().length > 0 && !isDateInPast && !isTimeInPast;

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSend({
      topic: topic.trim(),
      countryCode,
      timezone,
      date,
      hour,
      minute,
      durationLabel,
      allowJoinBeforeHost,
      needPassword,
      password: needPassword ? password.trim() : '',
    });
    close();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={close}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-900"
      >
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 dark:border-gray-800">
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Create Event</h2>
          <button
            type="button"
            onClick={close}
            className="flex size-8 items-center justify-center rounded-full border border-gray-200 text-gray-500 transition-colors hover:bg-gray-100 dark:border-gray-700 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="space-y-1.5">
            <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Meeting Topic
            </Label>
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Enter Topic"
              maxLength={80}
              className="h-11 rounded-lg border-gray-200 dark:border-gray-700"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                Country Code
              </Label>
              <select
                value={countryCode}
                onChange={(e) => handleCountryChange(e.target.value)}
                className={fieldClassName}
              >
                <option value="">Select Country</option>
                {COUNTRY_OPTIONS.filter((c) => (COUNTRY_TIMEZONES[c.code] ?? []).length > 0).map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                Timezone
              </Label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className={fieldClassName}
              >
                <option value="">Select Timezone</option>
                {availableTimezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                Meeting Date
              </Label>
              <input
                type="date"
                value={date}
                min={today}
                onChange={(e) => handleDateChange(e.target.value)}
                aria-invalid={isDateInPast}
                className={cn(
                  fieldClassName,
                  isDateInPast && 'border-red-500 focus:border-red-500 focus:ring-red-500/20',
                )}
              />
              {isDateInPast && (
                <p className="text-xs text-red-500">Please choose today or a later date.</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                Start Time
              </Label>
              <div className="flex gap-2">
                <select
                  value={hour}
                  onChange={(e) => handleHourChange(e.target.value)}
                  className={fieldClassName}
                >
                  <option value="">Hours</option>
                  {HOUR_OPTIONS.map((h) => (
                    <option key={h} value={h} disabled={isPastHour(h)}>
                      {h}
                    </option>
                  ))}
                </select>
                <select
                  value={minute}
                  onChange={(e) => setMinute(e.target.value)}
                  className={fieldClassName}
                >
                  <option value="">Minutes</option>
                  {MINUTE_OPTIONS.map((m) => (
                    <option key={m} value={m} disabled={isPastMinute(m)}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Estimated Duration
            </Label>
            <div className="flex flex-wrap gap-2">
              {DURATION_OPTIONS.map((d) => (
                <button
                  key={d.label}
                  type="button"
                  onClick={() => setDurationLabel(d.label)}
                  className={cn(
                    'rounded-full border px-4 py-2 text-sm font-medium transition-colors',
                    durationLabel === d.label
                      ? 'border-primary bg-primary text-white'
                      : 'border-gray-200 text-gray-700 hover:border-primary/40 dark:border-gray-700 dark:text-gray-300',
                  )}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-gray-100 pt-4 dark:border-gray-800">
            <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Allow join meeting before host
            </Label>
            <Switch checked={allowJoinBeforeHost} onCheckedChange={setAllowJoinBeforeHost} />
          </div>
          <div className="flex items-center justify-between">
            <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
              Need Password to join meeting
            </Label>
            <div className="flex items-center gap-3">
              {needPassword && (
                <Input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Password"
                  maxLength={13}
                  className="h-11 w-40 rounded-lg border-gray-200 dark:border-gray-700"
                />
              )}
              <Switch
                checked={needPassword}
                onCheckedChange={(checked) => {
                  setNeedPassword(checked);
                  if (!checked) setPassword('');
                }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-gray-100 bg-gray-50 px-6 py-4 dark:border-gray-800 dark:bg-gray-800/60">
          <button
            type="button"
            onClick={close}
            className="px-4 py-2 text-sm font-semibold text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
          >
            Cancel
          </button>
          <Button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary/90"
          >
            Schedule Meeting
          </Button>
        </div>
      </div>
    </div>
  );
};

export default EventModal;
