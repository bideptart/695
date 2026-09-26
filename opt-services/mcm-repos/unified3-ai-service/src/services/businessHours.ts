const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
type DayKey = (typeof DAY_KEYS)[number];

export interface BusinessHoursRange {
  start: string; // 'HH:mm', 24h, in the inbox's configured timezone
  end: string;
}

export type WeeklySchedule = Partial<Record<DayKey, BusinessHoursRange[]>>;

function minutesSinceMidnight(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * True if `now` falls inside one of the inbox's configured open ranges for
 * that day, evaluated in the inbox's own timezone (not the server's).
 * `enabled: false` or an unset/malformed schedule always reads as "open" —
 * business hours are opt-in, not a trap that silently closes a fresh inbox.
 */
export function isWithinBusinessHours(
  enabled: boolean,
  timezone: string,
  schedule: WeeklySchedule,
  now: Date = new Date(),
): boolean {
  if (!enabled) return true;

  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
  } catch {
    return true; // an invalid timezone string shouldn't take the widget down
  }

  const weekdayPart = parts.find((p) => p.type === 'weekday')?.value.slice(0, 3).toLowerCase();
  const hourPart = parts.find((p) => p.type === 'hour')?.value;
  const minutePart = parts.find((p) => p.type === 'minute')?.value;
  if (!weekdayPart || hourPart === undefined || minutePart === undefined) return true;

  const dayKey = weekdayPart as DayKey;
  if (!DAY_KEYS.includes(dayKey)) return true;

  const ranges = schedule?.[dayKey];
  if (!ranges || !ranges.length) return false; // day present in schedule but empty = closed

  const nowMinutes = (Number(hourPart) % 24) * 60 + Number(minutePart);
  return ranges.some((range) => {
    const start = minutesSinceMidnight(range.start);
    const end = minutesSinceMidnight(range.end);
    if (start === null || end === null) return false;
    return nowMinutes >= start && nowMinutes < end;
  });
}
