/* C1 on /roles: this company's own copy of a role, made on the first change.
 *
 * Today all four role rows are company_uuid = 'PREDEFINED', so a company that
 * wants "Manager, but without billing" cannot have it — changing the box would
 * change it for every company on the platform. Copy-on-write gives them their
 * own row the first time they change anything, and "Reset to default" DELETES
 * that row so they go back to tracking the shared definition rather than being
 * frozen at a copy of today's.
 *
 * READ-ONLY UNTIL THE SERVER READS PER-COMPANY ROWS. The probe in
 * use-role-model-capability answers "absent" today, so the boxes are shown and
 * cannot be ticked, and the panel says why. Ticking a box that the live server
 * would ignore is exactly the failure this panel exists to avoid — a company
 * would believe it had narrowed a role and it would not have.
 *
 * The pure model is src/lib/per-company-role-tree.ts; the editor is
 * src/components/custom/role-tree-editor.tsx. Neither is rebuilt here.
 */

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { Button } from '@/components/ui/button';
import Loader from '@/components/custom/loader';
import RoleTreeEditor, { type LeafSpec } from '@/components/custom/role-tree-editor';
import { useRoleModelCapability } from '@/hooks/use-role-model-capability';
import { useUser } from '@/hooks/use-user';
import { deleteCustomRole, upsertCustomRole, userRolesList } from '@/services/api';
import { invalidateRoleLists } from '@/lib/role-list-cache';
import {
  SHARED_COMPANY_UUID,
  treeInForce,
  type RoleTreeRow,
} from '@/lib/per-company-role-tree';
import { describeError, UNAVAILABLE_LABEL, WHO_CAN } from '@/lib/role-model-capability';

/* The leaves C1 measured on 181: the monitoring grants the ONE shared AGENT
   tree hands every agent in every company. They are the leaves a company most
   needs its own answer for, so they are the ones this panel edits. */
export const MONITORING_LEAVES: LeafSpec[] = [
  {
    path: 'plan_features.monitoring.access.ALL_CALLS',
    label: 'See every call in the company',
    meaning: 'Not only their own calls, and not only their own team’s.',
  },
  {
    path: 'plan_features.monitoring.action.listen',
    label: 'Listen to a live call',
    meaning: 'Neither person on the call is told.',
  },
  {
    path: 'plan_features.monitoring.action.wishper',
    label: 'Whisper to the person on the call',
    meaning: 'Only your own colleague hears you.',
  },
  {
    path: 'plan_features.monitoring.action.barge',
    label: 'Join a call that is already happening',
    meaning: 'Both people hear you.',
  },
  {
    path: 'plan_features.monitoring.action.hangup',
    label: 'End somebody else’s call',
    meaning: 'The call stops for both of them.',
  },
];

const rowsFrom = (list: unknown): RoleTreeRow[] =>
  (Array.isArray(list) ? list : [])
    .map((row: any) => ({
      company_uuid: String(row?.company_uuid || ''),
      name: String(row?.name || ''),
      permission: (row?.permission && typeof row.permission === 'object' ? row.permission : {}) as Record<
        string,
        unknown
      >,
    }))
    .filter((row) => row.name);

export interface CompanyRoleTreePanelProps {
  /** The role the table row is about. */
  roleName: string;
  onClose: () => void;
}

const CompanyRoleTreePanel = ({ roleName, onClose }: CompanyRoleTreePanelProps) => {
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const companyUuid = String((user as any)?.company_info?.uuid || (user as any)?.company_uuid || '').trim();
  /* ADMIN is the stored value for the account owner — see roles/role-names.ts.
     The storage is not renamed by this work. */
  const iAmAccountOwner = String((user as any)?.user_info?.role || '').toUpperCase() === 'ADMIN';

  const { capability, probing } = useRoleModelCapability();
  const enforced = capability.per_company_roles;

  const [problem, setProblem] = useState('');

  const {
    data: list,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['rolesList', 'companyRoleTree'],
    queryFn: userRolesList,
    select: (res: any) => res?.data?.data?.result?.rows,
  });

  const rows = useMemo(() => rowsFrom(list), [list]);
  /* The raw row, for the uuid a delete needs. */
  const companyRow = useMemo(
    () =>
      (Array.isArray(list) ? list : []).find(
        (row: any) => String(row?.company_uuid || '') === companyUuid && String(row?.name || '') === roleName,
      ),
    [list, companyUuid, roleName],
  );
  const sharedRow = useMemo(
    () =>
      (Array.isArray(list) ? list : []).find(
        (row: any) =>
          String(row?.company_uuid || '') === SHARED_COMPANY_UUID && String(row?.name || '') === roleName,
      ),
    [list, roleName],
  );

  const { source } = useMemo(
    () => treeInForce(rows, companyUuid, roleName),
    [rows, companyUuid, roleName],
  );

  const existingNames = useMemo(
    () =>
      (Array.isArray(list) ? list : [])
        .filter((row: any) => String(row?.company_uuid || '') === companyUuid)
        .map((row: any) => String(row?.name || '')),
    [list, companyUuid],
  );

  const done = (text: string) => {
    setProblem('');
    invalidateRoleLists(queryClient);
    queryClient.invalidateQueries({ queryKey: ['rolesList', 'companyRoleTree'] });
    if (text) refetch();
  };

  const { mutate: upsert, isPending: saving } = useMutation({
    mutationFn: (row: RoleTreeRow) =>
      upsertCustomRole({
        /* An existing copy is updated in place; the first change creates it. */
        ...(companyRow?.uuid ? { uuid: companyRow.uuid } : {}),
        name: row.name,
        description: companyRow?.description || sharedRow?.description || `${row.name} for this company`,
        permission: row.permission,
        role_uuid: sharedRow?.role_uuid || sharedRow?.uuid,
      }),
    onSuccess: () => done('saved'),
    onError: (failure: unknown) =>
      setProblem(describeError(failure, WHO_CAN.per_company_roles).message),
  });

  const { mutate: reset, isPending: resetting } = useMutation({
    mutationFn: () => deleteCustomRole(String(companyRow?.uuid || '')),
    onSuccess: () => done('reset'),
    onError: (failure: unknown) =>
      setProblem(describeError(failure, WHO_CAN.per_company_roles).message),
  });

  const busy = saving || resetting;

  return (
    <SettingCard
      title={`${roleName} · what this company allows`}
      description="Tick or untick what this role may do. The first change makes your company its own copy of the definition; resetting deletes that copy, so you go back to tracking the standard one."
      status={enforced ? undefined : 'coming-soon'}
      note={
        enforced ? undefined : (
          <>
            <strong>{UNAVAILABLE_LABEL}.</strong> Every company on the platform still shares one
            set of role definitions, so the live server would read the standard one whatever you
            ticked here. The boxes are shown so you can see what the role allows, and they cannot
            be changed until the server reads a company&rsquo;s own copy.
          </>
        )
      }
      aside={
        <Button type="button" variant="transparent" onClick={onClose}>
          Close
        </Button>
      }
    >
      {isLoading || probing ? (
        <Loader />
      ) : isError ? (
        <SettingRow
          label="That did not load"
          description="The role definitions could not be fetched."
          control={
            <Button type="button" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      ) : rows.length === 0 ? (
        <SettingRow
          label="No role definitions came back"
          description="There is nothing to show for this role yet."
        />
      ) : (
        <>
          <RoleTreeEditor
            companyUuid={companyUuid}
            roleName={roleName}
            rows={rows}
            leaves={MONITORING_LEAVES}
            existingNames={existingNames}
            readOnly={!enforced || busy}
            enforced={enforced}
            onSave={(row) => upsert(row)}
            onReset={() => reset()}
          />

          {source === 'company-copy' && enforced ? (
            <SettingRow
              label="Back to the standard definition"
              description="Deletes your copy. This role then follows the standard definition again, including any later improvement to it."
              control={
                <Button type="button" variant="outline" disabled={busy} onClick={() => reset()}>
                  {resetting ? 'Resetting…' : 'Reset to default'}
                </Button>
              }
            />
          ) : null}

          {/* Only the account owner may hand out account ownership. The server
              rule (decideRoleChange) enforces it; this only stops showing a
              control to somebody who could never use it. */}
          {iAmAccountOwner ? (
            <SettingRow
              label="Making somebody an account owner"
              description="Only you can do this, and it is done on the person rather than on a role. A role never carries account ownership."
              status="active"
            />
          ) : null}
        </>
      )}

      {problem ? (
        <SettingRow label="Not saved" description={<span role="alert">{problem}</span>} />
      ) : null}
    </SettingCard>
  );
};

export default CompanyRoleTreePanel;
