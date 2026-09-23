/* "3 changes from the default" — on the role list, per role.
 *
 * A company's own copy of a role looks exactly like the standard one in a
 * table, which is how a company ends up not knowing why its roles behave
 * differently from the documentation. The badge counts the leaves that differ.
 *
 * It reads the same cached role list the panel does, so the table does not
 * fetch twice, and it shows nothing at all when there is nothing to say.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { userRolesList } from '@/services/api';
import {
  diffFromDefault,
  differenceBadge,
  SHARED_COMPANY_UUID,
} from '@/lib/per-company-role-tree';

export interface RoleDifferenceBadgeProps {
  roleName: string;
  companyUuid: string;
}

const RoleDifferenceBadge = ({ roleName, companyUuid }: RoleDifferenceBadgeProps) => {
  const { data: list } = useQuery({
    queryKey: ['rolesList', 'companyRoleTree'],
    queryFn: userRolesList,
    select: (res: any) => res?.data?.data?.result?.rows,
  });

  const badge = useMemo(() => {
    const rows = Array.isArray(list) ? list : [];
    const mine = rows.find(
      (row: any) => String(row?.company_uuid || '') === companyUuid && String(row?.name || '') === roleName,
    );
    if (!mine) return '';
    const shared = rows.find(
      (row: any) =>
        String(row?.company_uuid || '') === SHARED_COMPANY_UUID && String(row?.name || '') === roleName,
    );
    /* No standard row to compare against means no claim either way. */
    if (!shared) return '';
    return differenceBadge(diffFromDefault(shared?.permission, mine?.permission));
  }, [list, roleName, companyUuid]);

  if (!badge) return null;

  return (
    <span className="mt-0.5 block text-[10px] font-normal text-amber-700">{badge}</span>
  );
};

export default RoleDifferenceBadge;
