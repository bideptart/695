import { add, addWeeks, isMonday, setHours, setMinutes, setSeconds, startOfMonth, startOfWeek } from 'date-fns';

/**
 * Snooze presets for the Conversation Workspace header's Resolve control.
 * Ports Chatwoot's dashboard/helper/snoozeHelpers.js (SNOOZE_RESOLVERS +
 * wootConstants.SNOOZE_OPTIONS) -- same five options, same resolution
 * rules -- minus its free-text NLP date parser (snoozeDateParser), which
 * has no equivalent here and isn't worth building just for this menu.
 * "Until next reply" resolves to `null`: inbox-api's
 * Message#reopen_conversation! already reopens ANY snoozed conversation
 * the moment the contact sends a new message, snoozed_until or not (see
 * app/models/message.rb, `after_create_commit :reopen_conversation!, if:
 * :incoming?`) -- so a null snoozed_until here is a real "wait for their
 * next reply, however long that takes" rather than a placeholder.
 */

export type SnoozePresetValue =
  | 'until_next_reply'
  | 'an_hour_from_now'
  | 'until_tomorrow'
  | 'until_next_week'
  | 'until_next_month';

const setHoursToNine = (date: Date) => setSeconds(setMinutes(setHours(date, 9), 0), 0);

const findNextDay = (date: Date) => add(date, { days: 1 });

const findStartOfNextWeek = (date: Date) => startOfWeek(addWeeks(date, 1), { weekStartsOn: 1 });

const findStartOfNextMonth = (date: Date) => {
  const startOfNextMonth = startOfMonth(add(date, { months: 1 }));
  if (isMonday(startOfNextMonth)) return startOfNextMonth;
  const day = startOfNextMonth.getDay();
  return add(startOfNextMonth, { days: (8 - day) % 7 });
};

export interface SnoozePreset {
  value: SnoozePresetValue;
  label: string;
  /** null means "no snoozed_until" -- see header comment above. */
  resolve: (now: Date) => Date | null;
}

export const SNOOZE_PRESETS: SnoozePreset[] = [
  { value: 'until_next_reply', label: 'Until next reply', resolve: () => null },
  { value: 'an_hour_from_now', label: 'An hour from now', resolve: (now) => add(now, { hours: 1 }) },
  { value: 'until_tomorrow', label: 'Until tomorrow', resolve: (now) => setHoursToNine(findNextDay(now)) },
  {
    value: 'until_next_week',
    label: 'Until next week',
    resolve: (now) => setHoursToNine(findStartOfNextWeek(now)),
  },
  {
    value: 'until_next_month',
    label: 'Until next month',
    resolve: (now) => setHoursToNine(findStartOfNextMonth(now)),
  },
];
