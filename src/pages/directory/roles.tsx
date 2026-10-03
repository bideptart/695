import { Fragment, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, MoreHorizontal, Pencil, Shield, Trash2, Users, type LucideIcon } from 'lucide-react';
import { deleteCustomRole, getUserList, userRolesList } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { useUser } from '@/hooks/use-user';
import { Ic } from '@/components/mcm/icons';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import AlertConfirm from '@/components/custom/alert-confirm';
import AddNewRole from '@/pages/admin-settings/roles/add-new-role';
import AssignUsersModal from '@/pages/admin-settings/roles/assign-users-modal';
import { AreaNav } from '@/pages/admin-settings/roles/area-nav';
import CompanyRoleTreePanel from '@/pages/admin-settings/roles/company-role-tree-panel';
import RoleDifferenceBadge from '@/pages/admin-settings/roles/role-difference-badge';
import {
  OWNER_ROLE_KEY,
  isOwnerRole,
  roleDisplayDescription,
  roleDisplayName,
} from '@/pages/admin-settings/roles/role-names';
import { DirectoryPage, EmptyRow, SearchChip } from './page-shell';
import { DEFAULT_PAGE_SIZE, DirectoryPager, pageSlice } from './pager';

/**
 * Directory ▸ Roles — what people are allowed to do.
 *
 * The console version of the Admin roles list, reading the same
 * `userRolesList` and reusing the platform's own create/edit and assign-users
 * flows. Admin ▸ People ▸ Roles renders this too, so there is one screen rather
 * than two that drift apart.
 *
 * THE OWNER ROW
 *
 * The list endpoint builds its "system" rows from the plan's role_features
 * table, and the platform only ever writes role_features for AGENT, SUB-ADMIN
 * and MANAGER — so the owner role (stored as ADMIN) never comes back, and the
 * one role that the server actually enforces was the one role this screen did
 * not show. When it is missing it is added here, read-only, with a head count
 * from the user list. If a future build does return it, the server's row wins.
 */

type Role = {
  uuid?: string;
  role_uuid?: string;
  name?: string;
  description?: string;
  company_uuid?: string;
  type?: string;
  predefined_key?: string | null;
  user_count?: number;
  users_count?: number;
  total_users?: number;
  usersCount?: number;
  users?: unknown[];
};

/** The count arrives under one of several keys depending on the endpoint. */
const usersOn = (role: Role) =>
  role?.user_count ??
  role?.users_count ??
  role?.total_users ??
  role?.usersCount ??
  (Array.isArray(role?.users) ? role.users.length : 0) ??
  0;

/** A predefined role belongs to the platform and cannot be edited or removed. */
const isSystemRole = (role: Role) => role?.company_uuid === 'PREDEFINED' || Boolean(role?.predefined_key);

type RoleAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  separated?: boolean;
};

/* One "More" button per row instead of up to five separate icon buttons,
   in the same shape as People's row menu - a row that can assign, view,
   duplicate, edit AND delete a role was five circles wide before this,
   which read as a different, busier product than the rest of Directory. */
const RoleRowActions = ({
  items,
  name,
}: {
  items: Array<RoleAction | false | '' | null | undefined>;
  name: string;
}) => {
  const list = items.filter((item): item is RoleAction => Boolean(item));
  if (!list.length) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        className="mcm-rowact mcm-rowact-more"
        aria-label={`More actions for ${name}`}
        title="More actions"
      >
        <MoreHorizontal className="h-5 w-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        collisionPadding={16}
        className="w-52 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]"
      >
        <DropdownMenuLabel className="truncate px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
          {name}
        </DropdownMenuLabel>
        {list.map((item, index) => {
          const ItemIcon = item.icon;
          return (
            <Fragment key={item.key}>
              {item.separated && index > 0 && !list[index - 1]?.separated ? (
                <DropdownMenuSeparator className="my-1 bg-gray-100" />
              ) : null}
              <DropdownMenuItem
                onSelect={item.onSelect}
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] ${
                  item.danger
                    ? 'text-red-600 focus:bg-red-50 focus:text-red-700'
                    : 'text-gray-700 focus:bg-gray-100 focus:text-gray-900'
                }`}
              >
                <ItemIcon
                  className={`h-4 w-4 shrink-0 ${item.danger ? 'text-red-500' : 'text-gray-400'}`}
                  strokeWidth={1.75}
                />
                <span className="min-w-0 flex-1">{item.label}</span>
              </DropdownMenuItem>
            </Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const Roles = () => {
  const queryClient = useQueryClient();
  const { user } = useUser();
  const { pathname } = useLocation();
  const isAdmin = user?.user_info?.role === 'ADMIN';
  const companyUuid = String(
    (user as any)?.company_info?.uuid || (user as any)?.company_uuid || '',
  ).trim();
  /* The same component serves /directory?view=roles. The access-control step
     strip belongs to the Admin area, where the other steps live. */
  const inAdminArea = pathname.startsWith('/admin-settings');

  const [search, setSearch] = useState('');
  /* C1: the role whose per-company tree is open below the table, if any. */
  const [tuningRole, setTuningRole] = useState('');
  const [editing, setEditing] = useState<Role | null>(null);
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState<Role | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);

  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const { data: listed = [], isPending, refetch, isFetching } = useQuery({
    queryKey: ['rolesList', 'directoryRoles'],
    queryFn: () => userRolesList({ page: 1, limit: 200 }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
  });

  const serverHasOwner = useMemo(
    () => (listed as Role[]).some((role) => isOwnerRole(role?.name)),
    [listed],
  );

  /* How many people hold the owner role: one request for one row, reading the
     total the list endpoint already returns. Only made when the row has to be
     built here. */
  const { data: ownerCount } = useQuery({
    queryKey: ['directoryPeople', 'ownerCount'],
    queryFn: () =>
      getUserList({ page: 1, limit: 1, filter: [{ key: 'role', value: OWNER_ROLE_KEY }] }),
    select: (res: any) => Number(res?.data?.data?.result?.total),
    enabled: !isPending && !serverHasOwner,
  });

  const roles: Role[] = useMemo(() => {
    if (isPending || serverHasOwner) return listed;
    const owner: Role = {
      uuid: 'owner-role',
      name: OWNER_ROLE_KEY,
      description: '',
      company_uuid: 'PREDEFINED',
      type: 'system',
      user_count: Number.isFinite(ownerCount) ? ownerCount : undefined,
    };
    return [owner, ...listed];
  }, [listed, isPending, serverHasOwner, ownerCount]);

  const { mutate: removeRole, isPending: isDeleting } = useMutation({
    mutationFn: deleteCustomRole,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['rolesList'] });
      handleAlert({ text: 'Role deleted', type: 'success' });
      setDeleting(null);
    },
  });

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return roles;
    return roles.filter((role: Role) =>
      [role?.name, roleDisplayName(role?.name), role?.description]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [roles, search]);

  /* A half-built role is worth as much as a half-typed invite, and until now
     the X, Escape and a click outside all threw it away without asking. The
     form reports whether anything has been typed; this turns that into the
     same "Discard?" step the Add people popup has. `closeForm` itself stays
     unguarded because a successful save calls it, and asking "discard?" the
     moment something saved would be nonsense. */
  const [isRoleFormDirty, setIsRoleFormDirty] = useState(false);

  const closeForm = () => {
    setCreating(false);
    setEditing(null);
    setIsRoleFormDirty(false);
    queryClient.invalidateQueries({ queryKey: ['rolesList'] });
  };

  const { attemptClose: attemptCloseRoleForm, discardConfirmProps: roleDiscardConfirmProps } =
    useDiscardConfirm({
      isDirty: isRoleFormDirty,
      onClose: closeForm,
      headerText: 'Discard this role?',
      message: "The name, description and permissions you've set haven't been saved.",
    });

  return (
    <>
      <DirectoryPage
        title="Roles"
        description="What each person sees in this app — and how many people hold each role."
        /* Honest about where the gate is. The tick boxes decide what this app
           shows and hides, and the server reads the same tree on the People
           routes, media, devices and company settings, plus admin scope on
           remove / edit / role change / restore / suspend. Roles management
           itself has no tree key yet, so it stays owner-and-admin only. */
        info={
          <>
            A role sets what a person can see and do in this app.
            <span className="mcm-infotip-sub">
              Only the Account owner and admins can change roles, and the owner role is fixed.
              Duplicate one of the four built-in roles if you need different permissions.
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Step 2 of the access-control tour. Steps 1 and 3 and the
                reference table are not in the sidebar, so without this strip
                the tour dead-ended here. */}
            {inAdminArea && isAdmin ? <AreaNav current="/admin-settings/roles" /> : null}
            {isAdmin ? (
              <button type="button" className="btn primary" onClick={() => setCreating(true)}>
                <Ic n="plus" />
                New role
              </button>
            ) : null}
          </div>
        }
        pager={
        <DirectoryPager
          total={visible.length}
          page={page}
          pageSize={pageSize}
          onPage={setPage}
          onPageSize={setPageSize}
          onRefresh={refetch}
          isRefreshing={isFetching}
          noun="role"
        />
      }
        filters={
          <>
            <SearchChip value={search} onChange={setSearch} placeholder="Search roles" />
            <span className="mcm-stat is-live" style={{ marginLeft: 'auto' }}>
              {visible.length} of {roles.length}
            </span>
          </>
        }
      >
        <table>
          <thead>
            <tr>
              <th>Role</th>
              <th>Type</th>
              <th>People</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {isPending ? (
              <EmptyRow span={4} message="Loading roles…" />
            ) : visible.length ? (
              pageSlice(visible, page, pageSize).map((role: Role) => {
                const system = isSystemRole(role);
                const owner = isOwnerRole(role?.name);
                return (
                  <tr key={role?.uuid || role?.role_uuid || role?.name}>
                    <td>
                      {/* The stored name is an authorisation gate - the platform
                          compares role strings directly - so only the label
                          changes here, never the value. */}
                      <div className="list-row-name">{roleDisplayName(role?.name)}</div>
                      <div className="list-row-sub">
                        {roleDisplayDescription(role?.name, role?.description) || 'No description'}
                      </div>
                    </td>
                    <td>
                      <span className={system ? 'tag neu' : 'tag acc'}>
                        {owner ? 'Built in · owner' : role.predefined_key ? 'Predefined' : system ? 'Built in' : 'Custom'}
                      </span>
                      {/* How far this company's copy has drifted from the standard one. */}
                      <RoleDifferenceBadge roleName={String(role?.name || '')} companyUuid={companyUuid} />
                    </td>
                    <td className="num">
                      {owner && role?.user_count === undefined ? '—' : usersOn(role)}
                    </td>
                    <td>
                      {/* The owner role is read-only on purpose: the server
                          decides what ADMIN can do, and assigning it from
                          here is refused by the assign dialog anyway. */}
                      {owner ? (
                        <span className="list-row-sub">Cannot be changed</span>
                      ) : (
                        <RoleRowActions
                          name={roleDisplayName(role?.name)}
                          items={[
                            /* `!owner` on assign, view and duplicate: the same
                               rules as today's row buttons - none of them is
                               offered on the Account Owner role. */
                            isAdmin &&
                              !owner && {
                              key: 'assign',
                              label: `Assign people to ${roleDisplayName(role?.name)}`,
                              icon: Users,
                              onSelect: () => setAssigning(role),
                            },
                            /* Looking at a built-in role: Manager, Agent and
                               Sub-admin had only "assign people", so there was
                               no way to see what they actually permit. The
                               drawer already copes - it hides its Save button
                               for a platform role, so opening one is read-only
                               without any extra work. It simply had nothing to
                               open it. */
                            isAdmin &&
                              system &&
                              !owner && {
                                key: 'view',
                                label: `See what ${roleDisplayName(role?.name)} can do`,
                                icon: Eye,
                                onSelect: () => setEditing(role),
                              },
                            /* Copying any role into one you own. A built-in
                               role cannot be edited - its owner is the literal
                               string PREDEFINED, shared by every company on
                               the platform - so this is the way forward:
                               "Manager, but without billing" without
                               rebuilding it from nothing. Passing the role
                               WITHOUT its uuid is what makes this a copy
                               rather than an edit. */
                            isAdmin &&
                              !owner && {
                              key: 'duplicate',
                              label: system
                                ? `Make my own copy of ${roleDisplayName(role?.name)}`
                                : `Duplicate ${roleDisplayName(role?.name)}`,
                              icon: Copy,
                              onSelect: () =>
                                setEditing({
                                  name: `${roleDisplayName(role?.name)} (copy)`,
                                  description: roleDisplayDescription(
                                    role?.name,
                                    role?.description,
                                  ),
                                  permission: (role as any)?.permission,
                                  role_uuid: role?.role_uuid,
                                } as Role),
                            },
                            /* Predefined roles belong to the platform - the
                               platform's own screen refuses these too. */
                            isAdmin &&
                              !system && {
                                key: 'edit',
                                label: `Edit ${role?.name}`,
                                icon: Pencil,
                                onSelect: () => setEditing(role),
                              },
                            /* C1's per-company tree, added after the menu was
                               built: the same toggle the row button had, so the
                               panel under the table opens and closes as before. */
                            isAdmin &&
                              !owner && {
                                key: 'tune',
                                label: 'Tune for this company',
                                icon: Shield,
                                onSelect: () =>
                                  setTuningRole((open) =>
                                    open === String(role?.name || '') ? '' : String(role?.name || ''),
                                  ),
                              },
                            isAdmin &&
                              !system && {
                                key: 'delete',
                                label: `Delete ${role?.name}`,
                                icon: Trash2,
                                danger: true,
                                separated: true,
                                onSelect: () => setDeleting(role),
                              },
                          ]}
                        />
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <EmptyRow
                span={4}
                message={roles.length ? 'No roles match that search.' : 'No roles yet.'}
              />
            )}
          </tbody>
        </table>

        {tuningRole ? (
          <CompanyRoleTreePanel roleName={tuningRole} onClose={() => setTuningRole('')} />
        ) : null}
      </DirectoryPage>

      {/* A popup, the same one Add people uses.

          This was a side drawer, and a drawer is the wrong shape for this
          form. Everything that decides the role — the "start empty" option and
          the whole permission tree — sits below the name, the description and
          six ready-made roles, so in a tall narrow panel the screen ended at a
          list of radio buttons with Save underneath and read as unfinished.
          The dialog gives it the room it needs, pins the title and the buttons,
          and scrolls only the middle, so Save is never out of sight and there
          is always something visibly below the fold. */}
      {(creating || editing) && (
        <Dialog
          open={creating || Boolean(editing)}
          onOpenChange={(value) => !value && attemptCloseRoleForm()}
        >
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-950/30 backdrop-blur-[1px]"
            className="flex max-h-[min(88vh,860px)] w-[min(900px,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-0 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.35)]"
          >
            {/* A bare line of text over a name box and a lot of white. It gets
                the same head as the rest of them, and a line saying what a role
                actually decides - which is the thing an admin is about to set. */}
            <div className="flex items-start gap-3 border-b border-gray-100 px-6 pt-5 pb-4">
              <span
                aria-hidden="true"
                className="flex size-10 flex-none items-center justify-center rounded-xl bg-primary/10 text-primary"
              >
                <Ic n="shield" size={18} />
              </span>
              <div className="min-w-0 flex-1">
                {/* A copy has a name but no uuid, so it is a new role being created
                    and must not say "Update" — the heading is the main thing telling
                    an admin whether they are about to change a role people hold. */}
                <DialogTitle className="text-[17px] leading-tight font-semibold text-gray-900">
                  {editing?.uuid
                    ? `${isSystemRole(editing) ? 'View' : 'Update'} role (${roleDisplayName(editing?.name)})`
                    : editing
                      ? `New role (from ${editing?.name || ''})`
                      : 'New role'}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-gray-500">
                  {editing && isSystemRole(editing)
                    ? 'A built-in role. You can read what it allows, and duplicate it to make your own.'
                    : 'Name it, then tick what anyone holding it can see and do.'}
                </DialogDescription>
              </div>
              <button
                type="button"
                onClick={attemptCloseRoleForm}
                aria-label="Close"
                className="-mt-1 -mr-1.5 flex size-9 flex-none items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
              >
                <Ic n="x" size={14} />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-5 pt-3 pb-5">
              <AddNewRole
                drawerState={creating || Boolean(editing)}
                roleData={editing || null}
                viewPermission={Boolean(editing && isSystemRole(editing))}
                setDrawerState={closeForm}
                onCancel={attemptCloseRoleForm}
                onDirtyChange={setIsRoleFormDirty}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      <AlertConfirm {...roleDiscardConfirmProps} />

      {assigning ? (
        <AssignUsersModal
          open={Boolean(assigning)}
          setOpen={(value: boolean) => !value && setAssigning(null)}
          roleData={assigning}
        />
      ) : null}

      <AlertConfirm
        {...{
          apiLoading: isDeleting,
          open: Boolean(deleting),
          setOpen: (value: boolean) => !value && setDeleting(null),
          onConfirm: () => {
            const id = deleting?.uuid || deleting?.role_uuid;
            if (!id) {
              handleAlert({ text: 'This role has no id to delete.', type: 'error' });
              setDeleting(null);
              return;
            }
            removeRole(id);
          },
          onCancel: () => setDeleting(null),
          onClose: () => setDeleting(null),
          confirmBtnText: 'Delete',
          closeBtnText: 'Cancel',
          descriptionTextComp: (
            <div className="text-md">
              Delete <strong>{roleDisplayName(deleting?.name)}</strong>? People holding it will
              need another role.
            </div>
          ),
        }}
      />
    </>
  );
};

export default Roles;
