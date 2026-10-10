/* The prototype's "Delete role" dialog.
 *
 * When the whole roster is in hand and somebody holds the role, they are moved
 * first — with the same bulk-assign request the Assign people dialog sends —
 * so nobody is left without a role. When the roster is not whole (more people
 * than one request returns), the dialog says what the old one said instead:
 * the people holding it will need another role.
 */
import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { assignRoleBulkUsers, deleteCustomRole } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { invalidateRoleLists } from '@/lib/role-list-cache';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { PrlModal, assignIdOf, isOwnerRow, isSystemRow, roleIdOf, roleName, type Role, type RolesData } from './roles-shared';

export const DeleteRoleModal = ({
  role,
  data,
  onClose,
  onDeleted,
}: {
  role: Role | null;
  data: RolesData;
  onClose: () => void;
  onDeleted?: () => void;
}) => {
  const queryClient = useQueryClient();
  const { roles } = data;
  const holders = role ? data.holdersOf(role) : [];
  const mustMove = holders.length > 0 && data.rosterComplete;
  const targets = roles.filter((r) => !isOwnerRow(r) && roleIdOf(r) !== roleIdOf(role));
  const [moveTo, setMoveTo] = useState('');

  useEffect(() => {
    if (!role) return;
    const agent = targets.find((r) => isSystemRow(r) && String(r.name).toUpperCase() === 'AGENT');
    setMoveTo(roleIdOf(agent || targets[0]));
  }, [role]);

  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const id = role?.uuid || role?.role_uuid;
      if (!id) throw new Error('This role has no id to delete.');
      if (mustMove) {
        const targetId = assignIdOf(roles.find((r) => roleIdOf(r) === moveTo));
        if (!targetId) throw new Error('Pick the role to move them to.');
        await assignRoleBulkUsers({ role_uuid: targetId, users: holders.map((p) => p.uuid) });
      }
      return deleteCustomRole(id);
    },
    onSuccess: () => {
      invalidateRoleLists(queryClient);
      invalidateGlobalUsersDirectory(queryClient);
      queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
      queryClient.invalidateQueries({ queryKey: ['rolesAuditLog'] });
      handleAlert({ text: 'Role deleted', type: 'success' });
      onClose();
      onDeleted?.();
    },
    onError: (error: any) => {
      handleAlert({
        text: error?.response?.data?.message || error?.message || 'The role could not be deleted.',
        type: 'error',
      });
    },
  });

  return (
    <PrlModal
      open={Boolean(role)}
      onClose={() => !isPending && onClose()}
      title={`Delete “${roleName(role)}”?`}
      testId="delete-role-modal"
      footer={
        <>
          <button type="button" className="pk-btn" onClick={onClose} disabled={isPending}>
            Cancel
          </button>
          <button
            type="button"
            className="pk-btn dangerfill"
            disabled={isPending || (mustMove && !moveTo)}
            onClick={() => mutate()}
          >
            <Trash2 aria-hidden="true" />
            {isPending ? 'Deleting…' : 'Delete role'}
          </button>
        </>
      }
    >
      {mustMove ? (
        <>
          <p className="prl-p">
            <b>
              {holders.length} {holders.length === 1 ? 'person holds' : 'people hold'} this role
            </b>{' '}
            ({holders.slice(0, 6).map((p) => p.name).join(', ')}
            {holders.length > 6 ? '…' : ''}). Nobody is left without a role, so they move first:
          </p>
          <label className="prl-fl" htmlFor="prl-move">
            Move them to
          </label>
          <select
            id="prl-move"
            className="pk-select prl-full"
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
          >
            {targets.map((r) => (
              <option key={roleIdOf(r)} value={roleIdOf(r)}>
                {roleName(r)}
              </option>
            ))}
          </select>
        </>
      ) : (
        <p className="prl-p">
          {data.rosterComplete
            ? 'Nobody holds it. This can’t be undone.'
            : 'People holding it will need another role. This can’t be undone.'}
        </p>
      )}
    </PrlModal>
  );
};

export default DeleteRoleModal;
