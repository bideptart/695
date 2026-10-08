/* Admin › People — everyone in the company on ONE screen.
 *
 * Until now adding, editing, deleting and assigning numbers lived here while
 * suspending, restoring, exporting and bulk role changes lived under
 * Directory › People. An administrator had to know which screen held which
 * verb. Both reference products keep one Users page with tabs and bulk
 * actions; this screen does the same and reuses the pieces that already
 * worked: the Directory's row engine (usePeopleRows), its removed-people tab
 * (RemovedPeople), and the add / edit / role / number drawers and modals of
 * the old Admin screen.
 *
 * Tabs: Active · Pending (invites, with expiry) · Removed (72-hour restore) ·
 * Reserved numbers (unassigned and released numbers, so a leaver's number is
 * visible instead of lost). New columns: last signed in. New verbs: sign out
 * everywhere, bulk suspend / remove / sign-out. */
import { FC, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, SearchLine } from '@/assets/icons';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import SideDrawer from '@/components/custom/side-drawer';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomAvatar from '@/components/custom/custom-avatar';
import CustomTooltip from '@/components/custom/custom-tooltip';
import useDebounce from '@/hooks/use-debounce';
import { useDiscardConfirm } from '@/hooks/use-discard-confirm';
import { useUser } from '@/hooks/use-user';
import { useCompanyFeatures } from '@/hooks/rbac';
import { handleAlert } from '@/lib/utils';
import { invalidateGlobalUsersDirectory } from '@/lib/invalidate-global-users-directory';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { buildRosterCsv } from '@/lib/user-roster-export';
import { fetchAllPages, PEOPLE_MAX_PAGES } from '@/lib/fetch-all-pages';
import { locksFor } from '@/lib/admin-scope';
import {
  allNumbersList,
  assignRoleBulkUsers,
  deleteMember,
  getRoleList,
  getUserList,
  listDeletedMembers,
  pendingInvites,
  reactivateMember,
  releasedNumbersList,
  resendInvite,
  signOutEverywhere,
  suspendMember,
} from '@/services/api';
import usePeopleRows, { PERSON_STATE_LABEL, PersonRow } from '@/pages/directory/people-rows';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import RemovedPeople from '@/pages/directory/people-removed';
import AddUsers from './add-users';
import UpdateForwarding from './update-forwarding';
import RoleChangeModal from './role-change-modal';
import AssignCallerIdModal from './add-users/assign-caller-id-modal';
import MultipleAssignNumber from './add-users/multiple-assign-number';
import AddFaxLineDialog from '@/pages/directory/add-fax-line-dialog';
import {
  canChangeRole,
  inviteBadgeText,
  LAST_SEEN_FILTERS,
  LastSeenFilter,
  lastSeenText,
  lastSignInMap,
  matchesLastSeen,
  nextSort,
  pendingInviteMap,
  PeopleSort,
  PeopleSortKey,
  personTab,
  PersonTab,
  planOffLabel,
  sortPeople,
} from '@/lib/people-screen';
import { INVITE_REVOKE_LIVE, REVOKE_NOT_LIVE_NOTE, revokeInvite } from '@/lib/invite-revoke';
import {
  C12_AVAILABILITY_QUERY_KEY,
  describeC12Error,
  probeC12,
  readPeopleByManager,
} from '@/lib/c12-api';

type BulkAction = 'role' | 'suspend' | 'remove' | 'signout';

const TABS: Array<{ key: PersonTab; label: string }> = [
  { key: 'active', label: 'Active' },
  { key: 'pending', label: 'Pending' },
  { key: 'removed', label: 'Removed' },
  { key: 'reserved', label: 'Reserved numbers' },
];

/* The roster is asked for again once a minute, and straight after anything
   this screen changes. It used to ride the 2-second live clock. */
const PEOPLE_REFRESH_MS = 60_000;
const QUIET = { hideToastOnError: true } as const;
const FILTER_SELECT = 'h-9 w-full sm:w-auto sm:max-w-[11rem] rounded-md border bg-background px-2 text-sm';

const errorText = (error: any, fallback: string) =>
  String(error?.response?.data?.message || error?.message || fallback);

const SortHeader = ({
  sortKey,
  label,
  sort,
  onSort,
  className = '',
}: {
  sortKey: PeopleSortKey;
  label: string;
  sort: PeopleSort;
  onSort: (key: PeopleSortKey) => void;
  className?: string;
}) => {
  const active = sort?.key === sortKey;
  return (
    <th className={className} aria-sort={active ? (sort?.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" className="mcm-sort" onClick={() => onSort(sortKey)}>
        {label}
        <span className="mcm-sort-mark" aria-hidden>{active ? (sort?.desc ? '\u25BC' : '\u25B2') : '\u21C5'}</span>
      </button>
    </th>
  );
};

const PeopleScreen: FC = () => {
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const companyUuid = String(user?.company_info?.uuid || user?.company_uuid || '').trim();
  const myRole = String(user?.user_info?.role || '').toUpperCase();
  const isOwner = myRole === 'ADMIN';
  const isAdministrator = ['ADMIN', 'MANAGER', 'SUB-ADMIN'].includes(myRole);
  const myUuid = String(user?.uuid || user?.user_info?.uuid || '');
  const { features } = useCompanyFeatures();
  const virtualNumbersAccess = (features as any)?.plan_features?.virtual_numbers?.action;

  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<PersonTab>('active');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 400);
  const [location, setLocation] = useState('All');
  const [group, setGroup] = useState('All');
  const [roleFilter, setRoleFilter] = useState('All');
  const [lastSeen, setLastSeen] = useState<LastSeenFilter>('any');
  const [sort, setSort] = useState<PeopleSort>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);
  const [bulkRole, setBulkRole] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [reinviting, setReinviting] = useState(false);

  /* Drawers and modals, exactly as the old Admin screen wired them. */
  const [drawerState, setDrawerState] = useState<any>({});
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [multipleAssignUsers, setMultipleAssignUsers] = useState<any[]>([]);
  const [showMultipleAssignModal, setShowMultipleAssignModal] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: 'remove' | 'signout' | 'suspend' | 'revoke'; row: PersonRow } | null>(null);
  const [addingFaxLine, setAddingFaxLine] = useState<any>(null);
  /* The Add people form (add-users/index.tsx) reports up whether it has
     anything typed - its own Cancel button already asks before discarding,
     but this dialog's X, Escape and outside-click bypass that button
     entirely, so they need their own gate on the same signal. */
  const [isAddUserFormDirty, setIsAddUserFormDirty] = useState(false);
  const closeAddUserDialog = () =>
    setDrawerState((prev: any) => ({ ...prev, addUser: false }));
  const { attemptClose: attemptCloseAddUserDialog, discardConfirmProps: addUserDiscardConfirmProps } =
    useDiscardConfirm({
      isDirty: isAddUserFormDirty,
      onClose: closeAddUserDialog,
      headerText: 'Discard this invite?',
      message: "What you've entered hasn't been saved.",
    });

  /* The whole roster, every page of it: filters on state, role, location,
     group and last sign-in are answered here, in the browser, so the company
     has to be in hand. Presence, queues and skills are not shown on this
     screen, so they are not asked for. */
  const {
    rows,
    isLoading,
    isError: isRosterError,
    isFetching,
    refetch: refetchRoster,
    isStatesError,
    refetchStates,
    locations,
    groups,
    myScope,
  } = usePeopleRows(
    { page: 1, limit: 200, search: debouncedSearch || undefined, loadAll: true },
    { refetchInterval: PEOPLE_REFRESH_MS, lite: true, quiet: true },
  );

  /* The paged list does not send last_login_at; its `dropdown` shape does,
     company-scoped from the token like the rest. Asked for once. */
  const lastSignIn = useQuery({
    queryKey: ['peopleLastSignIn', companyUuid],
    queryFn: () =>
      fetchAllPages((params) => getUserList({ ...params, displayType: 'dropdown' }, QUIET), {}, { maxPages: PEOPLE_MAX_PAGES }),
    select: lastSignInMap,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const signInMap = lastSignIn.data ?? null;
  const signInKnown = Boolean(signInMap) || rows.some((row) => row.raw && 'last_login_at' in row.raw);
  const lastSeenOf = useCallback(
    (row: PersonRow) => {
      if (row.raw && row.raw.last_login_at) return row.raw.last_login_at;
      return signInMap?.get(row.uuid) ?? null;
    },
    [signInMap],
  );
  useEffect(() => {
    if (!signInKnown && lastSeen !== 'any') setLastSeen('any');
  }, [signInKnown, lastSeen]);

  const { data: invitesData } = useQuery({
    queryKey: ['pendingInvites'],
    queryFn: pendingInvites,
    staleTime: 60 * 1000,
  });
  const invites = useMemo(() => pendingInviteMap(invitesData?.data?.data?.result?.pending), [invitesData]);

  /* The same rule as the one-person dialog: a built-in role is sent by its
     role_uuid, a custom one by its own uuid. */
  const { data: roleOptions = [] } = useQuery({
    queryKey: ['roleList', 'people-screen'],
    queryFn: async () => {
      const res: any = await getRoleList();
      const list = res?.data?.data?.result?.rows || [];
      return (Array.isArray(list) ? list : [])
        .map((r: any) => ({
          value: String((String(r?.type || '').toLowerCase() === 'custom' ? r?.uuid : r?.role_uuid) || ''),
          name: roleDisplayName(r?.name || r?.label || ''),
        }))
        .filter((r: any) => r.value);
    },
    enabled: isAdministrator,
    staleTime: 5 * 60 * 1000,
  });

  /* Free means nobody and nothing answers it: the list's own `inventory`
     filter (no person, no call handling). A number ringing a queue, a menu or
     a fax line is in use. Released numbers are in ageing and never resold. */
  const { data: reserved = [], isPending: isReservedLoading } = useQuery({
    queryKey: ['peopleReservedNumbers', companyUuid],
    queryFn: async () => {
      const [numbers, released]: any[] = await Promise.all([
        fetchAllPages((params) => allNumbersList({ ...params, type: 'inventory' })),
        releasedNumbersList({ company_uuid: companyUuid, page: 1, limit: 200 }),
      ]);
      const unassigned = (Array.isArray(numbers) ? numbers : [])
        .filter((n) => !n?.user_uuid && !n?.owner_uuid && !(Array.isArray(n?.features) && n.features.includes('fax')))
        .map((n) => ({ number: String(n?.did_number || ''), kind: 'unassigned', since: n?.buy_date || '', note: n?.did_name || '' }));
      const rel = (released?.data?.data?.result?.rows || released?.data?.data?.rows || released?.data?.data || []) as any[];
      const releasedRows = (Array.isArray(rel) ? rel : []).map((n) => ({ number: String(n?.did_number || ''), kind: 'released', since: n?.deleted_at || '', note: n?.user_name || n?.did_name || '' }));
      return [...unassigned, ...releasedRows].filter((n) => n.number);
    },
    enabled: tab === 'reserved' && Boolean(companyUuid),
  });

  const { data: removedCount = 0 } = useQuery({
    queryKey: ['directoryRemovedPeople'],
    queryFn: listDeletedMembers,
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return Array.isArray(result?.rows) ? result.rows.length : 0;
    },
    enabled: isAdministrator,
    staleTime: 60 * 1000,
  });

  const invalidateAll = useCallback(() => {
    ['directoryPeople', 'directoryPersonStates', 'directoryPersonScopes', 'fetchUsersList', 'pendingInvites', 'directoryRemovedPeople'].forEach((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    );
    invalidateGlobalUsersDirectory(queryClient);
  }, [queryClient]);

  /* Say what the server said: it answers OK with ok:false when the link was
     made but the e-mail did not go. */
  const resendOutcome = (res: any): { sent: boolean; message: string } => {
    const result = res?.data?.data?.result || {};
    const message = String(res?.data?.data?.message || '');
    return result?.ok === false
      ? { sent: false, message: message || 'The link was made, but the e-mail could not be sent. Please try again in a minute.' }
      : { sent: true, message: message || 'Invite sent again.' };
  };
  const { mutate: doResend, isPending: isResending } = useMutation({
    mutationFn: (data: { user_uuid: string }) => resendInvite(data, QUIET),
    onSuccess: (res: any) => {
      const outcome = resendOutcome(res);
      handleAlert({ type: outcome.sent ? 'success' : 'warning', text: outcome.message });
      invalidateAll();
    },
    onError: (e: any) => handleAlert({ type: 'error', text: errorText(e, 'Could not resend the invite.') }),
  });
  /* Written now so that turning it on is one constant rather than a second
     round of UI work. `revokeInvite` refuses while INVITE_REVOKE_LIVE is false,
     and the button that would call it is disabled, so this never fires today.
     See lib/invite-revoke.ts for what must be true of the live host first. */
  const { mutate: doRevoke, isPending: isRevoking } = useMutation({
    mutationFn: revokeInvite,
    onSuccess: () => { handleAlert({ type: 'success', text: 'Invite taken back. That link no longer works.' }); setConfirm(null); invalidateAll(); },
    onError: (e: any) => handleAlert({ type: 'error', text: e?.response?.data?.message || e?.message || 'Could not take that invite back.' }),
  });
  const { mutate: doRemove, isPending: isRemoving } = useMutation({
    mutationFn: (id: string) => deleteMember(id, QUIET),
    onSuccess: () => { handleAlert({ type: 'success', text: 'Removed. They can be restored for 72 hours.' }); setConfirm(null); invalidateAll(); invalidateNumberLists(queryClient); },
    onError: (e: any) => handleAlert({ type: 'error', text: errorText(e, 'Could not remove this person.') }),
  });
  const { mutate: doSuspend, isPending: isSuspending } = useMutation({
    mutationFn: (id: string) => suspendMember(id, QUIET),
    onSuccess: () => { handleAlert({ type: 'success', text: 'Suspended. Their sessions have ended.' }); setConfirm(null); invalidateAll(); },
    onError: (e: any) => handleAlert({ type: 'error', text: errorText(e, 'Could not suspend this person.') }),
  });
  const { mutate: doReactivate } = useMutation({
    mutationFn: reactivateMember,
    onSuccess: () => { handleAlert({ type: 'success', text: 'Reactivated.' }); invalidateAll(); },
    onError: (e: any) => handleAlert({ type: 'error', text: e?.response?.data?.message || 'Could not reactivate this person.' }),
  });
  const { mutate: doSignOut, isPending: isSigningOut } = useMutation({
    mutationFn: (id: string) => signOutEverywhere(id, QUIET),
    onSuccess: (res: any) => {
      const n = Number(res?.data?.data?.result?.sessions_ended ?? res?.data?.data?.sessions_ended ?? 0);
      handleAlert({ type: 'success', text: n ? `Signed out on ${n} device${n === 1 ? '' : 's'}.` : 'They were not signed in anywhere.' });
      setConfirm(null);
      invalidateAll();
    },
    onError: (e: any) => handleAlert({ type: 'error', text: errorText(e, 'Could not sign this person out.') }),
  });

  /* What the server will refuse, offered to nobody. A group admin or a
     supervisor never changes who a person is; a location or group admin
     reaches only their own scope; only the owner acts on the owner. */
  const identityLockedForMe =
    ['SUB-ADMIN', 'SUPERVISOR'].includes(myRole) || myScope?.role === 'SUB-ADMIN' || myScope?.role === 'SUPERVISOR';
  const locksOf = (row: PersonRow) => locksFor(myScope, { locationUuid: row.locationUuid, groupUuids: row.groupUuids });
  const canActOn = (row: PersonRow) => {
    if (!isAdministrator) return false;
    if (row.uuid === myUuid) return false;
    if (row.role === 'ADMIN' && !isOwner) return false;
    return !locksOf(row).edit;
  };
  const canChangeIdentity = (row: PersonRow) => canActOn(row) && !identityLockedForMe && !locksOf(row).identity;
  const canEdit = (row: PersonRow) => row.uuid === myUuid || canActOn(row);

  const lastSeenFilters = signInKnown ? LAST_SEEN_FILTERS : LAST_SEEN_FILTERS.filter((f) => f.key === 'any');

  /* Rows for the tab in view. */
  const visible = useMemo(() => {
    const wanted = tab === 'active' ? 'active' : tab === 'pending' ? 'pending' : null;
    const filtered = rows.filter((row) => {
      if (wanted && personTab(row, invites) !== wanted) return false;
      if (location !== 'All' && row.locationUuid !== location) return false;
      if (group !== 'All' && !row.groupUuids.includes(group)) return false;
      if (roleFilter !== 'All' && row.roleLabel !== roleFilter) return false;
      if (signInKnown && !matchesLastSeen(lastSeenOf(row), lastSeen)) return false;
      return true;
    });
    return sortPeople(filtered, sort, lastSeenOf);
  }, [rows, tab, invites, location, group, roleFilter, lastSeen, sort, signInKnown, lastSeenOf]);

  const counts = useMemo(() => {
    let active = 0; let pending = 0; let never = 0; let suspended = 0; let expired = 0;
    rows.forEach((row) => {
      const t = personTab(row, invites);
      if (t === 'pending') {
        pending += 1;
        if (invites.get(row.uuid)?.expired) expired += 1;
      } else active += 1;
      if (row.state === 'SUSPENDED') suspended += 1;
      if (t !== 'pending' && !lastSeenOf(row)) never += 1;
    });
    return { active, pending, never, suspended, expired };
  }, [rows, invites, lastSeenOf]);

  const roleLabels = useMemo(() => Array.from(new Set(rows.map((r) => r.roleLabel).filter(Boolean))).sort(), [rows]);

  /* Grouping by manager is the server's answer, not this screen's: only the
     server can see everybody, including the people no page of the list holds.
     Asked once whether that route is here at all - where it is not, the
     control is not offered rather than offered and dead. */
  const c12 = useQuery({
    queryKey: C12_AVAILABILITY_QUERY_KEY,
    queryFn: probeC12,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const hasManagerApi = c12.data?.present === true;
  const [grouped, setGrouped] = useState(false);
  const flatTab = tab !== 'removed' && tab !== 'reserved';
  const showGrouped = grouped && hasManagerApi && flatTab;

  const byManager = useQuery({
    queryKey: ['c12PeopleByManager'],
    queryFn: readPeopleByManager,
    enabled: showGrouped,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const managerView = useMemo(() => {
    const groupsByManager = byManager.data?.groups || [];
    const named = groupsByManager.filter((entry) => entry.manager_uuid);
    const unassigned = groupsByManager.find((entry) => !entry.manager_uuid) || null;
    const listed = groupsByManager.reduce((sum, entry) => sum + (entry.people?.length || 0), 0);
    return {
      named,
      unassigned,
      label: byManager.data?.unassigned_label || 'Unassigned',
      /* A grouping that quietly drops people is the failure this exists to
         prevent, so the shortfall is shown rather than swallowed. */
      missing: Math.max(0, Number(byManager.data?.total || 0) - listed),
      total: Number(byManager.data?.total || 0),
    };
  }, [byManager.data]);

  const rowByUuid = useMemo(() => new Map(rows.map((row) => [row.uuid, row])), [rows]);

  const toggleRow = (uuid: string) =>
    setSelected((prev) => { const next = new Set(prev); if (next.has(uuid)) next.delete(uuid); else next.add(uuid); return next; });
  const selectedRows = useMemo(() => visible.filter((r) => selected.has(r.uuid) && canActOn(r)), [visible, selected, myScope, myUuid, isAdministrator, isOwner]);

  const runBulk = async () => {
    if (!bulkAction || !selectedRows.length) return;
    if (bulkAction === 'role' && !bulkRole) return;
    setBulkBusy(true);
    let done = 0; const failed: string[] = [];
    const named = (row: PersonRow, error?: any) => {
      const reason = error ? errorText(error, '') : '';
      return reason ? `${row.name} (${reason})` : row.name;
    };
    if (bulkAction === 'role') {
      /* The same rule as the row menu, applied before the request rather than
         after it: a bulk call carrying one invited person used to take the
         whole batch down with it, and the toast named everybody. */
      const allowed = selectedRows.filter((r) => canChangeIdentity(r));
      let remaining = allowed.filter((r) => canChangeRole(r, invites).allowed);
      failed.push(...allowed.filter((r) => !canChangeRole(r, invites).allowed).map((r) => `${r.name} (still invited)`));
      /* The server stops at the first person it refuses and names them; the
         rest are sent again without that one. */
      for (let attempt = 0; remaining.length && attempt <= allowed.length; attempt += 1) {
        try {
          await assignRoleBulkUsers({ role_uuid: bulkRole, users: remaining.map((r) => r.uuid) }, QUIET);
          done += remaining.length;
          remaining = [];
        } catch (error: any) {
          const refused = String(error?.response?.data?.data?.user_uuid || '');
          const culprit = remaining.find((r) => r.uuid === refused);
          if (!culprit) { failed.push(...remaining.map((r) => named(r, error))); remaining = []; break; }
          failed.push(named(culprit, error));
          remaining = remaining.filter((r) => r.uuid !== refused);
        }
      }
    } else {
      const targets = bulkAction === 'signout' ? selectedRows : selectedRows.filter((r) => canChangeIdentity(r));
      for (const row of targets) {
        try {
          if (bulkAction === 'remove') await deleteMember(row.uuid, QUIET);
          else if (bulkAction === 'suspend') await suspendMember(row.uuid, QUIET);
          else await signOutEverywhere(row.uuid, QUIET);
          done += 1;
        } catch (error) { failed.push(named(row, error)); }
      }
    }
    setBulkBusy(false); setBulkAction(null); setBulkRole(''); setSelected(new Set()); invalidateAll();
    if (bulkAction === 'remove' && done) invalidateNumberLists(queryClient);
    handleAlert({ type: failed.length ? 'warning' : 'success', text: failed.length ? `${done} done; not done for ${failed.join(', ')}.` : `${done} done.` });
  };

  const expiredToResend = useMemo(
    () => (tab === 'pending' ? visible.filter((row) => invites.get(row.uuid)?.expired && canActOn(row)) : []),
    [tab, visible, invites, myScope, myUuid, isAdministrator, isOwner],
  );
  const reinviteAllExpired = async () => {
    if (!expiredToResend.length) return;
    setReinviting(true);
    let sent = 0; const noMail: string[] = []; const failed: string[] = [];
    for (const row of expiredToResend) {
      try {
        const outcome = resendOutcome(await resendInvite({ user_uuid: row.uuid }, QUIET));
        if (outcome.sent) sent += 1; else noMail.push(row.name);
      } catch (error) { failed.push(`${row.name} (${errorText(error, 'not sent')})`); }
    }
    setReinviting(false); invalidateAll();
    const notes = [
      `${sent} new link${sent === 1 ? '' : 's'} sent.`,
      noMail.length ? `Link made but the e-mail did not go for ${noMail.join(', ')}.` : '',
      failed.length ? `Not sent for ${failed.join(', ')}.` : '',
    ].filter(Boolean);
    handleAlert({ type: noMail.length || failed.length ? 'warning' : 'success', text: notes.join(' ') });
  };

  const exportRoster = () => {
    const csv = buildRosterCsv(visible.map((row) => ({
      name: row.name,
      email: row.email,
      role: row.roleLabel,
      jobTitle: row.jobTitle,
      location: row.location,
      extension: row.extension,
      numbers: Array.from(new Set([
        row.callerId,
        ...(Array.isArray(row.raw?.assigned_did) ? row.raw.assigned_did : row.raw?.assigned_did ? [row.raw.assigned_did] : [])
          .map((did: any) => String(did?.did_number || did?.number || '')),
      ].filter(Boolean))),
      groups: row.department && row.department !== '—' ? row.department.split(', ') : [],
      addedOn: String(row.raw?.created_at || '').slice(0, 10),
    })));
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `people-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openFor = (row: PersonRow, key: string) => { setSelectedUser(row.raw); setDrawerState((prev: any) => ({ ...prev, [key]: true })); };

  /* A person has an address: ?person=<uuid> opens their drawer, so the link
     can be shared, bookmarked or reloaded. */
  const personParam = searchParams.get('person') || '';
  /* The person whose drawer was just closed, so the address catching up a
     moment later does not open it again. */
  const [dismissedPerson, setDismissedPerson] = useState('');
  const openPerson = (row: PersonRow) => {
    if (!canEdit(row)) return;
    setDismissedPerson('');
    openFor(row, 'updateForwarding');
    if (personParam !== row.uuid) {
      const next = new URLSearchParams(searchParams);
      next.set('person', row.uuid);
      setSearchParams(next, { replace: false });
    }
  };
  const closePerson = () => {
    setDismissedPerson(personParam);
    setDrawerState({ updateForwarding: false });
    invalidateAll();
    if (personParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('person');
      setSearchParams(next, { replace: true });
    }
  };
  useEffect(() => {
    if (!personParam || personParam === dismissedPerson || drawerState.updateForwarding) return;
    const row = rowByUuid.get(personParam);
    if (row && canEdit(row)) openFor(row, 'updateForwarding');
  }, [personParam, dismissedPerson, rowByUuid, drawerState.updateForwarding]);

  const changeTab = (key: PersonTab) => { setTab(key); setSelected(new Set()); };
  const onSort = (key: PeopleSortKey) => setSort((current) => nextSort(current, key));
  const isDefaultFilters = location === 'All' && group === 'All' && roleFilter === 'All' && lastSeen === 'any';

  const summary: Array<[string, string]> = [
    ['People', `${counts.active}${counts.suspended ? ` · ${counts.suspended} suspended` : ''}`],
    ['Pending invites', `${counts.pending}${counts.expired ? ` · ${counts.expired} expired` : ''}`],
    ...(signInKnown ? [['Never signed in', String(counts.never)] as [string, string]] : []),
    ...(flatTab ? [['Showing', `${visible.length} of ${rows.length}`] as [string, string]] : []),
  ];

  return (
    <>
      <section className="flex w-full min-w-0 flex-col sm:h-full sm:min-h-0">
        <div className="flex flex-none items-start justify-between gap-4 px-3 pt-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
              <h2 className="text-xl font-semibold">People</h2>
              <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-xs text-muted-foreground" aria-label="Summary">
                {summary.map(([label, value]) => (
                  <div key={label} className="flex items-baseline gap-1.5">
                    <dt>{label}</dt>
                    <dd className="font-semibold tabular-nums text-foreground">{value}</dd>
                  </div>
                ))}
                {!signInKnown && !isLoading && !lastSignIn.isPending && (
                  <div>Last sign-in is not available yet.</div>
                )}
              </dl>
            </div>
            <p className="hidden text-sm text-muted-foreground sm:block">Everyone in the company. Add, invite, edit, suspend, remove and restore people here; the Directory only looks them up.</p>
          </div>
          {isAdministrator && (
            <Button variant="primary" className="gap-2" onClick={() => setDrawerState({ addUser: true })}><Plus className="w-4 h-4" /> Add people</Button>
          )}
        </div>

        <div className="mt-2 flex flex-none flex-wrap items-end justify-between gap-x-2 border-b px-3">
          <div className="-mb-px flex min-w-0 max-w-full gap-1 overflow-x-auto" role="tablist">
            {TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => changeTab(t.key)}
                className={`shrink-0 whitespace-nowrap px-3 py-2 text-sm border-b-2 ${tab === t.key ? 'border-primary text-primary font-semibold' : 'border-transparent text-muted-foreground'}`}>
                {t.label}
                {t.key === 'active' && <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums">{counts.active}</span>}
                {t.key === 'pending' && <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums">{counts.pending}</span>}
                {t.key === 'removed' && <span className="ml-1.5 rounded-full bg-muted px-1.5 text-xs tabular-nums">{removedCount}</span>}
              </button>
            ))}
          </div>
          {flatTab && (
            <div className="flex flex-wrap items-center gap-2 pb-1.5">
              {hasManagerApi && (
                <div className="inline-flex rounded-md border" role="group" aria-label="How the list is arranged">
                  <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}
                    className={`min-h-8 rounded-l-md px-3 text-sm ${grouped ? 'text-muted-foreground' : 'bg-primary/10 font-semibold text-primary'}`}>
                    Flat list
                  </button>
                  <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}
                    className={`min-h-8 rounded-r-md border-l px-3 text-sm ${grouped ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground'}`}>
                    By manager
                  </button>
                </div>
              )}
              {tab === 'pending' && isAdministrator && expiredToResend.length > 0 && (
                <Button variant="outline" size="sm" onClick={reinviteAllExpired} disabled={reinviting}>
                  {reinviting ? 'Sending…' : `Re-invite all expired (${expiredToResend.length})`}
                </Button>
              )}
              {isAdministrator && (
                <Button variant="outline" size="sm" onClick={exportRoster} disabled={!visible.length}>Export CSV</Button>
              )}
            </div>
          )}
        </div>

        {flatTab && (
          <div className="flex flex-none flex-wrap items-center gap-2 px-3 py-2">
            <div className="w-full sm:w-64">
              <Input
                className="pl-9"
                IconPosition="left-0 pl-2.5 inset-y-0 pointer-events-none"
                Icon={<SearchLine className="w-4 h-4 text-muted-foreground" />}
                placeholder="Search name, e-mail, extension"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button variant="outline" size="sm" className="sm:hidden" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
              Filters{isDefaultFilters ? '' : ' (on)'}
            </Button>
            <div className={`${filtersOpen ? 'flex' : 'hidden'} w-full flex-col gap-2 sm:flex sm:w-auto sm:flex-row sm:items-center`}>
              <select className={FILTER_SELECT} value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Location">
                <option value="All">Location: All</option>
                {locations.map((site) => <option key={site.uuid} value={site.uuid}>{site.name}</option>)}
              </select>
              {groups.length > 0 && (
                <select className={FILTER_SELECT} value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group">
                  <option value="All">Group: All</option>
                  {groups.map((entry) => <option key={entry.uuid} value={entry.uuid}>{entry.name}</option>)}
                </select>
              )}
              <select className={FILTER_SELECT} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Role">
                <option value="All">Role: All</option>
                {roleLabels.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              {signInKnown && (
                <select className={FILTER_SELECT} value={lastSeen} onChange={(e) => setLastSeen(e.target.value as LastSeenFilter)} aria-label="Last signed in">
                  {lastSeenFilters.map((f) => <option key={f.key} value={f.key}>Last signed in: {f.label}</option>)}
                </select>
              )}
            </div>
          </div>
        )}

        {flatTab && selectedRows.length > 0 && (
          <div className="mx-3 mb-2 flex flex-none flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-sm">
            <b className="tabular-nums">{selectedRows.length} selected</b>
            {bulkAction === 'role' ? (
              <>
                <select className="h-8 rounded-md border bg-background px-2 text-sm" value={bulkRole} onChange={(e) => setBulkRole(e.target.value)} aria-label="New role">
                  <option value="">Choose a role</option>
                  {roleOptions.map((r: any) => <option key={r.value} value={r.value}>{r.name}</option>)}
                </select>
                <Button size="sm" onClick={runBulk} disabled={!bulkRole || bulkBusy}>Apply</Button>
                <Button size="sm" variant="ghost" onClick={() => setBulkAction(null)}>Cancel</Button>
              </>
            ) : bulkAction ? (
              <>
                <span>{bulkAction === 'remove' ? 'Remove these people (restorable for 72 hours)?' : bulkAction === 'suspend' ? 'Suspend these people and end their sessions?' : 'Sign these people out on every device?'}</span>
                <Button size="sm" variant={bulkAction === 'remove' ? 'destructive' : 'default'} onClick={runBulk} disabled={bulkBusy}>Yes, {bulkAction === 'remove' ? 'remove' : bulkAction === 'suspend' ? 'suspend' : 'sign out'}</Button>
                <Button size="sm" variant="ghost" onClick={() => setBulkAction(null)}>Cancel</Button>
              </>
            ) : (
              <>
                {!identityLockedForMe && <Button size="sm" variant="outline" onClick={() => setBulkAction('role')}>Change role</Button>}
                {!identityLockedForMe && <Button size="sm" variant="outline" onClick={() => setBulkAction('suspend')}>Suspend</Button>}
                <Button size="sm" variant="outline" onClick={() => setBulkAction('signout')}>Sign out everywhere</Button>
                {!identityLockedForMe && <Button size="sm" variant="outline" className="text-destructive" onClick={() => setBulkAction('remove')}>Remove</Button>}
              </>
            )}
          </div>
        )}

        {/* On screen, not only in the Revoke button's tooltip. A tooltip is not
            a label: it needs a pointer, it is gone on a phone, and somebody
            reading down the page never meets it. */}
        {tab === 'pending' && !INVITE_REVOKE_LIVE && isAdministrator && (
          <p
            id="revoke-not-live"
            className="mx-3 mb-2 flex-none rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900"
          >
            {REVOKE_NOT_LIVE_NOTE}
          </p>
        )}

        {/* The list scrolls inside its own box, so the header row, the filters
            and the Admin hub menu stay put; sideways too, for narrow screens. */}
        <div className="overflow-x-auto px-3 pb-6 sm:min-h-0 sm:flex-1 sm:overflow-y-auto" data-people-scroll>
          {tab === 'removed' ? (
            <RemovedPeople canRestore={isAdministrator && !identityLockedForMe} />
          ) : tab === 'reserved' ? (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-muted-foreground"><th className="py-2">Number</th><th>Why it is free</th><th>Since</th><th>Note</th></tr></thead>
              <tbody>
                {isReservedLoading ? <tr><td className="py-6 text-muted-foreground" colSpan={4}>Loading…</td></tr>
                  : reserved.length === 0 ? <tr><td className="py-6 text-muted-foreground" colSpan={4}>No unassigned or released numbers. A number freed by removing a person appears here.</td></tr>
                  : reserved.map((n: any) => (
                    <tr key={`${n.kind}-${n.number}`} className="border-t">
                      <td className="py-2 font-mono">{n.number}</td>
                      <td>{n.kind === 'released' ? 'Released: in ageing, not for sale yet' : 'Unassigned: free to give to someone'}</td>
                      <td className="tabular-nums">{n.since ? String(n.since).slice(0, 10) : <span className="text-muted-foreground">Not reported</span>}</td>
                      <td className="text-muted-foreground">{n.note || ''}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : showGrouped ? (
            <div className="flex flex-col gap-3">
              <p className="text-xs text-muted-foreground">
                Grouped by who each person reports to. Everybody with no manager is listed under &ldquo;{managerView.label}&rdquo;.
              </p>
              {byManager.isLoading ? (
                <p className="py-6 text-muted-foreground">Loading the reporting lines…</p>
              ) : byManager.isError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
                  {describeC12Error(byManager.error, 'The reporting lines could not be loaded.')}{' '}
                  <button type="button" className="underline" onClick={() => byManager.refetch()}>Try again</button>
                </div>
              ) : (
                <>
                  {managerView.missing > 0 && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5">
                      <p className="text-xs text-amber-900">
                        {managerView.missing} of {managerView.total} people are not in any group below, so this view is not showing everybody. Use the flat list until that is put right.
                      </p>
                    </div>
                  )}
                  {[...managerView.named, ...(managerView.unassigned?.people?.length ? [managerView.unassigned] : [])].map((entry) => (
                    <section key={entry.manager_uuid || 'unassigned'} className="rounded-lg border">
                      <h3 className="flex items-center gap-2 border-b px-3 py-2 text-sm font-semibold">
                        {entry.manager_uuid ? entry.label : managerView.label}
                        <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{entry.people?.length || 0}</span>
                      </h3>
                      <ul className="divide-y">
                        {(entry.people || []).map((member) => {
                          const row = rowByUuid.get(member.uuid);
                          return (
                            <li key={member.uuid} className="flex items-center justify-between gap-2 px-3 py-2">
                              <div className="min-w-0">
                                <div className="truncate font-medium">{member.name}</div>
                                <div className="truncate text-xs text-muted-foreground">
                                  {row?.email || ''}{row?.extension ? ` · ext ${row.extension}` : ''}
                                </div>
                              </div>
                              {row && canEdit(row) && (
                                <CustomTooltip text="Edit"><button aria-label={`Edit ${member.name}`} className="p-1 rounded hover:bg-muted" onClick={() => openPerson(row)}><Pencil className="w-4 h-4" /></button></CustomTooltip>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  ))}
                  {!managerView.named.length && !managerView.unassigned?.people?.length && (
                    <p className="py-6 text-muted-foreground">Nobody to group yet.</p>
                  )}
                </>
              )}
            </div>
          ) : (
            <table className="w-full text-sm [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:px-2! [&_td]:px-2! [&_td]:py-1.5!">
              <thead>
                <tr className="text-left text-xs uppercase text-muted-foreground">
                  {isAdministrator && <th className="py-2 w-8"><input type="checkbox" aria-label="Select everyone shown" checked={visible.length > 0 && visible.every((r) => selected.has(r.uuid))} onChange={(e) => setSelected(e.target.checked ? new Set(visible.filter((r) => canActOn(r)).map((r) => r.uuid)) : new Set())} /></th>}
                  <SortHeader sortKey="name" label="Person" sort={sort} onSort={onSort} className="min-w-[11rem]" />
                  <SortHeader sortKey="role" label="Role" sort={sort} onSort={onSort} className="hidden md:table-cell" />
                  <SortHeader sortKey="location" label="Location" sort={sort} onSort={onSort} className="hidden md:table-cell" />
                  <th className="hidden md:table-cell">Ext</th>
                  {tab === 'pending'
                    ? <th className="hidden sm:table-cell">Invite expires</th>
                    : <SortHeader sortKey="lastSeen" label="Last signed in" sort={sort} onSort={onSort} className="hidden sm:table-cell" />}
                  <th>Status</th><th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? <tr><td className="py-6 text-muted-foreground" colSpan={8}>Loading people…</td></tr>
                  : isRosterError ? (
                    <tr><td className="py-6" colSpan={8}>
                      <div className="flex flex-wrap items-center gap-2 text-sm" role="alert">
                        <span>Couldn&rsquo;t load people.</span>
                        <Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetchRoster()}>Try again</Button>
                      </div>
                    </td></tr>
                  )
                  : visible.length === 0 ? <tr><td className="py-6 text-muted-foreground" colSpan={8}>{tab === 'pending' ? 'Nobody is waiting on an invite.' : 'Nobody matches these filters.'}</td></tr>
                  : visible.map((row) => {
                    const inv = invites.get(row.uuid);
                    const state = row.state ? PERSON_STATE_LABEL[row.state] : null;
                    const planOff = planOffLabel(row.raw?.status);
                    const actionable = canActOn(row);
                    const identity = canChangeIdentity(row);
                    const editable = canEdit(row);
                    const roleChange = canChangeRole(row, invites);
                    const seen = lastSeenOf(row);
                    const department = row.department && row.department !== '—' ? row.department : '';
                    const location = row.location && row.location !== '—' ? row.location : '';
                    return (
                      <tr key={row.uuid} className={`border-t hover:bg-muted/40 ${editable ? 'cursor-pointer' : ''}`}
                        onClick={(e) => {
                          if (!editable) return;
                          if ((e.target as HTMLElement).closest('button, a, input, select, label, [role="menu"], [role="menuitem"], [data-no-open]')) return;
                          openPerson(row);
                        }}>
                        {isAdministrator && <td data-no-open><input type="checkbox" aria-label={`Select ${row.name}`} disabled={!actionable} checked={selected.has(row.uuid)} onChange={() => toggleRow(row.uuid)} /></td>}
                        <td className="max-w-[16rem]">
                          <div className="flex items-center gap-2 min-w-0">
                            <CustomAvatar name={row.name} image={row.image} size="32" />
                            <div className="min-w-0">
                              {editable
                                ? <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" title={row.name} onClick={() => openPerson(row)}>{row.name}</button>
                                : <div className="truncate font-medium" title={row.name}>{row.name}</div>}
                              <div className="truncate text-xs text-muted-foreground" title={row.email}>{row.email}</div>
                              <div className="truncate text-xs text-muted-foreground md:hidden">{[row.roleLabel, location, row.extension ? `ext ${row.extension}` : ''].filter(Boolean).join(' · ')}</div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden md:table-cell">
                          <span className="inline-block max-w-[10rem] truncate align-middle rounded-full bg-muted px-2 py-0.5 text-xs" title={row.roleLabel}>{row.roleLabel}</span>
                          {row.scopeSuffix ? <div className="max-w-[10rem] truncate text-xs text-muted-foreground" title={row.scopeSuffix}>{row.scopeSuffix}</div> : null}
                        </td>
                        <td className="hidden md:table-cell max-w-[10rem]">
                          <div className="truncate" title={location || undefined}>{location || <span className="text-muted-foreground">No location</span>}</div>
                          {department ? <div className="truncate text-xs text-muted-foreground" title={department}>{department}</div> : null}
                        </td>
                        <td className="hidden md:table-cell font-mono">{row.extension || <span className="text-muted-foreground">None</span>}</td>
                        {tab === 'pending'
                          ? <td className="hidden sm:table-cell tabular-nums">{inv?.expired ? <span className="rounded-full bg-destructive/10 text-destructive px-2 py-0.5 text-xs">Expired {inv.expiresText}</span> : <span>{inv?.expiresText || ''}</span>}</td>
                          : <td className="hidden sm:table-cell tabular-nums whitespace-nowrap">
                            {seen ? lastSeenText(seen)
                              : !signInKnown ? <span className="text-xs text-muted-foreground">{lastSignIn.isPending ? '…' : 'Not available yet'}</span>
                              : <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-xs">Never</span>}
                          </td>}
                        <td>{tab === 'pending'
                          /* PE-4. This said "Pending", which describes our
                             database rather than what happened to the person.
                             "Invited 3 Sep" says what was done and when, so an
                             administrator can see at a glance who needs
                             chasing. Wraps rather than truncates at 375px. */
                          ? <span className={`inline-block rounded-full px-2 py-0.5 text-xs ${inv?.expired ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>{inviteBadgeText(inv)}</span>
                          : planOff ? <span className="whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs" title="The company's plan turned this person off. They come back when the plan is active again.">{planOff}</span>
                          : state ? <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${row.state === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : row.state === 'SUSPENDED' ? 'bg-red-100 text-red-800' : 'bg-muted'}`}>{state.label}</span>
                          : <button type="button" className="whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground hover:underline"
                              title={isStatesError ? "This person's status could not be loaded. Click to try again." : "This person's status is not known yet. Click to ask again."}
                              onClick={() => refetchStates()}>Status unknown</button>}</td>
                        <td className="text-right" data-no-open>
                          <div className="inline-flex flex-nowrap items-center justify-end gap-1 whitespace-nowrap">
                            {tab === 'pending' && actionable && (
                              <>
                                <Button size="sm" variant="outline" disabled={isResending} onClick={() => doResend({ user_uuid: row.uuid })}>{inv?.expired ? 'Re-invite' : 'Resend'}</Button>
                                {/* Drawn and disabled, with the reason on it.
                                    The endpoint is built and not installed;
                                    hiding the button would leave an
                                    administrator who invited the wrong person
                                    hunting for something that is not there,
                                    and a live-looking button that does nothing
                                    is worse than either. */}
                                <CustomTooltip text={INVITE_REVOKE_LIVE ? 'Cancel this invite' : REVOKE_NOT_LIVE_NOTE}>
                                  <span>
                                    {/* `disabled` takes a button out of the tab
                                        order, so a keyboard user never reached
                                        this one and never heard the note saying
                                        why it cannot act. aria-disabled keeps
                                        it focusable and announced; the handler
                                        below is what actually refuses, so it
                                        still cannot revoke anything. */}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="text-destructive aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                                      aria-disabled={!INVITE_REVOKE_LIVE || isRevoking || undefined}
                                      aria-describedby={INVITE_REVOKE_LIVE ? undefined : 'revoke-not-live'}
                                      onClick={() => {
                                        if (!INVITE_REVOKE_LIVE || isRevoking) return;
                                        setConfirm({ kind: 'revoke', row });
                                      }}
                                    >
                                      Revoke
                                    </Button>
                                  </span>
                                </CustomTooltip>
                              </>
                            )}
                            {editable && (
                              <CustomTooltip text="Edit"><button aria-label={`Edit ${row.name}`} className="p-1 rounded hover:bg-muted" onClick={() => openPerson(row)}><Pencil className="w-4 h-4" /></button></CustomTooltip>
                            )}
                            {actionable && (
                              /* This was a <details> holding an absolutely
                                 positioned box. The table sits inside
                                 `overflow-x-auto`, which clips its
                                 other axis too, so the box was cut off at the
                                 container edge and the toolbar above took the
                                 clicks meant for its top items — Change role
                                 among them. The menu now portals out of the
                                 scroll box and picks its own side. */
                              <DropdownMenu>
                                {/* "More" on its own is the same name on every
                                    row. The menu takes its name from here too. */}
                                <DropdownMenuTrigger
                                  aria-label={`Actions for ${row.name}`}
                                  className="list-none cursor-pointer whitespace-nowrap rounded border px-2 py-0.5 text-xs"
                                >
                                  More ▾
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-56 text-left">
                                  {/* PE-4. A role is written into the account
                                      the invited person is about to create, so
                                      changing it now is a change that vanishes
                                      when they accept. Disabled with the reason
                                      under it rather than hidden — an absent
                                      menu item teaches nobody anything. The
                                      server refuses it too from the next
                                      release (backend-patches/account-people-truth/, step `pending`). */}
                                  {identity && (roleChange.allowed ? (
                                    <DropdownMenuItem onSelect={() => openFor(row, 'changeRole')}>Change role</DropdownMenuItem>
                                  ) : (
                                    <div className="rounded px-2 py-1.5">
                                      <span className="block text-muted-foreground">Change role</span>
                                      <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{roleChange.reason}</span>
                                    </div>
                                  ))}
                                  {virtualNumbersAccess?.assign_number && <DropdownMenuItem onSelect={() => openFor(row, 'assignUser')}>Assign a number</DropdownMenuItem>}
                                  {/* Fax attaches to a person, so a line is added from their row.
                                      Both permissions, because `POST /api/fax/assign-line` asks
                                      for both: it orders a number and gives it to this person.
                                      It uses a fax licence; with none spare the dialog sells one
                                      first (docs/FAX-LICENCE-MODEL.md). */}
                                  {virtualNumbersAccess?.assign_number && virtualNumbersAccess?.buy && <DropdownMenuItem onSelect={() => setAddingFaxLine(row)}>Add a fax line</DropdownMenuItem>}
                                  {(identity || virtualNumbersAccess?.assign_number) && <DropdownMenuSeparator />}
                                  <DropdownMenuItem onSelect={() => setConfirm({ kind: 'signout', row })}>Sign out everywhere</DropdownMenuItem>
                                  {identity && !planOff && (row.state === 'SUSPENDED'
                                    ? <DropdownMenuItem onSelect={() => doReactivate(row.uuid)}>Reactivate</DropdownMenuItem>
                                    : <DropdownMenuItem onSelect={() => setConfirm({ kind: 'suspend', row })}>Suspend</DropdownMenuItem>)}
                                  {identity && <DropdownMenuItem className="text-destructive" onSelect={() => setConfirm({ kind: 'remove', row })}>Remove (restorable 72 h)</DropdownMenuItem>}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {drawerState.addUser && (
        <Dialog open={drawerState.addUser} onOpenChange={(val) => !val && attemptCloseAddUserDialog()}>
          <DialogContent className="w-full sm:max-w-[765px] max-h-[calc(100dvh-2rem)] p-0 gap-0 overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b">
              <DialogTitle className="text-base font-semibold">Add people</DialogTitle>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-5 pt-3 pb-5">
              <AddUsers
                setDrawerState={(val) => { setDrawerState((prev: any) => ({ ...prev, addUser: val })); if (!val) invalidateAll(); }}
                onDirtyChange={setIsAddUserFormDirty}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      <AlertConfirm {...addUserDiscardConfirmProps} />
      {drawerState.updateForwarding && (
        /* No drawer title: the person header inside already names them, as typed. */
        <SideDrawer width={window.innerWidth < 1024 ? '92vw' : 'min(1100px, calc(100vw - 280px))'} isOpen={drawerState.updateForwarding} isTab={false} handleClose={closePerson}
          content={<UpdateForwarding drawerState={drawerState.updateForwarding} setDrawerState={(val) => { if (!val) closePerson(); else setDrawerState((prev: any) => ({ ...prev, updateForwarding: val })); }} data={selectedUser} />} />
      )}
      <AssignCallerIdModal open={Boolean(drawerState.assignUser)} userData={selectedUser}
        onOpenMultipleAssignModal={(users) => { setMultipleAssignUsers(users || []); setShowMultipleAssignModal(true); }}
        onClose={() => { setDrawerState((prev: any) => ({ ...prev, assignUser: false })); setSelectedUser(null); invalidateAll(); }} />
      {showMultipleAssignModal && (
        <Dialog open={showMultipleAssignModal} onOpenChange={(val) => { setShowMultipleAssignModal(val); if (!val) setMultipleAssignUsers([]); }}>
          <DialogContent className="md:w-3/6 p-3 max-h-[99%] overflow-y-auto" showCloseButton={false}>
            <MultipleAssignNumber users={multipleAssignUsers} handleClose={() => { setShowMultipleAssignModal(false); setMultipleAssignUsers([]); invalidateAll(); }} />
          </DialogContent>
        </Dialog>
      )}
      <RoleChangeModal open={Boolean(drawerState.changeRole)} userData={selectedUser} setOpen={(val) => { setDrawerState((prev: any) => ({ ...prev, changeRole: val })); if (!val) setSelectedUser(null); }} />

      <AddFaxLineDialog
        open={Boolean(addingFaxLine)}
        person={
          addingFaxLine
            ? {
                uuid: addingFaxLine.raw?.user_uuid || addingFaxLine.raw?.uuid || addingFaxLine.uuid,
                first_name: addingFaxLine.raw?.first_name,
                last_name: addingFaxLine.raw?.last_name,
                name: addingFaxLine.name,
              }
            : null
        }
        onClose={() => { setAddingFaxLine(null); invalidateAll(); }}
      />
      <AlertConfirm
        apiLoading={isRemoving || isSuspending || isSigningOut || isRevoking}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === 'remove') doRemove(confirm.row.uuid);
          else if (confirm.kind === 'suspend') doSuspend(confirm.row.uuid);
          else if (confirm.kind === 'revoke') doRevoke({ user_uuid: confirm.row.uuid });
          else doSignOut(confirm.row.uuid);
        }}
        open={Boolean(confirm)}
        setOpen={(v: boolean) => { if (!v) setConfirm(null); }}
        headerText={confirm?.kind === 'remove' ? 'Remove this person' : confirm?.kind === 'suspend' ? 'Suspend this person' : confirm?.kind === 'revoke' ? 'Take this invite back' : 'Sign out everywhere'}
        descriptionTextComp={confirm?.kind === 'remove'
          ? `${confirm.row.name} will be removed now and can be restored for 72 hours. Their number is freed and their extension leaves every routing rule.`
          : confirm?.kind === 'suspend'
            ? `${confirm.row.name} will be signed out on every device, logged out of every queue, and unable to sign in until reactivated.`
            : confirm?.kind === 'revoke'
              ? `${confirm.row.name}'s invite link will stop working. They stay on this list until you remove them, and you can invite them again at any time.`
              : `${confirm?.row.name} will be signed out on every device and app. They can sign in again straight away.`}
      />
    </>
  );
};

export default PeopleScreen;
