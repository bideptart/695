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

  if (!open) return null;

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
  };

  const close = () => {
    reset();
    onOpenChange(false);
  };

  const canSubmit = topic.trim().length > 0;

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
                onChange={(e) => setCountryCode(e.target.value)}
                className={fieldClassName}
              >
                <option value="">Select Country</option>
                {COUNTRY_OPTIONS.map((c) => (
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
                {TIMEZONE_OPTIONS.map((tz) => (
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
                onChange={(e) => setDate(e.target.value)}
                className={fieldClassName}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                Start Time
              </Label>
              <div className="flex gap-2">
                <select
                  value={hour}
                  onChange={(e) => setHour(e.target.value)}
                  className={fieldClassName}
                >
                  <option value="">Hours</option>
                  {HOUR_OPTIONS.map((h) => (
                    <option key={h} value={h}>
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
                    <option key={m} value={m}>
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
            <Switch checked={needPassword} onCheckedChange={setNeedPassword} />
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
