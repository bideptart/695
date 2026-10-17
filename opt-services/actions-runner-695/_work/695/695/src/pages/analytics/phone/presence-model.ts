import { getAgentLiveState, getCallerId } from '@/pages/performance/agent-rows';
import { getMonitoringCallTimestamp, getMonitoringMemberValue } from '@/pages/monitoring/live-call-helpers';

/*
 * One row of Calls & presence: who the person is, the state they are in now,
 * since when, the call they are on and the device they are signed in on.
 *
 * Every field is read from a source the app already has:
 *  - the person: POST /api/user/list (the server scopes it by role);
 *  - groups: the departments list (GET /api/tenant/department/role-based-list);
 *  - the call: the live-call board (dash-live-calls-response);
 *  - presence: the presence service's user-presence-list / -update, whose
 *    payload is { userId, onCall, online, status, timeObj, sessions } -
 *    `sessions` are the open sign-ins, each { device_type, browser_version,
 *    os_version, joinTimestamp } (presence AuthRepository.userPresenceList).
 *
 * The presence payload carries no time for when a status changed (no
 * lastSeen, no updatedAt), so an idle person's time is the time since their
 * earliest open sign-in, said as such, and an offline person has none.
 */

export type StateKey = 'call' | 'ringing' | 'hold' | 'available' | 'busy' | 'dnd' | 'away' | 'offline';

export const STATE_LABEL: Record<StateKey, string> = {
  call: 'On a call',
  ringing: 'Ringing',
  hold: 'On hold',
  available: 'Available',
  busy: 'Busy',
  dnd: 'Do not disturb',
  away: 'Away',
  offline: 'Offline',
};

export const STATE_TONE: Record<StateKey, string> = {
  call: 'live',
  ringing: 'info',
  hold: 'hold',
  available: 'good',
  busy: 'warn',
  dnd: 'crit',
  away: 'warn',
  offline: 'mute',
};

/** The order a floor is read in: busy people first, offline last. */
export const STATE_ORDER: StateKey[] = ['call', 'ringing', 'hold', 'available', 'busy', 'dnd', 'away', 'offline'];

const FROM_AGENT_STATE: Record<string, StateKey> = {
  'On Call': 'call',
  Ringing: 'ringing',
  'On Hold': 'hold',
  Available: 'available',
  Busy: 'busy',
  'Do Not Disturb': 'dnd',
  Away: 'away',
  Offline: 'offline',
};

const str = (v: unknown) => String(v ?? '').trim();

export const extensionOf = (u: any) => str(u?.extension ?? u?.user_info?.extension);

export const nameOf = (u: any) =>
  `${str(u?.first_name)} ${str(u?.last_name)}`.trim() || str(u?.name) || str(u?.label) || str(u?.email) || 'Unnamed';

export const presenceFor = (presence: any[], extension: string) =>
  extension ? (presence || []).find((p: any) => str(p?.userId) === extension) : undefined;

/** A time the services send as ms, seconds, an ISO string or a Date, in ms. */
export const toMs = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : null;
  if (typeof v === 'number') return Number.isFinite(v) ? (v < 1e12 ? v * 1000 : v) : null;
  const s = String(v).trim();
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n < 1e12 ? n * 1000 : n;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
};

/** The open sign-ins in a presence row (the activity docs of its live sockets). */
const signIns = (p: any): any[] => (Array.isArray(p?.sessions) ? p.sessions.filter((s: any) => s && typeof s === 'object') : []);

const DEVICE_WORDS: Record<string, string> = {
  browser: 'Web browser',
  web: 'Web browser',
  w: 'Web browser',
  desktop: 'Desktop app',
  mobile: 'Mobile app',
  android: 'Android app',
  a: 'Android app',
  ios: 'iPhone app',
  i: 'iPhone app',
  hw: 'Desk phone',
  deskphone: 'Desk phone',
  desk_phone: 'Desk phone',
  sip: 'Desk phone',
};

const OS_WORDS: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS' };

export interface DeviceInfo {
  /** e.g. "Web browser" or "Web browser + Mobile app"; null when nothing is signed in. */
  text: string | null;
  /** The browser and system of each sign-in, for a tooltip. */
  detail: string;
}

export const deviceOf = (p: any): DeviceInfo => {
  const rows = signIns(p);
  const words: string[] = [];
  const detail: string[] = [];
  rows.forEach((s) => {
    const raw = str(s?.device_type ?? s?.deviceType).toLowerCase();
    if (!raw) return;
    const w = DEVICE_WORDS[raw] || raw.charAt(0).toUpperCase() + raw.slice(1);
    if (!words.includes(w)) words.push(w);
    const os = OS_WORDS[str(s?.os_version).toLowerCase()] || str(s?.os_version);
    const line = [w, str(s?.browser_version), os].filter(Boolean).join(' · ');
    if (line && !detail.includes(line)) detail.push(line);
  });
  const legacy = str(p?.deviceType ?? p?.device_type).toLowerCase();
  if (!words.length && legacy) words.push(DEVICE_WORDS[legacy] || legacy);
  return { text: words.length ? words.join(' + ') : null, detail: detail.join('\n') };
};

/** The earliest open sign-in, in ms, or null. */
export const signedInSince = (p: any): number | null => {
  const times = signIns(p)
    .map((s) => toMs(s?.joinTimestamp))
    .filter((t): t is number => t !== null);
  return times.length ? Math.min(...times) : null;
};

export interface PersonNow {
  key: StateKey;
  call: any | null;
  /** When the current state began, if the sources say: the call's start, or the sign-in. */
  since: number | null;
  sinceKind: 'call' | 'signin' | null;
  /** The other party's number on the call, when there is one. */
  party: string | null;
  direction: 'in' | 'out' | 'internal' | null;
  /** Holiday end, when presence carries it. */
  until: number | null;
  online: boolean;
}

const directionOf = (call: any): PersonNow['direction'] => {
  const d = str(call?.direction).toLowerCase();
  if (d === 'outbound' || d === 'outgoing') return 'out';
  if (d === 'inbound' || d === 'incoming' || d === 'missed') return 'in';
  if (d === 'internal' || d === 'local') return 'internal';
  return null;
};

/**
 * The person's state now. The call board decides calls (the same rule as
 * Contact centre's agents: getAgentLiveState); presence decides the rest.
 * Presence's own onCall flag also counts, as it does in the KPI row above, so
 * the row and the tile cannot disagree.
 */
export const personNow = (extension: string, presence: any[], activeCalls: any[]): PersonNow => {
  const p = presenceFor(presence, extension);
  const live = getAgentLiveState(extension || undefined, presence || [], activeCalls || []);
  let key = FROM_AGENT_STATE[live.status] || 'offline';
  if (!live.call && p?.onCall) key = 'call';
  const call = live.call || null;
  const callStart = call ? getMonitoringCallTimestamp(call, extension) : null;
  const signin = p?.online ? signedInSince(p) : null;
  const holidayEnd = str(p?.status).toLowerCase() === 'holiday' ? toMs(p?.timeObj?.holiday_end_date) : null;
  const party = call ? str(getCallerId(call)).replace(/^—$/, '') || null : null;
  return {
    key,
    call,
    since: callStart ?? (call ? null : signin),
    sinceKind: callStart ? 'call' : !call && signin ? 'signin' : null,
    party,
    direction: call ? directionOf(call) : null,
    until: holidayEnd,
    online: Boolean(p?.online) || Boolean(call),
  };
};

/** "2h 05m", "14m", "under a minute". */
export const spanText = (ms: number) => {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return 'under a minute';
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d >= 1) return `${d}d ${h % 24}h`;
  return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};

/* ---------- groups -------------------------------------------------------- */

export const parseMembers = (members: any): any[] => {
  try {
    const parsed = typeof members === 'string' ? JSON.parse(members || '[]') : members;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const departmentIdOf = (d: any, i = 0) =>
  str(d?.uuid || d?.department_uuid || d?._id || d?.id || d?.value) || `group-${i}`;

export interface Group {
  id: string;
  name: string;
  /** The members as the department lists them. */
  members: any[];
}

export const groupsFrom = (departments: any[]): Group[] =>
  (Array.isArray(departments) ? departments : []).map((d, i) => ({
    id: departmentIdOf(d, i),
    name: str(d?.name) || 'Unnamed group',
    members: parseMembers(d?.members),
  }));

/** The keys a department member can be matched to a person by: their uuid, then the extension. */
export const memberKeys = (m: any) =>
  [str(m?.uuid), str(m?.user_uuid), str(getMonitoringMemberValue(m))].filter(Boolean);

export const personKeys = (u: any) => [str(u?.uuid), str(u?.user_uuid), extensionOf(u)].filter(Boolean);

/** Each person's group names, keyed by every key they can be matched by. */
export const groupNamesByKey = (groups: Group[]) => {
  const out = new Map<string, string[]>();
  groups.forEach((g) =>
    g.members.forEach((m) =>
      memberKeys(m).forEach((k) => {
        const list = out.get(k) || [];
        if (!list.includes(g.name)) list.push(g.name);
        out.set(k, list);
      }),
    ),
  );
  return out;
};

export const groupsOfPerson = (byKey: Map<string, string[]>, u: any) => {
  const names: string[] = [];
  personKeys(u).forEach((k) => (byKey.get(k) || []).forEach((n) => !names.includes(n) && names.push(n)));
  return names;
};

export const isMemberOf = (g: Group, u: any) => {
  const keys = new Set(personKeys(u));
  return g.members.some((m) => memberKeys(m).some((k) => keys.has(k)));
};
