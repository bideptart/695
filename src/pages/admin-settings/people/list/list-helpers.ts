/* Pure helpers for the Admin › People list (the owner's prototype, 9 Oct 2026):
 * how a person's reach and groups read in their columns, and the sort the
 * prototype's sortable headings ask for. No React here, so they can be read
 * and tested on their own. */
import type { EffectiveScope } from '@/lib/admin-scope';
import { sortPeople, type PeopleSort } from '@/lib/people-screen';

export interface NamedEntry {
  uuid: string;
  name: string;
}

/** What the Reach column says, and the longer sentence behind it. */
export interface ReachWords {
  text: string;
  title: string;
}

/**
 * The person's admin reach in words, as the prototype's reachText does:
 * "Whole company", the location or group names, or "Only themselves".
 *
 * Never a guess. When the scope list (POST /api/person/scope) did not answer
 * for this person the column says it is not known, rather than "Only
 * themselves" — a missing answer is not a small reach.
 */
export const reachWords = (
  row: { reach?: EffectiveScope | null; scopeKnown?: boolean },
  locations: NamedEntry[],
  groups: NamedEntry[],
): ReachWords => {
  if (!row.scopeKnown) {
    return { text: 'Not known', title: "This person's reach could not be loaded." };
  }
  const reach = row.reach ?? null;
  if (!reach) return { text: 'Only themselves', title: 'Not an administrator: they act on their own calls and records only.' };
  if (reach.origin === 'owner' || reach.scope.level === 'company') {
    return { text: 'Whole company', title: 'Reaches everyone in the company.' };
  }
  const isLocation = reach.scope.level === 'location';
  const ids = isLocation ? reach.scope.location_uuids : reach.scope.group_uuids;
  const list = isLocation ? locations : groups;
  const names = ids.map((id) => list.find((entry) => entry.uuid === id)?.name || 'a deleted entry');
  if (!names.length) {
    const text = reach.role === 'SUPERVISOR' ? 'In no group yet' : isLocation ? 'No location yet' : 'Runs no group yet';
    return { text, title: `${text}, so they reach nobody.` };
  }
  return { text: names.join(', '), title: `${isLocation ? 'Location' : 'Group'}${names.length > 1 ? 's' : ''}: ${names.join(', ')}` };
};

/** The group names a row carries ("Sales, Support"), or empty for none. */
export const groupNames = (row: { department?: string }): string =>
  row.department && row.department !== '—' ? row.department : '';

/* ---- Sorting --------------------------------------------------------------- */

/** Every heading the list and the Pending tab can sort on. */
export type ListSortKey = 'name' | 'role' | 'reach' | 'groups' | 'location' | 'ext' | 'lastSeen' | 'expires';
export type ListSort = { key: ListSortKey; desc: boolean } | null;

/** Click a heading: ascending, then descending, then back to the list's own order. */
export const nextListSort = (current: ListSort, key: ListSortKey): ListSort => {
  if (!current || current.key !== key) return { key, desc: false };
  return current.desc ? null : { key, desc: true };
};

type Sortable = { name: string; roleLabel: string; location: string; uuid: string; extension: string };

/**
 * The rows in the order asked for. Name, role, location and last signed in go
 * through the same sortPeople the screen always used; the prototype's new
 * headings (reach, groups, extension, invite expiry) sort the same way, with
 * blanks last whichever direction.
 */
export const sortList = <T extends Sortable>(
  rows: readonly T[],
  sort: ListSort,
  get: {
    lastSeen: (row: T) => unknown;
    reach: (row: T) => string;
    groups: (row: T) => string;
    expires: (row: T) => number | null;
  },
): T[] => {
  if (!sort) return [...rows];
  if (sort.key === 'name' || sort.key === 'role' || sort.key === 'location' || sort.key === 'lastSeen') {
    return sortPeople(rows, sort as NonNullable<PeopleSort>, get.lastSeen);
  }
  const valueOf = (row: T): string | number | null => {
    if (sort.key === 'expires') return get.expires(row);
    const text = String(
      sort.key === 'reach' ? get.reach(row) : sort.key === 'groups' ? get.groups(row) : row.extension,
    ).trim();
    return text && text !== '—' ? text.toLocaleLowerCase() : null;
  };
  return [...rows].sort((a, b) => {
    const va = valueOf(a);
    const vb = valueOf(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const order =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : String(va).localeCompare(String(vb), undefined, { numeric: true });
    return sort.desc ? -order : order;
  });
};

/** Two letters for the avatar square, as the prototype draws it. */
export const initialsFor = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';
