/* Pure helpers for the single People screen: which tab a person belongs to,
 * how "last signed in" reads and filters, and the pending-invite map. Kept
 * out of the component so they can be tested with node:test.
 *
 * "Last signed in" is users.last_login_at, stamped by the gateway at most
 * once every ten minutes while a person is active (People module, stage 1).
 * Before that stamp existed the column was null for everyone, so a null
 * still reads "Never" rather than being hidden. */

export type PersonTab = 'active' | 'pending' | 'removed' | 'reserved';

export type InviteInfo = {
  expired: boolean;
  expiresAt: Date | null;
  expiresText: string;
  /** When the link was sent. The badge reads "Invited 3 Sep", not "Pending". */
  sentAt: Date | null;
  sentText: string;
};

/** The badge for somebody who has been invited and has not accepted yet.
    "Pending" said nothing about what anybody should do; "Invited" says what
    happened, and the date says whether it was long enough ago to chase. */
export const inviteBadgeText = (invite: InviteInfo | undefined): string => {
  if (!invite) return 'Invited';
  if (invite.expired) return invite.sentText ? `Invite expired · sent ${invite.sentText}` : 'Invite expired';
  return invite.sentText ? `Invited ${invite.sentText}` : 'Invited';
};

/* ---- Changing a role while somebody is still invited --------------------- */

export const ROLE_CHANGE_WHILE_INVITED_REASON =
  'This person has not accepted their invite yet, so their role cannot be changed. Their role is written into the account they are about to create. Wait until they have signed in once, or revoke the invite and add them again.';

/**
 * May this person's role be changed right now?
 *
 * The server is the one that has to answer this — the screen can only decline
 * to ask. Both are here: the browser check stops the mistake, and
 * `backend-patches/account-people-truth/` (step `pending`) stops the request.
 * Neither replaces
 * the other, and the screen never claims the server's half.
 */
export const canChangeRole = (
  row: { uuid: string; state: string | null },
  invites: Map<string, InviteInfo>,
): { allowed: boolean; reason: string } => {
  const pending = row.state === 'PENDING' || invites.has(row.uuid);
  return pending
    ? { allowed: false, reason: ROLE_CHANGE_WHILE_INVITED_REASON }
    : { allowed: true, reason: '' };
};

const DAY_MS = 24 * 60 * 60 * 1000;
/* Fixed short months: the locale API writes "Sept" on newer runtimes and "Sep" on older ones. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const toDate = (value: unknown): Date | null => {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
};

/** A person with an open or expired invite sits on the Pending tab; anyone
    else who is not removed sits on Active (suspended people included, with
    their status chip, so they are not lost). */
export const personTab = (
  row: { uuid: string; state: string | null },
  invites: Map<string, InviteInfo>,
): Exclude<PersonTab, 'reserved' | 'removed'> => {
  if (row.state === 'PENDING' || invites.has(row.uuid)) return 'pending';
  return 'active';
};

/** Short, human text for a timestamp: "Today 09:14", "Yesterday", "3 Sep", "3 Sep 2025". */
export const lastSeenText = (value: unknown, now: Date = new Date()): string => {
  const d = toDate(value);
  if (!d) return 'Never';
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (sameDay(d, now)) return `Today ${hhmm}`;
  if (sameDay(d, new Date(now.getTime() - DAY_MS))) return `Yesterday ${hhmm}`;
  const month = MONTHS[d.getMonth()];
  return d.getFullYear() === now.getFullYear() ? `${d.getDate()} ${month}` : `${d.getDate()} ${month} ${d.getFullYear()}`;
};

export type LastSeenFilter = 'any' | 'today' | '7d' | '30d' | 'over30' | 'never';

export const LAST_SEEN_FILTERS: Array<{ key: LastSeenFilter; label: string }> = [
  { key: 'any', label: 'Any' },
  { key: 'today', label: 'Today' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'over30', label: 'More than 30 days ago' },
  { key: 'never', label: 'Never' },
];

export const matchesLastSeen = (value: unknown, filter: LastSeenFilter, now: Date = new Date()): boolean => {
  if (filter === 'any') return true;
  const d = toDate(value);
  if (filter === 'never') return !d;
  if (!d) return false;
  const age = now.getTime() - d.getTime();
  if (filter === 'today') return age < DAY_MS && d.getDate() === now.getDate();
  if (filter === '7d') return age <= 7 * DAY_MS;
  if (filter === '30d') return age <= 30 * DAY_MS;
  return age > 30 * DAY_MS;
};

/** The gateway's pending list, keyed by person. Accepts either an `expired`
    flag or an `expires_at` timestamp (both are sent), and never throws on a
    missing or odd row. */
export const pendingInviteMap = (rows: unknown, now: Date = new Date()): Map<string, InviteInfo> => {
  const map = new Map<string, InviteInfo>();
  if (!Array.isArray(rows)) return map;
  for (const raw of rows) {
    const row: any = raw || {};
    const uuid = String(row.user_uuid || row.uuid || '').trim();
    if (!uuid) continue;
    const expiresAt = toDate(row.expires_at ?? row.expiresAt);
    const expired = typeof row.expired === 'boolean' ? row.expired : expiresAt ? expiresAt.getTime() <= now.getTime() : false;
    /* `sent_at` is the invite row's created_at, sent by the gateway's pending
       list (UserInviteService.pendingForCompany on 181 maps it). A build that
       does not send it leaves the badge reading a plain "Invited", which is
       still true — a date is never invented from the expiry. */
    const sentAt = toDate(row.sent_at ?? row.sentAt ?? row.created_at);
    map.set(uuid, {
      expired,
      expiresAt,
      expiresText: expiresAt ? lastSeenText(expiresAt, now) : '',
      sentAt,
      sentText: sentAt ? lastSeenText(sentAt, now) : '',
    });
  }
  return map;
};

/* ---- Last signed in, from the lighter list --------------------------------- */

/** uuid -> last_login_at from the user list's `displayType: "dropdown"` rows,
    the only list shape that carries the column today. Null when the answer
    does not carry the column at all, so the screen says "not available"
    rather than a wrong "Never". */
export const lastSignInMap = (rows: unknown): Map<string, string | null> | null => {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (!rows.some((row) => row && typeof row === 'object' && 'last_login_at' in (row as object))) return null;
  const map = new Map<string, string | null>();
  for (const raw of rows) {
    const row: any = raw || {};
    const uuid = String(row.uuid || '').trim();
    if (uuid) map.set(uuid, row.last_login_at ? String(row.last_login_at) : null);
  }
  return map;
};

/* ---- A person switched off by the plan, not by an administrator ------------ */

/** The stored status the plan job writes when it turns people off. Read from
    the list's own `status` column; /api/person/state folds both into
    SUSPENDED, which offered a Reactivate the plan would then contradict. */
export const planOffLabel = (status: unknown): string | null => {
  const value = String(status ?? '').trim().toUpperCase();
  if (value === 'INACTIVE') return 'Off: plan inactive';
  if (value === 'EXPIRED') return 'Off: plan expired';
  return null;
};

/* ---- Sorting ---------------------------------------------------------------- */

export type PeopleSortKey = 'name' | 'role' | 'location' | 'lastSeen';
export type PeopleSort = { key: PeopleSortKey; desc: boolean } | null;

type SortableRow = { name: string; roleLabel: string; location: string; uuid: string };

/** The rows in the order asked for. Blanks ("—", no sign-in) sort last either
    way, so the people with a value are the ones read first. */
export const sortPeople = <T extends SortableRow>(
  rows: readonly T[],
  sort: PeopleSort,
  lastSeenOf: (row: T) => unknown = () => null,
): T[] => {
  if (!sort) return [...rows];
  const valueOf = (row: T): string | number | null => {
    if (sort.key === 'lastSeen') {
      const d = toDate(lastSeenOf(row));
      return d ? d.getTime() : null;
    }
    const text = String(sort.key === 'name' ? row.name : sort.key === 'role' ? row.roleLabel : row.location).trim();
    return text && text !== '—' ? text.toLocaleLowerCase() : null;
  };
  return [...rows].sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const order = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
    return sort.desc ? -order : order;
  });
};

/** Click a heading: ascending, then descending, then back to the list's own order. */
export const nextSort = (current: PeopleSort, key: PeopleSortKey): PeopleSort => {
  if (!current || current.key !== key) return { key, desc: false };
  return current.desc ? null : { key, desc: true };
};
