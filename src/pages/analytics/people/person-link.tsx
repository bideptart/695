import { useCallback, useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useUser } from '@/hooks/use-user';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useAnalyticsAccess } from '../access';
import { ITEM_BY_ID } from '../nav';
import { personPath } from './links';
import './people.css';

/*
 * A person's name as a link to their report page (/analytics/people/<uuid>),
 * wherever Analytics names someone: Calls & presence, People & groups, the
 * Contact centre agents, the Workforce tables, a call's details.
 *
 * A name links only when the viewer may open People at all, and an agent's
 * only to their own page. Rows that carry just an extension (the call list)
 * are matched to a person through the people directory the app already holds;
 * a name the directory does not know stays plain text. The person page checks
 * the scope again, and the server refuses anyone outside it.
 */

export interface PersonRef {
  uuid?: string | null;
  extension?: string | null;
}

export const usePersonHref = () => {
  const { levelOf, reach } = useAnalyticsAccess();
  const { user } = useUser() as any;
  const me = String(user?.uuid || user?.user_info?.uuid || '');
  const can = levelOf(ITEM_BY_ID.people) !== 'none';
  const { users = [] } = useUsersDirectory() as any;
  const byExt = useMemo(() => {
    const map = new Map<string, string>();
    (users as any[]).forEach((u) => {
      const ext = String(u?.extension ?? u?.user_info?.extension ?? '').trim();
      if (ext && u?.uuid && !map.has(ext)) map.set(ext, String(u.uuid));
    });
    return map;
  }, [users]);
  return useCallback(
    (ref: PersonRef, tab?: string): string | null => {
      if (!can) return null;
      const uuid = String(ref.uuid || '').trim() || byExt.get(String(ref.extension || '').trim()) || '';
      if (!uuid) return null;
      if (reach === 'self' && uuid !== me) return null;
      return personPath(uuid, tab);
    },
    [can, byExt, reach, me],
  );
};

/** Wraps a name (or a whole name cell) in a link to the person's reports, or leaves it as it is. */
export const PersonLink = ({ to, children, label }: { to: string | null | undefined; children: ReactNode; label?: string }) =>
  to ? (
    <Link to={to} className="ab-plink" title={label ? `Open ${label}’s reports` : 'Open this person’s reports'} onClick={(e) => e.stopPropagation()}>
      {children}
    </Link>
  ) : (
    <>{children}</>
  );
