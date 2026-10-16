import { formatTime, getAbbreviationByTimeZone, handleAlert, isMeetingActive } from '@/lib/utils';
import { csvCellText } from '@/lib/csv-download';

/*
 * Pure helpers shared by the meetings hub (cards, menus, details, calendar).
 * They read the real meeting rows returned by `meetingList` / `meetingDetailList`.
 */

export type ListKey = 'upcoming' | 'ongoing' | 'invited' | 'past';

export const LIST_QUERY_KEY: Record<ListKey, string> = {
  upcoming: 'upcomingList',
  ongoing: 'ongoingMeetingList',
  invited: 'upcomingInvitedList',
  past: 'pastMeetingList',
};

export const LIST_TYPE: Record<ListKey, string> = {
  upcoming: 'upcoming_owned',
  ongoing: 'ongoing',
  invited: 'invited',
  past: 'past',
};

export type HubStatus = 'Upcoming' | 'Starting Soon' | 'Live' | 'Ended' | 'Cancelled';

const STARTING_SOON_MINUTES = 15;

const upper = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toUpperCase();

export const memberType = (member: any) => upper(member?.type);
export const isGuest = (member: any) => memberType(member) === 'GUEST';
/** The host of a meeting is the member whose type is ADMIN. */
export const isHostMember = (member: any) => memberType(member) === 'ADMIN';

export const memberName = (member: any): string => {
  const full = String(
    member?.name || `${member?.first_name || ''} ${member?.last_name || ''}`,
  ).trim();
  return full || String(member?.email || 'Guest').trim();
};

export const initialsOf = (name: string): string => {
  const words = String(name || '')
    .trim()
    .split(/[\s@._-]+/)
    .filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[words.length - 1].charAt(0)).toUpperCase();
};

export const membersOf = (meeting: any): any[] =>
  Array.isArray(meeting?.members) ? meeting.members.filter(Boolean) : [];

export const hostMemberOf = (meeting: any) => membersOf(meeting).find(isHostMember);

export const hostNameOf = (meeting: any): string => {
  const host = hostMemberOf(meeting);
  return String(meeting?.hostName || (host ? memberName(host) : '')).trim() || 'Host';
};

/** Invited people other than the host. */
export const invitedOf = (meeting: any) =>
  membersOf(meeting).filter((m) => !isHostMember(m) && m?.invited !== false);

/* Everyone who actually joined, the host included: leaving the host out made
   a meeting only the host attended look like nobody came. */
export const hasAttended = (m: any) =>
  m?.meetJoined === true || String(m?.joinStatus || '').toUpperCase() === 'YES';
export const attendeesOf = (meeting: any) => membersOf(meeting).filter(hasAttended);

export const peopleCounts = (meeting: any) => {
  const invited = invitedOf(meeting);
  const guests = invited.filter(isGuest).length;
  // The host counts as a member, as in the prototype (participants + 1).
  const members = invited.length - guests + 1;
  return { members, guests };
};

export const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export const memberGuestLine = (meeting: any) => {
  const { members, guests } = peopleCounts(meeting);
  return `${plural(members, 'member')} • ${plural(guests, 'guest')}`;
};

/** People to show in an avatar stack: host first, then invitees. */
export const avatarPeople = (meeting: any) => {
  const host = hostMemberOf(meeting);
  const rest = invitedOf(meeting);
  return [host, ...rest].filter(Boolean).map((m: any) => memberName(m));
};

const toMs = (value: any) => {
  if (!value) return NaN;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? NaN : ms;
};

export const startMs = (meeting: any) => toMs(meeting?.startUtc || meeting?.startTimeLocal);
export const endMs = (meeting: any) => toMs(meeting?.endUtc || meeting?.endTimeLocal);

export const isCancelled = (meeting: any) => upper(meeting?.status).startsWith('CANCEL');

export const isActiveNow = (meeting: any) =>
  isMeetingActive(
    meeting?.startUtc || meeting?.startTimeLocal,
    meeting?.endUtc || meeting?.endTimeLocal,
    meeting?.status,
  );

export const hubStatus = (meeting: any, list?: ListKey): HubStatus => {
  const status = upper(meeting?.status);
  if (status.startsWith('CANCEL')) return 'Cancelled';
  if (list === 'past' || status === 'COMPLETED' || status === 'ENDED') return 'Ended';
  if (list === 'ongoing' || status === 'ONGOING' || status === 'STARTED' || isActiveNow(meeting))
    return 'Live';
  const start = startMs(meeting);
  if (!Number.isNaN(start)) {
    const mins = (start - Date.now()) / 60000;
    if (mins >= 0 && mins <= STARTING_SOON_MINUTES) return 'Starting Soon';
    const end = endMs(meeting);
    if (!Number.isNaN(end) && Date.now() > end) return 'Ended';
  }
  return 'Upcoming';
};

export const STATUS_CHIP: Record<HubStatus, string> = {
  Upcoming: 'vmx-chip-upcoming',
  'Starting Soon': 'vmx-chip-soon',
  Live: 'vmx-chip-live',
  Ended: 'vmx-chip-ended',
  Cancelled: 'vmx-chip-cancelled',
};

/** data-status value used for the calendar card accent colour. */
export const statusKey = (status: HubStatus) => status.replace(/\s+/g, '');

export const durationMinutes = (meeting: any): number => {
  const d = Number(meeting?.duration);
  if (Number.isFinite(d) && d > 0) return d;
  const s = startMs(meeting);
  const e = endMs(meeting);
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return 0;
  return Math.round((e - s) / 60000);
};

export const durationLabel = (mins: number) => {
  if (!mins) return '—';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem ? `${h}h ${rem}m` : `${h}h`;
};

export const timeOf = (value: any) => formatTime(value) || '';

export const timeRange = (meeting: any) => {
  const start = timeOf(meeting?.startTimeLocal || meeting?.startUtc);
  const end = timeOf(meeting?.endTimeLocal || meeting?.endUtc);
  return end ? `${start} - ${end}` : start;
};

export const tzAbbr = (meeting: any) => getAbbreviationByTimeZone(meeting?.timezone) || '';

export const dateBadge = (meeting: any) => {
  const d = new Date(meeting?.startTimeLocal || meeting?.startUtc || '');
  if (Number.isNaN(d.getTime())) return { month: '', day: '' };
  return {
    month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: d.toLocaleDateString('en-US', { day: '2-digit' }),
  };
};

export const longDate = (value: any) => {
  const d = new Date(value || '');
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

/** "YYYY-MM-DD" of the meeting's local start, used to group by day. */
export const dayKeyOf = (meeting: any) => {
  const d = new Date(meeting?.startTimeLocal || meeting?.startUtc || '');
  if (Number.isNaN(d.getTime())) return '';
  return dayKey(d);
};

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const elapsedLabel = (meeting: any, now = Date.now()) => {
  const start = startMs(meeting);
  const secs = Number.isNaN(start) ? 0 : Math.max(0, Math.floor((now - start) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
};

export const meetingLink = (meetingId: any) =>
  `${window.location.origin}/video-meet?meetCode=${encodeURIComponent(String(meetingId || ''))}`;

export const openMeeting = (meetingId: any) => {
  if (!meetingId) return;
  window.open(`/video-meet?meetCode=${encodeURIComponent(String(meetingId))}`);
};

export const copyText = async (text: string, success = 'Copied to clipboard') => {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    handleAlert({ text: success, type: 'success' });
  } catch {
    handleAlert({ text: "Couldn't copy to the clipboard.", type: 'error' });
  }
};

export const copyMeetingLink = (meeting: any) =>
  copyText(meetingLink(meeting?.meetingId), 'Meeting link copied');

export const matchesSearch = (meeting: any, term: string, deep = false) => {
  const q = term.trim().toLowerCase();
  if (!q) return true;
  const fields = [meeting?.name, hostNameOf(meeting)];
  if (deep) {
    fields.push(meeting?.meetingId);
    membersOf(meeting).forEach((m) => fields.push(memberName(m), m?.email));
  }
  return fields.some((f) =>
    String(f || '')
      .toLowerCase()
      .includes(q),
  );
};

/* Through the spreadsheet guard (lib/csv-download.ts): a meeting's title and
   a guest's name are typed by whoever joined. */
const csvCell = (value: unknown) => csvCellText(value);

export const downloadCsv = (filename: string, rows: unknown[][]) => {
  const csv = rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** One meeting's data (summary + every member row) as CSV, from the loaded row. */
export const exportMeetingCsv = (meeting: any) => {
  const rows: unknown[][] = [
    ['Meeting', meeting?.name || ''],
    ['Meeting ID', meeting?.meetingId || ''],
    ['Date', longDate(meeting?.startTimeLocal || meeting?.startUtc)],
    ['Time', `${timeRange(meeting)} ${tzAbbr(meeting)}`.trim()],
    ['Duration', durationLabel(durationMinutes(meeting))],
    ['Host', hostNameOf(meeting)],
    ['Recording', meeting?.recording ? 'Yes' : 'No'],
    [],
    ['Name', 'Email', 'Type', 'Invited', 'Joined'],
    ...membersOf(meeting).map((m) => [
      memberName(m),
      m?.email || '',
      isHostMember(m) ? 'Host' : isGuest(m) ? 'Guest' : 'Member',
      m?.invited === false ? 'No' : 'Yes',
      m?.meetJoined ? 'Yes' : 'No',
    ]),
  ];
  const safe = String(meeting?.name || 'meeting')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  downloadCsv(`${safe || 'meeting'}-${meeting?.meetingId || ''}.csv`, rows);
};
