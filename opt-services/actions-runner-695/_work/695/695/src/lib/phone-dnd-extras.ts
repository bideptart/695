/* My Phone, round 2 (5 Oct 2026): two Do Not Disturb extras the owner asked
 * for — "Build all, label honestly".
 *
 *   `call_forwarding.dnd_schedule`     { enabled, days, start, end }
 *   `call_forwarding.priority_callers` { enabled, list: [{ name, number }] }
 *
 * Both are saved with the page's main "Save call handling", through the same
 * mergeCallForwarding → guardLockedFields → buildAccountColumnSave path as
 * `busy_action` and `dnd`. The server stores call_forwarding as sent (only pstn
 * device rows are normalised), so the keys survive — but NOTHING on the server
 * reads them today (checked on prod, 5 Oct 2026). The screen says so with the
 * amber not-applied flag; nothing here may be described as working.
 *
 * The immediate Do Not Disturb switch (`saveConfirmedDnd`) re-reads the record
 * and merges only `dnd`, so it carries both keys through untouched.
 *
 * Pure: no React, no I/O. See tests/phone-dnd-extras-test.cjs.
 */

/* ---- shared -------------------------------------------------------------- */

const isPlainObject = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const parseRecord = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (isPlainObject(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/* ---- Do Not Disturb schedule -------------------------------------------- */

export const DND_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type DndDay = (typeof DND_DAYS)[number];

export const DND_DAY_LABELS: Record<DndDay, { short: string; long: string }> = {
  mon: { short: 'Mon', long: 'Monday' },
  tue: { short: 'Tue', long: 'Tuesday' },
  wed: { short: 'Wed', long: 'Wednesday' },
  thu: { short: 'Thu', long: 'Thursday' },
  fri: { short: 'Fri', long: 'Friday' },
  sat: { short: 'Sat', long: 'Saturday' },
  sun: { short: 'Sun', long: 'Sunday' },
};

export interface DndSchedule {
  enabled: boolean;
  days: DndDay[];
  start: string;
  end: string;
}

export const defaultDndSchedule = (): DndSchedule => ({
  enabled: false,
  days: ['mon', 'tue', 'wed', 'thu', 'fri'],
  start: '18:00',
  end: '08:00',
});

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isTime = (value: unknown): value is string =>
  typeof value === 'string' && TIME_RE.test(value);

/** Days in week order, unknown entries dropped, each once. */
export const sortDays = (days: readonly unknown[]): DndDay[] =>
  DND_DAYS.filter((day) => days.includes(day));

/** The stored value, or safe defaults for anything absent or malformed. */
export const normaliseDndSchedule = (raw: unknown): DndSchedule => {
  const fallback = defaultDndSchedule();
  if (!isPlainObject(raw)) return fallback;
  return {
    enabled: raw.enabled === true,
    days: Array.isArray(raw.days) ? sortDays(raw.days) : fallback.days,
    start: isTime(raw.start) ? raw.start : fallback.start,
    end: isTime(raw.end) ? raw.end : fallback.end,
  };
};

export const toggleDay = (days: readonly DndDay[], day: DndDay): DndDay[] =>
  days.includes(day) ? days.filter((d) => d !== day) : sortDays([...days, day]);

/** True when the range runs past midnight, e.g. 18:00 → 08:00. */
export const isOvernight = (schedule: Pick<DndSchedule, 'start' | 'end'>): boolean =>
  isTime(schedule.start) && isTime(schedule.end) && schedule.end < schedule.start;

/** The one sentence to show under the schedule, or null when it can be saved. */
export const validateDndSchedule = (schedule: DndSchedule): string | null => {
  if (!schedule?.enabled) return null;
  if (!schedule.days?.length) return 'Pick at least one day.';
  if (!isTime(schedule.start) || !isTime(schedule.end)) return 'Enter a start and an end time.';
  if (schedule.start === schedule.end) return 'The start and end times must be different.';
  return null;
};

/* ---- Priority callers ---------------------------------------------------- */

export const PRIORITY_MAX = 20;
export const PRIORITY_NAME_MAX = 30;

export interface PriorityCaller {
  name: string;
  number: string;
}

export interface PriorityCallers {
  enabled: boolean;
  list: PriorityCaller[];
}

export const defaultPriorityCallers = (): PriorityCallers => ({ enabled: false, list: [] });

export const PRIORITY_ERRORS = {
  invalid: 'Enter a valid number, for example +12125550123.',
  duplicate: 'That number is already on your list.',
  full: `You can add up to ${PRIORITY_MAX} priority callers.`,
} as const;

/** Spaces, dashes, dots and brackets removed; nothing else changed. */
export const cleanNumber = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/[\s.()[\]-]/g, '') : '';

export const isValidNumber = (value: unknown): boolean => /^\+?\d{7,15}$/.test(cleanNumber(value));

const digitsOf = (value: string) => value.replace(/\D/g, '');

export const cleanName = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, PRIORITY_NAME_MAX) : '';

/** The stored value, or safe defaults; bad rows dropped, duplicates and overflow too. */
export const normalisePriorityCallers = (raw: unknown): PriorityCallers => {
  if (!isPlainObject(raw)) return defaultPriorityCallers();
  const list: PriorityCaller[] = [];
  const seen = new Set<string>();
  for (const row of Array.isArray(raw.list) ? raw.list : []) {
    if (!isPlainObject(row) || !isValidNumber(row.number)) continue;
    const number = cleanNumber(row.number);
    const key = digitsOf(number);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ name: cleanName(row.name), number });
    if (list.length >= PRIORITY_MAX) break;
  }
  return { enabled: raw.enabled === true, list };
};

export type AddPriorityResult =
  | { ok: true; list: PriorityCaller[] }
  | { ok: false; error: string };

/** Adding one row: the three inline errors, in the order a person meets them. */
export const addPriorityCaller = (
  list: readonly PriorityCaller[],
  name: unknown,
  number: unknown,
): AddPriorityResult => {
  if (!isValidNumber(number)) return { ok: false, error: PRIORITY_ERRORS.invalid };
  const cleaned = cleanNumber(number);
  if (list.some((row) => digitsOf(row.number) === digitsOf(cleaned))) {
    return { ok: false, error: PRIORITY_ERRORS.duplicate };
  }
  if (list.length >= PRIORITY_MAX) return { ok: false, error: PRIORITY_ERRORS.full };
  return { ok: true, list: [...list, { name: cleanName(name), number: cleaned }] };
};

export const removePriorityCaller = (
  list: readonly PriorityCaller[],
  number: string,
): PriorityCaller[] => list.filter((row) => row.number !== number);

/** "+12•••••0123": the first two digits and the last four, bullets between. */
export const maskNumber = (number: string): string => {
  const cleaned = cleanNumber(number);
  const plus = cleaned.startsWith('+') ? '+' : '';
  const digits = digitsOf(cleaned);
  if (digits.length <= 6) return `${plus}${digits}`;
  return `${plus}${digits.slice(0, 2)}${'•'.repeat(digits.length - 6)}${digits.slice(-4)}`;
};

export const callerInitials = (name: string): string => {
  const words = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '#';
  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();
};

export const priorityChip = (value: PriorityCallers): string => {
  if (!value.enabled) return 'Off';
  const n = value.list.length;
  return `${n} ${n === 1 ? 'number' : 'numbers'}`;
};

/* ---- The request pieces -------------------------------------------------- */

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The keys to put in the page's request object, beside `dnd` and `busy_action`.
 *
 * A key is written when the stored record already has it, or when the person
 * has moved it away from the untouched default. So saving My Phone does not add
 * two empty blocks to the record of somebody who never opened either feature,
 * and once a value is stored every later save writes it (including switching
 * it back off).
 */
export const buildDndExtrasPayload = (
  storedCallForwarding: unknown,
  schedule: DndSchedule,
  priority: PriorityCallers,
): { dnd_schedule?: DndSchedule; priority_callers?: PriorityCallers } => {
  const stored = parseRecord(storedCallForwarding);
  const scheduleValue: DndSchedule = {
    enabled: schedule?.enabled === true,
    days: sortDays(schedule?.days || []),
    start: schedule?.start,
    end: schedule?.end,
  };
  const priorityValue = normalisePriorityCallers({
    enabled: priority?.enabled === true,
    list: priority?.list || [],
  });
  const out: { dnd_schedule?: DndSchedule; priority_callers?: PriorityCallers } = {};
  if ('dnd_schedule' in stored || !sameJson(scheduleValue, defaultDndSchedule())) {
    out.dnd_schedule = scheduleValue;
  }
  if ('priority_callers' in stored || !sameJson(priorityValue, defaultPriorityCallers())) {
    out.priority_callers = priorityValue;
  }
  return out;
};
