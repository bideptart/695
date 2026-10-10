/* Is Do Not Disturb on for me right now, and why? (9 Oct 2026)
 *
 * There are three ways to be on Do Not Disturb, and until now the screen only
 * knew about one of them:
 *
 *   status    - "Do not disturb" chosen as your presence (Directory > People);
 *               stored as `call_forwarding.status`, broadcast to colleagues
 *   switch    - the Do Not Disturb switch on My Phone (`call_forwarding.dnd`)
 *   schedule  - the Do Not Disturb schedule on My Phone, while it is in force
 *               (`call_forwarding.dnd_schedule`)
 *
 * The switch and the schedule send callers to voicemail exactly as the status
 * does (dialplan_service.py person_call_plan), but the avatar kept its green
 * "Available" dot, so people did not know their calls were being held back.
 *
 * `scheduleWindow` is the same test the switch makes (server/services-104/
 * dnd-priority/dnd_priority.py dnd_schedule_active), so the screen and the
 * phone system agree on when the schedule is in force:
 *   - judged in the person's own timezone, `settings.operational_hours.
 *     regional.timezone.value`; no timezone, or one that will not resolve,
 *     means NOT in force (the switch does not guess, so neither do we);
 *   - days name the day a period STARTS: Mon 18:00 -> 08:00 covers Monday
 *     evening and the small hours of Tuesday;
 *   - start inclusive, end exclusive; start equal to end is never in force.
 *
 * Pure: no React, no I/O. See tests/my-dnd-state-test.cjs.
 */

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const WEEKDAY_INDEX: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };

const isPlainObject = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseRecord = (value: unknown): Record<string, any> => {
  if (isPlainObject(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const minutesOf = (value: unknown): number | null => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? h * 60 + m : null;
};

/** The person's own timezone name, or '' when none is set. */
export const personTimezone = (settings: unknown): string => {
  const regional = parseRecord(parseRecord(parseRecord(settings).operational_hours).regional);
  const tz = regional.timezone;
  return String((isPlainObject(tz) ? tz.value : tz) ?? '').trim();
};

/** Weekday (0 = Monday) and minute of the day in `timeZone`, or null. */
export const localClock = (
  timeZone: string,
  now: Date,
): { day: number; minute: number } | null => {
  if (!timeZone) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const day = WEEKDAY_INDEX[get('weekday')];
    const hour = Number(get('hour')) % 24;
    const minute = Number(get('minute'));
    if (day === undefined || Number.isNaN(hour) || Number.isNaN(minute)) return null;
    return { day, minute: hour * 60 + minute };
  } catch {
    // An unknown zone name: Intl throws a RangeError.
    return null;
  }
};

export interface ScheduleWindow {
  /** True while the schedule is in force. */
  active: boolean;
  /** "HH:MM", the stored end time, when active. */
  until: string | null;
}

const OFF: ScheduleWindow = { active: false, until: null };

/** Whether the stored schedule is in force at `now`, as the switch judges it. */
export const scheduleWindow = (
  callForwarding: unknown,
  settings: unknown,
  now: Date = new Date(),
): ScheduleWindow => {
  const block = parseRecord(parseRecord(callForwarding).dnd_schedule);
  if (block.enabled !== true) return OFF;
  const days = (Array.isArray(block.days) ? block.days : []).filter((d: unknown) =>
    (DAYS as readonly unknown[]).includes(d),
  );
  const start = minutesOf(block.start);
  const end = minutesOf(block.end);
  if (!days.length || start === null || end === null || start === end) return OFF;
  const clock = localClock(personTimezone(settings), now);
  if (!clock) return OFF;
  const today = DAYS[clock.day];
  const yesterday = DAYS[(clock.day + 6) % 7];
  const active =
    start < end
      ? days.includes(today) && clock.minute >= start && clock.minute < end
      : (days.includes(today) && clock.minute >= start) ||
        (days.includes(yesterday) && clock.minute < end);
  return active ? { active, until: String(block.end).slice(0, 5) } : OFF;
};

export type DndSource = 'status' | 'switch' | 'schedule';

export interface MyDndState {
  on: boolean;
  source: DndSource | null;
  /** "HH:MM" when the schedule is the reason. */
  until: string | null;
}

const switchIsOn = (dnd: unknown): boolean =>
  dnd === true || (isPlainObject(dnd) && dnd.enabled === true);

/**
 * Do Not Disturb as the phone system applies it to a call straight to you.
 * The reasons are checked in the switch's own order: presence, then the My
 * Phone switch, then the schedule.
 */
export const myDndState = (input: {
  callForwarding: unknown;
  settings: unknown;
  presence?: string | null;
  now?: Date;
}): MyDndState => {
  const presence = String(input.presence ?? '').trim().toLowerCase();
  if (['dnd', 'do_not_disturb', 'do-not-disturb'].includes(presence)) {
    return { on: true, source: 'status', until: null };
  }
  const record = parseRecord(input.callForwarding);
  if (switchIsOn(record.dnd)) return { on: true, source: 'switch', until: null };
  const window = scheduleWindow(record, input.settings, input.now ?? new Date());
  if (window.active) return { on: true, source: 'schedule', until: window.until };
  return { on: false, source: null, until: null };
};

/** "11:20" -> "11:20 AM"; anything unreadable is returned as it came. */
export const clockLabel = (hhmm: string | null): string => {
  const minutes = minutesOf(hhmm);
  if (minutes === null) return String(hhmm ?? '');
  const h = Math.floor(minutes / 60);
  const m = String(minutes % 60).padStart(2, '0');
  return `${((h + 11) % 12) + 1}:${m} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Why Do Not Disturb is on, in a few words, for a tooltip or a status line. */
export const dndReason = (state: MyDndState): string | null => {
  if (!state.on) return null;
  if (state.source === 'switch') return 'Turned on in My Phone';
  if (state.source === 'schedule')
    return state.until ? `On a schedule until ${clockLabel(state.until)}` : 'On a schedule';
  return null;
};
