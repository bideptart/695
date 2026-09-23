/* Shown inside the delete dialog for a menu, a department or a contact centre,
 * before anybody presses the button.
 *
 * All three used to say "Are you sure, you want to delete this record?" — and
 * there was no way to become sure. A person at least had `RemovalWarning`; a
 * menu had a hand-written box on one screen; the other two had nothing. This
 * is that box, made once, reading `src/lib/points-here.ts`.
 *
 * The lists are the ones `RemovalWarning` already pulls, under the same query
 * keys, so opening this dialog usually fetches nothing at all. They are only
 * requested once the dialog is open.
 *
 * A list that failed to load is NOT a list with nothing in it, and this says
 * so out loud. "Nothing points here" on a failed lookup is the most dangerous
 * sentence this dialog could print.
 */

import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';

import { allNumbersList, callQueueList, getDepartmentList, ivrList } from '@/services/api';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import {
  EMPTY_POINTS_HERE,
  LOOKUP_FAILED,
  NOTHING_POINTS_HERE,
  countPointsHere,
  pointsHereSentence,
  whatPointsHere,
  type DestinationKind,
  type PointsHere,
} from '@/lib/points-here';

const LIST = { page: 1, limit: 200 };

const rowsOf = (response: any): any[] => {
  const found =
    response?.data?.data?.result?.rows ?? response?.data?.data?.rows ?? response?.data?.data ?? [];
  return Array.isArray(found) ? found : [];
};

/** How many rows to name before falling back to "and N more". */
const SHOWN = 8;

export const usePointsHere = (kind: DestinationKind, id: unknown, open: boolean) => {
  const enabled = Boolean(open && String(id ?? '').trim());
  const shared = { enabled, staleTime: 60 * 1000, retry: false as const };

  /* Written out one by one rather than generated in a loop: these are hooks,
     and a helper that calls useQuery on their behalf is one refactor away from
     calling a different number of them on different renders. */
  const numbers = useQuery({
    queryKey: ['numbersByLine'],
    queryFn: () => fetchAllPages(allNumbersList),
    ...shared,
  });
  const menus = useQuery({ queryKey: ['removal-ivrs'], queryFn: () => ivrList(LIST), ...shared });
  const queues = useQuery({
    queryKey: ['removal-queues'],
    queryFn: () => callQueueList(LIST),
    ...shared,
  });
  const departments = useQuery({
    queryKey: ['removal-departments'],
    queryFn: () => getDepartmentList(LIST),
    ...shared,
  });

  const loading =
    enabled &&
    (numbers.isLoading || menus.isLoading || queues.isLoading || departments.isLoading);

  const found = useMemo<PointsHere>(() => {
    if (!enabled || loading) return EMPTY_POINTS_HERE;
    return whatPointsHere(
      {
        numbers: Array.isArray(numbers.data) ? numbers.data : rowsOf(numbers.data),
        menus: rowsOf(menus.data),
        queues: rowsOf(queues.data),
        departments: rowsOf(departments.data),
      },
      kind,
      id,
    );
  }, [enabled, loading, numbers.data, menus.data, queues.data, departments.data, kind, id]);

  const failed = [numbers, menus, queues, departments].some((query) => query.isError);

  return { found, loading, failed };
};

const NUMBERS_PAGE = '/admin-settings/numbers/all';
const menuPage = (uuid: string) => `/admin-settings/phone/ivr/${uuid}`;
const queuePage = (uuid: string) => `/admin-settings/phone/queues/${uuid}`;
const DEPARTMENTS_PAGE = '/admin-settings/phone/departments';

const RowLink = ({ to, children }: { to: string; children: React.ReactNode }) => (
  <Link to={to} className="underline underline-offset-2 hover:no-underline">
    {children}
  </Link>
);

const PointsHereWarning = ({
  thing,
  name,
  found,
  loading,
  failed,
}: {
  /** What is being deleted, in the words the dialog uses: "menu", "contact centre". */
  thing: string;
  name?: string;
  found: PointsHere;
  loading: boolean;
  failed: boolean;
}) => {
  const title = name ? `Delete ${name}?` : `Delete this ${thing}?`;

  if (loading) {
    return (
      <div className="text-sm text-gray-700">
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-xs text-gray-500">Checking what still sends calls here…</p>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="text-sm text-gray-700">
        <p className="font-medium">{title}</p>
        <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900">
          {LOOKUP_FAILED}
        </p>
      </div>
    );
  }

  const total = countPointsHere(found);
  if (!total) {
    return (
      <div className="text-sm text-gray-700">
        <p className="font-medium">{title}</p>
        <p className="mt-1 text-xs text-gray-600">{NOTHING_POINTS_HERE}</p>
      </div>
    );
  }

  const extraNumbers = found.numbers.length - SHOWN;

  return (
    <div className="text-sm text-gray-700">
      <p className="font-medium">{title}</p>
      <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900">
        {pointsHereSentence(found)}
      </p>

      <ul className="scroller mt-3 flex max-h-64 flex-col gap-1 overflow-y-auto text-xs text-gray-600">
        {found.numbers.slice(0, SHOWN).map((row) => (
          <li key={`n-${row.uuid || row.did_number}`}>
            <RowLink to={NUMBERS_PAGE}>{row.did_number}</RowLink>
            {row.label ? ` — ${row.label}` : ''}
            {row.slots.includes('business_hours') ? '' : ' (after hours only)'}
          </li>
        ))}
        {extraNumbers > 0 ? <li>and {extraNumbers} more</li> : null}

        {found.menuOptions.map((row) => (
          <li key={`m-${row.menuUuid}-${row.key}`}>
            Key {row.key || '—'} of <RowLink to={menuPage(row.menuUuid)}>{row.menuName}</RowLink>
          </li>
        ))}

        {found.fallbacks.map((row) => (
          <li key={`f-${row.ownerKind}-${row.ownerUuid}-${row.where}`}>
            The {row.where} of{' '}
            <RowLink to={row.ownerKind === 'queue' ? queuePage(row.ownerUuid) : DEPARTMENTS_PAGE}>
              {row.ownerName}
            </RowLink>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default PointsHereWarning;
