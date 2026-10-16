/* ============================================================
   My callbacks — what a callback row is.

   Two records stand behind a callback booked at wrap-up
   (components/dialpad/components/dialpad-ended-screen.tsx):

   - the LEAD (campaign-api `campaign_number`), on a campaign call only:
     `requestStatus: CALLBACK_SCHEDULED`, `startExecutionDate` (when the
     dialler offers it again) and `ownerExtension` (who gets it; empty = the
     team). This is what the dialler reads.
   - a calendar TASK (`/api/calendar/event-task/save`, mode CALL), the
     reminder: `details.contactName` / `details.contactPhone`, the booking's
     `sipCallId`. It does not carry the lead's id.

   With campaign-api's callbacks routes (server/services-104/
   apply-campaign-callbacks.sh, `callbacks/list | reschedule | pass`) a
   campaign callback is read from, moved on and handed on through the LEAD;
   the reminder is matched to it by phone number and time and moved along
   with it. Without them (a server that has not had the update) the page
   falls back to the reminders alone, and says so.

   Pure: rows in, words out. No React, no API.
   ============================================================ */

export type CallbackState = 'due' | 'over' | 'up' | 'done';

/** One campaign callback as campaign-api's `callbacks/list` returns it. */
export type LeadCallback = {
  id: string;
  campaignId: string;
  contactName: string;
  contactNumber: string;
  at: string | null;
  ownerExtension: string | null;
  ownerName: string | null;
  ownerUuid: string | null;
  bookedBy: string | null;
  bookedByName: string | null;
  passedBy: string | null;
  passedByName: string | null;
  /** The lead's status in the dialler; `closed` when it is not a waiting callback. */
  requestStatus?: string | null;
  closed?: boolean;
  attempts: number;
  attemptsLeft: number;
  note: string;
  heldBy: string | null;
  lastChange: {
    at: string | null;
    by: string | null;
    byName: string | null;
    action: 'moved' | 'team' | 'given' | 'rebooked' | string | null;
    text: string | null;
  } | null;
};

export type CallbackMember = { user_uuid: string; name: string; extension: string | null };

export type CallbackCampaign = {
  id: string;
  name: string;
  dialMethod: string | null;
  campaignStatus?: string | null;
  timezone: string | null;
  agentOwnedRecords: boolean;
  members: CallbackMember[];
};

export type CallbackList = {
  scope: 'mine' | 'team' | 'phone';
  reach: 'company' | 'own';
  me: { user_uuid: string; extension: string };
  rows: LeadCallback[];
  campaigns: CallbackCampaign[];
  truncated?: boolean;
  /** A number lookup: leads with this number on campaigns the caller is not on. */
  elsewhere?: number;
};

export type CallbackMe = { uuid: string; extension: string };

export type CallbackRow = {
  /** Unique in the list: the lead's id for a campaign callback, else the task's. */
  id: string;
  /** The calendar reminder (the task), when there is one. */
  raw: any;
  /** 'lead' = read from the dialler's lead; 'task' = the reminder alone. */
  kind: 'lead' | 'task';
  /** The task's id, when there is a reminder. */
  taskId: string | null;
  lead: LeadCallback | null;
  campaign: CallbackCampaign | null;
  /** Whose it is, for a lead: me, the team (no owner), or someone else. */
  owner: 'me' | 'team' | 'other' | null;
  ownerName: string;
  passedByMe: boolean;
  bookedByMe: boolean;
  /** I am on its campaign's team. */
  onTeam: boolean;
  /** A campaign reminder whose lead is no longer waiting for me in the dialler. */
  stale: boolean;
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
    kind: 'task',
    taskId: clean(task?._id) || null,
    lead: null,
    campaign: null,
    owner: null,
    ownerName: '',
    passedByMe: false,
    bookedByMe: false,
    onTeam: false,
    stale: false,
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

/* ---- campaign callbacks, read from the lead ------------------------------ */

const stateAt = (at: Date | null, now: Date): CallbackState => {
  const diff = at ? at.getTime() - now.getTime() : Infinity;
  return diff < 0 ? 'over' : diff <= HOUR ? 'due' : 'up';
};

/** The last nine digits, so "+91 98200 12345" and "09820012345" agree. */
export const phoneKey = (value: unknown): string => {
  const digits = clean(value).replace(/\D/g, '');
  return digits.length > 9 ? digits.slice(-9) : digits;
};

export const leadRowOf = (
  lead: LeadCallback,
  campaign: CallbackCampaign | null,
  me: CallbackMe,
  now: Date,
  task: any = null,
): CallbackRow => {
  const at = asDate(lead.at);
  const ownerExt = clean(lead.ownerExtension);
  const owner: CallbackRow['owner'] = !ownerExt ? 'team' : me.extension && ownerExt === me.extension ? 'me' : 'other';
  const onTeam = Boolean(campaign?.members?.some((m) => clean(m.user_uuid) === me.uuid));
  const name = clean(lead.contactName) || clean(lead.contactNumber) || 'Unnamed contact';
  return {
    id: lead.id,
    raw: task,
    kind: 'lead',
    taskId: task ? clean(task._id) || null : null,
    lead,
    campaign,
    owner,
    ownerName: owner === 'team' ? '' : clean(lead.ownerName) || `Extension ${ownerExt}`,
    passedByMe: Boolean(me.uuid && clean(lead.passedBy) === me.uuid),
    bookedByMe: Boolean(me.uuid && clean(lead.bookedBy) === me.uuid),
    onTeam,
    stale: false,
    name,
    phone: clean(lead.contactNumber),
    at,
    zone: clean(campaign?.timezone) || clean(task?.timezone),
    state: stateAt(at, now),
    source: 'LEAD',
    team: owner === 'team',
    note: clean(lead.note) || clean(task?.description),
    closedAt: null,
  };
};

/**
 * The page's rows. With the dialler's list (`list`, null when the server
 * has not had the update) campaign callbacks come from the leads, each
 * carrying its matching reminder; open campaign reminders with no lead left
 * are marked stale. Queue and direct-call callbacks, and every closed
 * reminder, come from the tasks. Without the list it is the tasks alone.
 * The Team scope lists leads only.
 */
export const mergeCallbacks = (
  tasks: any[],
  list: CallbackList | null,
  me: CallbackMe,
  now: Date,
  scope: 'mine' | 'team' = 'mine',
): CallbackRow[] => {
  const taskRows = tasks.filter(isCallbackTask).map((t) => callbackRowOf(t, now));
  if (!list) return scope === 'team' ? [] : taskRows;
  const campaigns = new Map(list.campaigns.map((c) => [c.id, c]));
  const openLeadTasks = taskRows.filter((r) => r.source === 'LEAD' && r.state !== 'done');
  const used = new Set<string>();
  const leadRows = list.rows.map((lead) => {
    const key = phoneKey(lead.contactNumber);
    const at = asDate(lead.at)?.getTime() ?? 0;
    let best: CallbackRow | null = null;
    if (key) {
      openLeadTasks.forEach((r) => {
        if (used.has(r.id) || phoneKey(r.phone) !== key) return;
        if (!best || Math.abs((r.at?.getTime() ?? 0) - at) < Math.abs((best.at?.getTime() ?? 0) - at)) best = r;
      });
    }
    const matched = best as CallbackRow | null;
    if (matched) used.add(matched.id);
    return leadRowOf(lead, campaigns.get(lead.campaignId) || null, me, now, matched ? matched.raw : null);
  });
  if (scope === 'team') return leadRows;
  const rest = taskRows
    .filter((r) => !used.has(r.id))
    .map((r) => (r.source === 'LEAD' && r.state !== 'done' ? { ...r, stale: true } : r));
  return [...leadRows, ...rest];
};

/** Who may move it or hand it on, as campaign-api decides: '' when allowed. */
export const changeRefusal = (row: CallbackRow, reach: 'company' | 'own'): string => {
  if (row.kind !== 'lead') return '';
  if (reach === 'company') return '';
  if (row.owner === 'me' || row.passedByMe || (row.owner === 'team' && row.bookedByMe)) return '';
  return 'Only its owner, or a supervisor, can change this callback.';
};

/** "attempt 2 of 3" - calls made, of all it may have. */
export const attemptWords = (lead: LeadCallback | null): string => {
  if (!lead) return '';
  const made = Number(lead.attempts) || 0;
  const all = made + (Number(lead.attemptsLeft) || 0);
  if (!all) return '';
  return `attempt ${made} of ${all}`;
};

/** The last change, in the row's words. */
export const lastChangeWords = (row: CallbackRow, now: Date): string => {
  const c = row.lead?.lastChange;
  if (!c || !c.action) return '';
  const by = clean(c.byName) || 'someone';
  if (c.action === 'moved') return `Moved to ${whenWords(row.at, now)} by ${by}`;
  if (c.action === 'team') return `Passed to the ${row.campaign?.name || 'campaign'} team by ${by}`;
  if (c.action === 'given') return `Given to ${row.ownerName || 'a teammate'} by ${by}`;
  if (c.action === 'rebooked') return `Booked back into the dialler by ${by}`;
  return '';
};

/** Whether the campaign's dialler rings by itself (Progressive / Predictive). */
export const serverDials = (campaign: CallbackCampaign | null): boolean => {
  const m = clean(campaign?.dialMethod).toUpperCase();
  return m === 'PROGRESSIVE' || m === 'PREDICTIVE';
};

/** Where a lead stands in the dialler, in words (for a reminder that outlived it). */
export const leadStatusWords = (status: unknown): string => {
  switch (clean(status).toUpperCase()) {
    case 'CALLBACK_SCHEDULED':
      return 'Waiting as a callback';
    case 'SCHEDULED':
      return 'Waiting in the list';
    case 'IN_PROCESS':
      return 'Being called now';
    case 'COMPLETED':
      return 'Finished';
    case 'ATTEMPT_LIMIT_EXHAUSTED':
      return 'Out of attempts';
    case 'ERROR':
      return 'Parked after calls that did not get through';
    case 'NO_CONSENT':
      return 'Waiting for consent';
    case 'PAUSED':
      return 'Paused';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return clean(status) || 'Unknown';
  }
};

/** Why a re-booked callback may still not ring soon: its campaign is not running. */
export const campaignNotRunningWords = (campaign: CallbackCampaign | null): string => {
  const s = clean(campaign?.campaignStatus).toUpperCase();
  const name = campaign?.name || 'Its campaign';
  if (s === 'COMPLETED' || s === 'COMPLETE') return `${name} has finished: the dialler offers it only once a supervisor starts the campaign again.`;
  if (s === 'PAUSE' || s === 'PAUSED') return `${name} is paused: the dialler offers it when the campaign runs again.`;
  if (s === 'NEW') return `${name} has not been started yet: the dialler offers it once it runs.`;
  return '';
};
