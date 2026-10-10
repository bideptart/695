/* ============================================================
   Leads, as the campaigns-role prototype draws them: who is in a list, what
   we can say about each person, and which campaigns use which list.

   Everything here reads what the existing APIs already return. A figure the
   server does not keep (attempts per person, last outcome, owner, how many
   are still callable) is not computed or guessed here - the screens say so.
   ============================================================ */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { campaignList, getGroupContactsById } from '@/services/api';
import { campaignState, dialModeOf, STATE_LABEL, type CampaignState } from '@/lib/campaign-role';
import { contactLocalTime, contactZone } from '@/lib/contact-local-time';

/** The prototype's reason for a control the server does not follow yet. */
export const NOT_LIVE = 'Not live yet — needs the server';

/* ---- one person ------------------------------------------------------- */

export const personName = (p: any): string =>
  [p?.name?.first, p?.name?.middle, p?.name?.last]
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .join(' ');

export const personCompany = (p: any): string => String(p?.profile?.company ?? '').trim();

export type PersonNumber = { number: string; label: string };

/** The main number first (the one a campaign dials), then the extra ones. */
export const personNumbers = (p: any): PersonNumber[] => {
  const out: PersonNumber[] = [];
  const seen = new Set<string>();
  const add = (number: unknown, label: string) => {
    const n = String(number ?? '').trim();
    const key = n.replace(/\D/g, '');
    if (!n || !key || seen.has(key)) return;
    seen.add(key);
    out.push({ number: n, label });
  };
  add(p?.contact?.phone, 'Main');
  for (const extra of Array.isArray(p?.contact?.phones) ? p.contact.phones : []) {
    const label = String(extra?.label ?? '').trim();
    add(extra?.number, label ? label[0].toUpperCase() + label.slice(1) : 'Other');
  }
  return out;
};

export const showNumber = (n: string): string => {
  const raw = String(n || '').trim();
  if (!raw) return '';
  return raw.startsWith('+') ? raw : `+${raw}`;
};

/** "14:05" where they are, or '' when the number does not settle the zone. */
export const theirTime = (phone: unknown): string => contactLocalTime(phone);
export const theirZone = (phone: unknown): string => {
  const z = contactZone(phone);
  return z.known ? z.zone : '';
};

export type PersonState = {
  label: string;
  tone?: 'ok' | 'warn' | 'bad' | 'acc' | 'hold';
  title?: string;
};

/** What the person's own record says about calling them. Call progress
    (attempts, callbacks, done) is kept per campaign, not on the list, so a
    person with no mark reads "In list" rather than a claim we cannot back. */
export const personState = (p: any): PersonState => {
  const tag = String(p?.tag ?? '').toUpperCase();
  if (p?.is_dnc || tag === 'DNC')
    return { label: 'Do-not-call', tone: 'bad', title: 'This number is never dialled by any campaign.' };
  if (p?.is_blocked || tag === 'BLOCK') return { label: 'Blocked', tone: 'bad', title: 'This number is blocked.' };
  if (String(p?.consent?.status ?? '').toUpperCase() === 'REFUSED')
    return {
      label: 'Consent refused',
      tone: 'warn',
      title: 'They said no to being called. Campaigns set to dial only with consent skip them.',
    };
  return {
    label: 'In list',
    title: 'Nothing on their record stops a call. Attempts and outcomes are kept per campaign, not shown here yet.',
  };
};

export const consentWords = (p: any): string => {
  const c = p?.consent || {};
  const status = String(c?.status || 'UNKNOWN').toUpperCase();
  const word = status === 'GIVEN' ? 'Given' : status === 'REFUSED' ? 'Refused' : 'Not recorded';
  const detail = [c?.source || '', c?.date ? fmtDay(c.date) : ''].filter(Boolean).join(' ');
  return detail ? `${word} · ${detail}` : word;
};

/** The lists a person is in, from the contact list's own lookup. */
export const personLists = (p: any): Array<{ id: string; name: string }> => {
  const raw = Array.isArray(p?.groupMeta) ? p.groupMeta : [];
  const seen = new Set<string>();
  const out: Array<{ id: string; name: string }> = [];
  for (const g of raw) {
    const id = String(g?._id ?? g?.id?._id ?? '');
    const name = String(g?.groupName ?? g?.id?.groupName ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: name || 'Unnamed list' });
  }
  return out;
};

/* ---- dates ------------------------------------------------------------ */

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export const fmtDay = (value: unknown): string => {
  const d = new Date(String(value ?? ''));
  if (!value || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
};

/** "Today 09:12", "Yesterday", "12 Sep" - the prototype's Updated column. */
export const fmtWhen = (value: unknown, withTime = false): string => {
  const d = new Date(String(value ?? ''));
  if (!value || Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  if (sameDay(d, now)) return `Today ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return withTime ? `Yesterday ${time}` : 'Yesterday';
  return withTime ? `${fmtDay(d)} ${time}` : fmtDay(d);
};

/* ---- people in a list (or in every list) ------------------------------- */

export type PeopleFilter = 'all' | 'DNC' | 'BLOCK';

const peopleParams = (groupId: string | undefined, search: string, filter: PeopleFilter) => ({
  isLeadList: true,
  ...(groupId ? { groupId } : {}),
  ...(search ? { search } : {}),
  /* The contact list's own tag filter (is_dnc / is_blocked), the same one the
     Contacts page uses. */
  ...(filter !== 'all' ? { filters: [{ key: 'tag', value: filter }] } : {}),
});

/** One page of people. Keyed under 'getGroupContactsById' so every existing
    invalidation (upload, add, edit, delete) refreshes it too. */
export const useLeadPeople = ({
  groupId,
  search,
  filter,
  page,
  limit = 25,
  enabled = true,
}: {
  groupId?: string;
  search: string;
  filter: PeopleFilter;
  page: number;
  limit?: number;
  enabled?: boolean;
}) =>
  useQuery({
    queryKey: ['getGroupContactsById', 'cx-people', groupId || 'all', search, filter, page, limit],
    queryFn: () => getGroupContactsById({ page, limit, ...peopleParams(groupId, search, filter) }),
    select: (r: any) => {
      const result = r?.data?.data?.result || {};
      return {
        rows: (Array.isArray(result?.rows) ? result.rows : []) as any[],
        total: Number(result?.total) || 0,
      };
    },
    placeholderData: keepPreviousData,
    enabled,
    refetchOnWindowFocus: false,
  });

/** How many people match, without fetching them (one row, read the total). */
export const useLeadCount = (groupId: string | undefined, filter: PeopleFilter, enabled = true) =>
  useQuery({
    queryKey: ['getGroupContactsById', 'cx-count', groupId || 'all', filter],
    queryFn: () => getGroupContactsById({ page: 1, limit: 1, ...peopleParams(groupId, '', filter) }),
    select: (r: any) => {
      const total = r?.data?.data?.result?.total;
      return total == null ? null : Number(total) || 0;
    },
    enabled,
    refetchOnWindowFocus: false,
  });

/* ---- which campaigns use which list ----------------------------------- */

export type ListUse = { id: string; name: string; state: CampaignState; stateLabel: string };

const idsOfGroups = (groupIds: unknown): string[] =>
  (Array.isArray(groupIds) ? groupIds : [])
    .map((g: any) => String(g?._id ?? g?.value ?? g ?? '').trim())
    .filter(Boolean);

/** Campaigns by list id, from the same campaign list the Campaigns page
    reads (shared cache). Only the campaigns this person can see. */
export const useListUse = (enabled: boolean) => {
  const q = useQuery({
    queryKey: ['campaignListForKpis'],
    enabled,
    queryFn: () => campaignList({ page: 1, limit: 500, filters: [], sort: { key: 'createdAt', desc: true } }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    refetchOnWindowFocus: false,
  });
  const byList = new Map<string, ListUse[]>();
  for (const c of (Array.isArray(q.data) ? q.data : []) as any[]) {
    const isInbound = dialModeOf(c?.dialMethod) === 'Inbound';
    const state = campaignState(c?.campaignStatus, { isInbound });
    const use: ListUse = {
      id: String(c?._id ?? c?.uuid ?? ''),
      name: String(c?.name || c?.campaignName || 'Unnamed campaign'),
      state,
      stateLabel: STATE_LABEL[state],
    };
    for (const gid of idsOfGroups(c?.groupId)) {
      const arr = byList.get(gid) || [];
      arr.push(use);
      byList.set(gid, arr);
    }
  }
  return { known: enabled && q.isSuccess, loading: q.isLoading, byList };
};

/** Campaigns that still count as using a list: anything not finished. */
export const activeUses = (uses: ListUse[] = []) => uses.filter((u) => u.state !== 'done');
