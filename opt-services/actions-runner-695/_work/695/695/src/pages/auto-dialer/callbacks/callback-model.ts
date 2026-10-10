/* ============================================================
   My callbacks — what a callback row is, read from the calendar task the
   wrap-up screen books.

   Where callbacks live today: booking a callback at wrap-up
   (components/dialpad/components/dialpad-ended-screen.tsx) does two things.
   It writes a calendar TASK (`/api/calendar/event-task/save`, mode CALL, with
   `details.contactName` / `details.contactPhone`) - the reminder - and, on a
   campaign call, it also sets the LEAD to CALLBACK_SCHEDULED with
   `callback_scheduled_date`, which is what makes the dialler offer it again.
   The task is the only one of the two a browser can list
   (`/api/calendar/event-task/list` returns the tasks this person made or is
   assigned to), so this page is built from the tasks. The task does not
   record the campaign, the contact list or the attempt number, so those are
   not shown.

   Pure: rows in, words out. No React, no API.
   ============================================================ */

export type CallbackState = 'due' | 'over' | 'up' | 'done';

export type CallbackRow = {
  id: string;
  raw: any;
  name: string;
  phone: string;
  /** When it is due, or null when the task carries no readable time. */
  at: Date | null;
  /** The zone the time was booked in (the campaign's, else the agent's). */
  zone: string;
  state: CallbackState;
  /** LEAD = booked on a campaign call; QUEUE and CONTACT are not campaign work. */
  source: 'LEAD' | 'QUEUE' | 'CONTACT' | 'OTHER';
  /** Booked as "Anyone on the team" rather than "Call me back". */
  team: boolean;
  note: string;
  /** When it was closed, for "done this week". */
  closedAt: Date | null;
};

const HOUR = 60 * 60 * 1000;

const clean = (value: unknown): string => String(value ?? '').trim();

const asDate = (value: unknown): Date | null => {
  if (value === null || value === undefined || value === '') return null;
  const d = new Date(value as any);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** A calendar task that is a callback: a CALL task, or one carrying a number. */
export const isCallbackTask = (task: any): boolean => {
  if (!task || clean(task.category).toUpperCase() !== 'TASK') return false;
  return clean(task.mode).toUpperCase() === 'CALL' || Boolean(clean(task?.details?.contactPhone));
};

export const callbackRowOf = (task: any, now: Date): CallbackRow => {
  const at = asDate(task?.startTime);
  const done = clean(task?.status).toUpperCase() === 'COMPLETED';
  const diff = at ? at.getTime() - now.getTime() : Infinity;
  const state: CallbackState = done ? 'done' : diff < 0 ? 'over' : diff <= HOUR ? 'due' : 'up';
  const src = clean(task?.source).toUpperCase();
  const name = clean(task?.details?.contactName) || clean(task?.details?.contactPhone) || 'Unnamed contact';
  return {
    id: clean(task?._id),
    raw: task,
    name,
    phone: clean(task?.details?.contactPhone),
    at,
    zone: clean(task?.timezone),
    state,
    source: src === 'LEAD' || src === 'QUEUE' || src === 'CONTACT' ? (src as CallbackRow['source']) : 'OTHER',
    team: /\(team\)/i.test(clean(task?.name)),
    note: clean(task?.description),
    closedAt: done ? asDate(task?.updatedAt) || at : null,
  };
};

const span = (ms: number): string => {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    const rest = mins % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
};

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayDiff = (a: Date, b: Date) => Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / (24 * HOUR));

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** "Today 12:45", "Tomorrow 10:00", "Mon 29 Sep, 10:00" - in the viewer's own time. */
export const whenWords = (at: Date | null, now: Date): string => {
  if (!at) return 'No time saved';
  const d = dayDiff(at, now);
  if (d === 0) return `Today ${hhmm(at)}`;
  if (d === 1) return `Tomorrow ${hhmm(at)}`;
  if (d === -1) return `Yesterday ${hhmm(at)}`;
  const day = at.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day}, ${hhmm(at)}`;
};

/** The same instant in the zone it was booked in, when that is not the viewer's. */
export const bookedZoneWords = (at: Date | null, zone: string, browserZone: string): string => {
  if (!at) return '';
  if (!zone || zone === browserZone) return 'your time';
  try {
    const t = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    }).format(at);
    return `${t} in ${zone}`;
  } catch {
    return 'your time';
  }
};

/** "Due in 20 min", "1 h 12 min late", "In 3 days", "Done". */
export const dueWords = (row: CallbackRow, now: Date): string => {
  if (row.state === 'done') return 'Done';
  if (!row.at) return 'No time saved';
  const diff = row.at.getTime() - now.getTime();
  if (row.state === 'over') return `${span(-diff)} late`;
  if (row.state === 'due') return `Due in ${span(diff)}`;
  const d = dayDiff(row.at, now);
  if (d === 0) return `In ${span(diff)}`;
  if (d === 1) return 'Tomorrow';
  return `In ${d} days`;
};

export const STATE_PILL: Record<CallbackState, { label: string; tone?: 'acc' | 'bad' | 'ok' }> = {
  due: { label: 'Due soon', tone: 'acc' },
  over: { label: 'Overdue', tone: 'bad' },
  up: { label: 'Upcoming' },
  done: { label: 'Done', tone: 'ok' },
};

export const SOURCE_WORDS: Record<CallbackRow['source'], string> = {
  LEAD: 'Campaign lead',
  QUEUE: 'Queue call',
  CONTACT: 'Direct call',
  OTHER: 'Call',
};

/** Monday 00:00 of this week, local. */
export const startOfWeek = (now: Date): Date => {
  const d = startOfDay(now);
  const back = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - back);
  return d;
};

/** An instant written as wall-clock time in a zone: "2026-10-09 14:30:00".
    The calendar API reads `startTime` as local time in `timezone`. */
export const wallTimeIn = (at: Date, zone: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(zone ? { timeZone: zone } : {}),
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
};

/** The quick choices in the move dialog, computed from now. */
export const quickTimes = (now: Date): Array<{ key: string; label: string; at: Date }> => {
  const inHours = (h: number) => {
    const d = new Date(now.getTime() + h * HOUR);
    d.setSeconds(0, 0);
    return d;
  };
  const tomorrow = startOfDay(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  const monday = startOfDay(now);
  monday.setDate(monday.getDate() + (((8 - monday.getDay()) % 7) || 7));
  monday.setHours(10, 0, 0, 0);
  return [
    { key: 'h1', label: 'In 1 hour', at: inHours(1) },
    { key: 'h2', label: 'In 2 hours', at: inHours(2) },
    { key: 'tom', label: 'Tomorrow 10:00', at: tomorrow },
    { key: 'mon', label: 'Monday 10:00', at: monday },
  ];
};

export const MAX_AHEAD_MS = 30 * 24 * HOUR;
