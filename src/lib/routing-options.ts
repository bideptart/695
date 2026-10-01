/* Open and closed as two routing configurations, and the one function that says
   which is in force. Every rule here mirrors business_hours_state() in the live
   dialplan on 181 line by line, including the rule that carries the weight:
   anything uncertain answers "open", because a wrong "closed" sends a real
   caller to voicemail on a working day and nobody finds out for a week. */

export const ROUTING_OBJECT_TYPES = ['office', 'department', 'contact_centre'] as const;
export type RoutingObjectType = (typeof ROUTING_OBJECT_TYPES)[number];

export type RoutingState = 'open' | 'closed';
export type RoutingReason = 'hours' | 'holiday' | 'override';

/* Where a caller goes. `type` is one of the FORWARD_TYPES the editors already
   use (EXTENSION, VOICEMAIL, IVR, QUEUE, DEPARTMENT, PHONE, HANGUP). */
export interface RoutingDestination {
  type: string;
  value: string;
  label?: string;
}

export type FirstActionKind = 'MENU' | 'RING_OPERATORS';

export interface RoutingConfiguration {
  first_action: FirstActionKind;
  /* Only read when first_action is MENU. */
  menu: RoutingDestination | null;
  /* Only read when first_action is RING_OPERATORS. Extensions, as the bridge needs. */
  operators: string[];
  ring_strategy: string;
  /* Where the caller goes when the first action produces no answer. */
  fallback: RoutingDestination | null;
}

export interface RoutingOptions {
  open?: RoutingConfiguration | null;
  closed?: RoutingConfiguration | null;
  /* Holidays select the closed configuration. Kept explicit so an admin can see it. */
  holidays_follow?: RoutingState;
}

/* What readRoutingOptions returns: both halves present, each either a complete
   configuration or an explicit null meaning "nothing is set for that state". */
export interface ResolvedRoutingOptions {
  open: RoutingConfiguration | null;
  closed: RoutingConfiguration | null;
  holidays_follow: RoutingState;
}

export interface HolidayHit {
  title: string;
  from: string;
  to: string;
  repeats_yearly?: boolean;
  open_from?: string;
  open_until?: string;
}

export interface ResolveRoutingInput {
  objectType: RoutingObjectType;
  objectId: string;
  at?: Date;
  /* The object's own clock. Falls back to hours.regional.timezone.value. */
  timezone?: string | null;
  /* The stored operational_hours block: { type, value, holidays, regional }. */
  hours?: any;
  /* Extra holidays from the company calendar, merged with hours.holidays. */
  extraHolidays?: any[];
  routing?: any;
  /* A manual "we are closed now" switch, when one is ever added. */
  override?: RoutingState | null;
}

export interface RoutingResolution {
  state: RoutingState;
  reason: RoutingReason;
  /* Null means "this object has no configuration for that state" — behave
     exactly as the platform does today. */
  configuration: RoutingConfiguration | null;
  holiday: HolidayHit | null;
  /* The one line the dialplan generator logs per decision. */
  logLine: string;
}

export const DAY_ORDER = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;

export const DEFAULT_RING_STRATEGY = 'ring_all';

const isObject = (value: any): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/* "09:30" -> 570. Anything unparseable is null, which the callers read as
   "unknown" rather than as midnight. */
export const parseHhmm = (value: any): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return null;
  const text = String(value ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

/* "2026-12-25", "2026-12-25T00:00:00Z" and "25/12/2026" all mean the same day.
   Returns the y-m-d triple, never a Date, so no zone can shift it. */
export const parseDay = (value: any): [number, number, number] | null => {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  const slashed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (slashed) return [Number(slashed[3]), Number(slashed[2]), Number(slashed[1])];
  return null;
};

const dayNumber = (day: [number, number, number]): number =>
  day[0] * 10000 + day[1] * 100 + day[2];

export interface LocalClock {
  year: number;
  month: number;
  day: number;
  minutes: number;
  weekday: number;
}

/* The wall clock in a named zone, DST included, via Intl rather than arithmetic. */
export const localClock = (at: Date, timezone: string | null): LocalClock | null => {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    });
    const parts: Record<string, string> = {};
    formatter.formatToParts(at).forEach((part) => {
      parts[part.type] = part.value;
    });
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const weekdayIndex = names.indexOf(parts.weekday);
    if (weekdayIndex < 0) return null;
    const hour = Number(parts.hour) % 24;
    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      minutes: hour * 60 + Number(parts.minute),
      weekday: (weekdayIndex + 6) % 7,
    };
  } catch {
    return null;
  }
};

/* How far ahead of UTC a named zone is at a given instant, in minutes. */
export const zoneOffsetMinutes = (at: Date, timezone: string | null): number | null => {
  const clock = localClock(at, timezone);
  if (!clock) return null;
  const asUtc = Date.UTC(clock.year, clock.month - 1, clock.day) + clock.minutes * 60_000;
  return Math.round((asUtc - at.getTime()) / 60_000);
};

const WALL_CLOCK = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/;

/* The instant at which a named zone's wall clock reads the given local time.
 *
 * A `datetime-local` input yields a bare wall-clock string with no zone, and
 * `new Date(...)` on it silently means "in the browser's zone". An admin in
 * Mumbai testing a New York office is then asking about a different moment
 * than the one they typed. This reads the string in the OBJECT's zone instead.
 *
 * The two awkward days of the year are handled the way a calendar does: a time
 * inside a spring-forward gap does not exist, so the clock jumps past it, and a
 * time inside an autumn overlap happens twice, so the first one is taken.
 */
export const wallClockToInstant = (wall: any, timezone: string | null): Date | null => {
  const match = WALL_CLOCK.exec(String(wall ?? '').trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1, 6).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const asIfUtc = Date.UTC(year, month - 1, day, hour, minute);
  if (!isKnownTimezone(timezone)) return new Date(asIfUtc);

  const wanted = Date.UTC(year, month - 1, day) + (hour * 60 + minute) * 60_000;
  const reproduces = (candidate: Date): boolean => {
    const clock = localClock(candidate, timezone);
    if (!clock) return false;
    return Date.UTC(clock.year, clock.month - 1, clock.day) + clock.minutes * 60_000 === wanted;
  };

  const firstOffset = zoneOffsetMinutes(new Date(asIfUtc), timezone);
  if (firstOffset === null) return new Date(asIfUtc);
  const first = new Date(asIfUtc - firstOffset * 60_000);
  const secondOffset = zoneOffsetMinutes(first, timezone);
  if (secondOffset === null || secondOffset === firstOffset) return first;
  const second = new Date(asIfUtc - secondOffset * 60_000);

  const firstWorks = reproduces(first);
  const secondWorks = reproduces(second);
  /* Both work: the hour ran twice, so take the earlier of them. */
  if (firstWorks && secondWorks) return new Date(Math.min(first.getTime(), second.getTime()));
  if (firstWorks) return first;
  if (secondWorks) return second;
  /* Neither works: the clock skipped this time, so land just past the gap. */
  return new Date(Math.max(first.getTime(), second.getTime()));
};

export const isKnownTimezone = (timezone: any): boolean => {
  const name = String(timezone ?? '').trim();
  if (!name) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
};

const readHolidayList = (hours: any, extra?: any[]): any[] => {
  const own = isObject(hours) && Array.isArray(hours.holidays) ? hours.holidays : [];
  const more = Array.isArray(extra) ? extra : [];
  return own.concat(more);
};

/* The holiday covering this local date, or null. A range is inclusive at both
   ends, a yearly holiday ignores the year, and anything unreadable is skipped
   rather than turned into a closed day by accident. */
export const findHoliday = (holidays: any[], clock: LocalClock): HolidayHit | null => {
  const today = dayNumber([clock.year, clock.month, clock.day]);
  const todayMd = clock.month * 100 + clock.day;

  for (const entry of holidays) {
    let from: [number, number, number] | null = null;
    let to: [number, number, number] | null = null;
    let repeats = false;
    let openFrom: any = null;
    let openUntil: any = null;
    let title = '';

    if (typeof entry === 'string') {
      from = parseDay(entry);
      to = from;
    } else if (isObject(entry)) {
      title = String(entry.title ?? entry.name ?? '');
      openFrom = entry.open_from;
      openUntil = entry.open_until;
      repeats = entry.repeats_yearly === true || entry.repeats === true;
      for (const key of ['from', 'date', 'day', 'start']) {
        from = parseDay(entry[key]);
        if (from) break;
      }
      for (const key of ['to', 'till', 'end']) {
        to = parseDay(entry[key]);
        if (to) break;
      }
      if (from && !to) to = from;
    }

    if (!from || !to) continue;
    if (dayNumber(to) < dayNumber(from)) continue;

    const hit = repeats
      ? (() => {
          const fromMd = from[1] * 100 + from[2];
          const toMd = to[1] * 100 + to[2];
          return fromMd <= toMd
            ? todayMd >= fromMd && todayMd <= toMd
            : todayMd >= fromMd || todayMd <= toMd;
        })()
      : today >= dayNumber(from) && today <= dayNumber(to);

    if (!hit) continue;
    return {
      title,
      from: `${from[0]}-${String(from[1]).padStart(2, '0')}-${String(from[2]).padStart(2, '0')}`,
      to: `${to[0]}-${String(to[1]).padStart(2, '0')}-${String(to[2]).padStart(2, '0')}`,
      repeats_yearly: repeats,
      ...(openFrom ? { open_from: String(openFrom) } : {}),
      ...(openUntil ? { open_until: String(openUntil) } : {}),
    };
  }
  return null;
};

const insidePeriod = (minutes: number, start: number, end: number): boolean =>
  start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;

export type HoursState = 'open' | 'closed' | 'unknown';

export interface HoursVerdict {
  state: HoursState;
  holiday: HolidayHit | null;
}

/* Is this object open right now: open, closed, or unknown. Unknown is the
   answer for no hours, an unusable timezone and unparseable times, and it
   never diverts a call. */
export const hoursState = (
  hours: any,
  options: { at?: Date; timezone?: string | null; extraHolidays?: any[] } = {},
): HoursVerdict => {
  const at = options.at ?? new Date();
  const settings = isObject(hours) ? hours : {};
  const holidays = readHolidayList(settings, options.extraHolidays);

  const declared =
    String(options.timezone ?? '').trim() ||
    String(settings?.regional?.timezone?.value ?? '').trim();
  const timezone = isKnownTimezone(declared) ? declared : null;

  if (!Object.keys(settings).length && !holidays.length) {
    return { state: 'unknown', holiday: null };
  }

  /* A whole-day holiday only needs today's date, so an unusable timezone falls
     back to UTC here rather than abandoning the check. */
  const holidayClock = localClock(at, timezone || 'UTC');
  if (!holidayClock) return { state: 'unknown', holiday: null };

  const holiday = findHoliday(holidays, holidayClock);
  if (holiday) {
    const start = parseHhmm(holiday.open_from);
    const end = parseHhmm(holiday.open_until);
    if (start !== null && end !== null && start !== end) {
      return {
        state: insidePeriod(holidayClock.minutes, start, end) ? 'open' : 'closed',
        holiday,
      };
    }
    return { state: 'closed', holiday };
  }

  const kind = String(settings.type ?? '').trim().toLowerCase();
  if (!kind) return { state: 'unknown', holiday: null };
  if (kind === '24_hours' || kind === '24hours' || kind === '24') {
    return { state: 'open', holiday: null };
  }
  if (kind !== 'weekly') return { state: 'unknown', holiday: null };
  if (!timezone) return { state: 'unknown', holiday: null };

  const clock = localClock(at, timezone);
  if (!clock) return { state: 'unknown', holiday: null };

  const day = settings?.value?.[DAY_ORDER[clock.weekday]];
  if (!isObject(day) || !Object.keys(day).length) return { state: 'unknown', holiday: null };
  if (!day.open) return { state: 'closed', holiday: null };

  /* Split hours: the day is open if now falls in ANY period. A period that will
     not parse is skipped rather than closing the day. */
  if (Array.isArray(day.periods) && day.periods.length) {
    for (const period of day.periods) {
      if (!isObject(period)) continue;
      const start = parseHhmm(period.start);
      const end = parseHhmm(period.end);
      if (start === null || end === null || start === end) continue;
      if (insidePeriod(clock.minutes, start, end)) return { state: 'open', holiday: null };
    }
    return { state: 'closed', holiday: null };
  }

  const start = parseHhmm(day.start);
  const end = parseHhmm(day.end);
  if (start === null || end === null || start === end) return { state: 'unknown', holiday: null };
  return { state: insidePeriod(clock.minutes, start, end) ? 'open' : 'closed', holiday: null };
};

const isDestination = (value: any): value is RoutingDestination =>
  isObject(value) && !!String(value.type ?? '').trim() && !!String(value.value ?? '').trim();

/* A stored half of routing_options, or null when the admin has configured
   nothing for that state. Null is what keeps today's behaviour intact. */
export const readConfiguration = (raw: any): RoutingConfiguration | null => {
  if (!isObject(raw)) return null;
  const operators = Array.isArray(raw.operators)
    ? raw.operators
        .map((item: any) => {
          const raw = isObject(item) ? (item.value ?? item.extension) : item;
          return raw === null || raw === undefined ? '' : String(raw).trim();
        })
        .filter(Boolean)
    : [];
  const menu = isDestination(raw.menu) ? { ...raw.menu } : null;
  const fallback = isDestination(raw.fallback) ? { ...raw.fallback } : null;
  const declared = String(raw.first_action ?? '').trim().toUpperCase();
  const first: FirstActionKind = declared === 'MENU' ? 'MENU' : 'RING_OPERATORS';

  if (first === 'MENU' && !menu && !fallback) return null;
  if (first === 'RING_OPERATORS' && !operators.length && !fallback) return null;

  return {
    first_action: first,
    menu,
    operators,
    ring_strategy: String(raw.ring_strategy ?? '').trim() || DEFAULT_RING_STRATEGY,
    fallback,
  };
};

export const readRoutingOptions = (raw: any): ResolvedRoutingOptions | null => {
  if (!isObject(raw)) return null;
  const open = readConfiguration(raw.open);
  const closed = readConfiguration(raw.closed);
  if (!open && !closed) return null;
  const follow = String(raw.holidays_follow ?? '').trim().toLowerCase();
  return {
    open,
    closed,
    holidays_follow: follow === 'open' ? 'open' : 'closed',
  };
};

/* The one decision. Nothing in here reads a clock of its own, so a screen can
   ask "what would happen at 2am?" and get the same answer the switch would. */
export const resolveRouting = (input: ResolveRoutingInput): RoutingResolution => {
  const at = input.at ?? new Date();
  const options = readRoutingOptions(input.routing);
  const verdict = hoursState(input.hours, {
    at,
    timezone: input.timezone ?? null,
    extraHolidays: input.extraHolidays,
  });

  let state: RoutingState;
  let reason: RoutingReason;

  if (input.override === 'open' || input.override === 'closed') {
    state = input.override;
    reason = 'override';
  } else if (verdict.holiday) {
    state = options?.holidays_follow === 'open' ? 'open' : 'closed';
    reason = 'holiday';
  } else {
    /* unknown never diverts: no hours set means always open. */
    state = verdict.state === 'closed' ? 'closed' : 'open';
    reason = 'hours';
  }

  const configuration = (state === 'closed' ? options?.closed : options?.open) ?? null;

  return {
    state,
    reason,
    configuration,
    holiday: verdict.holiday,
    logLine: `routing-config resolved object=${input.objectType}:${input.objectId} state=${state} reason=${reason}`,
  };
};

/* The one closed-hours destination three editors already save, read as a closed
   configuration. This is what stops C13 becoming a second, competing system:
   an object that has only the old field opens with that field already filled in
   on the Closed side, and the eight live queues that use it keep their answer. */
export const routingFromLegacyHours = (hours: any): RoutingOptions | null => {
  const node = isObject(hours) ? hours : {};
  const action = isObject(node.closed_hour_action) ? node.closed_hour_action : null;
  if (!action || action.enabled !== true) return null;

  /* Both spellings are in the database: the form keeps {label,value} objects,
     the saved record keeps flat strings beside a *_label. */
  const pick = (value: any, label: any): string =>
    String(isObject(value) ? (value.value ?? '') : (value ?? label ?? '')).trim();
  const type = pick(action.type, action.type_label).toUpperCase();
  const target = pick(action.value, action.value_label);
  const label = String(
    (isObject(action.value) ? action.value.label : null) ?? action.value_label ?? action.label ?? '',
  ).trim();
  if (!type || !target) return null;

  return {
    open: null,
    closed: {
      first_action: 'RING_OPERATORS',
      menu: null,
      operators: [],
      ring_strategy: DEFAULT_RING_STRATEGY,
      fallback: { type, value: target, ...(label ? { label } : {}) },
    },
    holidays_follow: 'closed',
  };
};

/* What an editor should open with: the new field when it exists, otherwise the
   old one read as a closed configuration, otherwise nothing at all. */
export const initialRoutingOptions = (stored: any, hours: any): RoutingOptions | null =>
  readRoutingOptions(stored) ?? routingFromLegacyHours(hours);

/* Plain English for the screen, so an admin can read what they have set without
   having to reason about an absence. */
export const describeClosed = (routing: any): string => {
  const options = readRoutingOptions(routing);
  const closed = options?.closed;
  if (!closed) return 'Nothing is set for closed hours, so callers are treated exactly as they are now.';
  const where = (destination: RoutingDestination | null): string =>
    destination ? destination.label || `${destination.type} ${destination.value}` : '';

  if (closed.first_action === 'MENU') {
    const menu = where(closed.menu);
    const after = where(closed.fallback);
    return menu
      ? `Callers hear the menu ${menu}${after ? `, and go to ${after} if they choose nothing` : ''}.`
      : `Callers go to ${after || 'the fallback'}.`;
  }
  const count = closed.operators.length;
  const after = where(closed.fallback);
  if (!count) return `Nobody is rung; callers go straight to ${after || 'the fallback'}.`;
  return `${count} ${count === 1 ? 'person is' : 'people are'} rung (${closed.ring_strategy})${
    after ? `, then ${after} if nobody answers` : ''
  }.`;
};
