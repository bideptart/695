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
 * everywhere, bulk suspend / remove / sign-out.
 *
 * LOOK (9 Oct 2026): the owner's "Roles & Permissions" prototype — scrPeople
 * and scrPeopleAux — in the People kit: header, four-up stat strip, boxed tabs
 * with counts, the toolbar, and a table with Person / Role / Reach / Groups /
 * Last signed in / Status. The role tag opens the change-role dialog; the eye
 * asks Check access what the person can do. Every request, guard and honest
 * note of the screen before it is unchanged. */
import { FC, type MouseEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Download, Eye, Pencil, Plus, Search, Users } from 'lucide-react';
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
import { PkKpis, PkNote, PkPage, PkTh, type PkKpi } from '@/components/mcm/people-kit';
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
import { isBuiltInRole, isOwnerRole, roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import RemovedPeople from '@/pages/directory/people-removed';
import AddUsers, { type AddPeopleDraft } from './add-users';
import { takeResume } from '@/lib/return-after-payment';
import UpdateForwarding from './update-forwarding';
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
  pendingInviteMap,
  personTab,
  PersonTab,
  planOffLabel,
} from '@/lib/people-screen';
import { INVITE_REVOKE_LIVE, REVOKE_NOT_LIVE_NOTE, revokeInvite } from '@/lib/invite-revoke';
import {
  C12_AVAILABILITY_QUERY_KEY,
  probeC12,
  readPeopleByManager,
} from '@/lib/c12-api';
import ChangeRoleDialog from './list/change-role-dialog';
import SetManagerDialog from './list/set-manager-dialog';
import ManagerView from './list/manager-view';
import ReservedNumbers, { type ReservedNumber } from './list/reserved-numbers';
import {
  groupNames,
  initialsFor,
  nextListSort,
  reachWords,
  sortList,
  type ListSort,
  type ListSortKey,
} from './list/list-helpers';
import './people-list.css';

type BulkAction = 'role' | 'suspend' | 'remove' | 'signout' | 'revoke';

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

/** Where Check access lives (Admin › People › Roles). */
const checkAccessPath = (uuid: string) => `/admin-settings/roles/check?person=${encodeURIComponent(uuid)}`;

const errorText = (error: any, fallback: string) =>
  String(error?.response?.data?.message || error?.message || fallback);

const BULK_QUESTION: Record<Exclude<BulkAction, 'role'>, { ask: string; yes: string }> = {
  remove: { ask: 'Remove these people (restorable for 72 hours)?', yes: 'Yes, remove' },
  suspend: { ask: 'Suspend these people and end their sessions?', yes: 'Yes, suspend' },
  signout: { ask: 'Sign these people out on every device?', yes: 'Yes, sign out' },
  revoke: { ask: 'Take these invites back? Their links stop working.', yes: 'Yes, revoke' },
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
  const [sort, setSort] = useState<ListSort>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);
  const [bulkRole, setBulkRole] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  /* The prototype's change-role dialog (list/change-role-dialog.tsx), and the
     By manager view's Set manager dialog. */
  const [roleFor, setRoleFor] = useState<PersonRow | null>(null);
  const [managerFor, setManagerFor] = useState<{ uuid: string; name: string; current: string } | null>(null);
  const [reinviting, setReinviting] = useState(false);

  /* Drawers and modals, exactly as the old Admin screen wired them. */
  const [drawerState, setDrawerState] = useState<any>({});
  /* Back from adding credits or a card: Add people opens again with what was typed (lib/return-after-payment). */
  const [addDraft, setAddDraft] = useState<AddPeopleDraft | null>(null);
  useEffect(() => {
    const back = takeResume('add-people');
    if (!back) return;
    setAddDraft(back.payload as AddPeopleDraft);
    setDrawerState((prev: any) => ({ ...prev, addUser: true }));
    handleAlert({ text: 'Payment set up. Carry on adding your people.', type: 'success' });
  }, []);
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
    { page: 1, limit: 200, search: debouncedSearch || undefined, loadAll: true, adminView: true },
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
    /* Same key and request as the Removed tab, so the count matches its rows. */
    queryKey: ['directoryRemovedPeople', 'kit'],
    queryFn: () => listDeletedMembers({ admin_view: true }),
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
    return sortList(filtered, sort, {
      lastSeen: lastSeenOf,
      reach: (row) => (row.scopeKnown ? reachWords(row, locations, groups).text : ''),
      groups: groupNames,
      expires: (row) => invites.get(row.uuid)?.expiresAt?.getTime() ?? null,
    });
  }, [rows, tab, invites, location, group, roleFilter, lastSeen, sort, signInKnown, lastSeenOf, locations, groups]);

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
    } else if (bulkAction === 'revoke') {
      /* Never reached while INVITE_REVOKE_LIVE is false: the button refuses
         first. Written so that turning revoke on is one constant. */
      for (const row of selectedRows) {
        try {
          await revokeInvite({ user_uuid: row.uuid });
          done += 1;
        } catch (error) { failed.push(named(row, error)); }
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

  /* A sort carries over to the other tab only when that tab has the column. */
  const SORTABLE: Partial<Record<PersonTab, ListSortKey[]>> = {
    active: ['name', 'role', 'reach', 'groups', 'lastSeen'],
    pending: ['name', 'role', 'location', 'ext', 'expires'],
  };
  const changeTab = (key: PersonTab) => {
    setTab(key);
    setSelected(new Set());
    setBulkAction(null);
    setSort((current) => (current && SORTABLE[key]?.includes(current.key) ? current : null));
  };
  const onSort = (key: ListSortKey) => setSort((current) => nextListSort(current, key));
  const isDefaultFilters = location === 'All' && group === 'All' && roleFilter === 'All' && lastSeen === 'any';

  /* The four-up strip. The numbers are the ones the header always showed;
     "Showing" means the table in view, so on Removed and Reserved numbers the
     last box counts what those tabs list instead. */
  const kpis: PkKpi[] = [
    { label: 'People', value: counts.active, note: `${counts.suspended} suspended`, testId: 'kpi-people' },
    {
      label: 'Pending invites',
      value: counts.pending,
      note: counts.expired ? `${counts.expired} expired` : 'none expired',
      testId: 'kpi-pending',
    },
    signInKnown
      ? { label: 'Never signed in', value: counts.never, note: 'active people with no sign-in yet', testId: 'kpi-never' }
      : {
          label: 'Never signed in',
          value: <small>{isLoading || lastSignIn.isPending ? '…' : 'Not known'}</small>,
          note: isLoading || lastSignIn.isPending ? '' : 'Last sign-in is not available yet.',
          testId: 'kpi-never',
        },
    flatTab
      ? { label: 'Showing', value: visible.length, note: `of ${rows.length} loaded`, testId: 'kpi-showing' }
      : tab === 'removed'
        ? { label: 'Removed', value: removedCount, note: 'restorable for 72 hours', testId: 'kpi-removed' }
        : {
            label: 'Free numbers',
            value: isReservedLoading ? <small>…</small> : reserved.length,
            note: 'unassigned or released',
            testId: 'kpi-reserved',
          },
  ];


  const active = tab === 'active';
  const pending = tab === 'pending';
  const sortOf = (key: ListSortKey) => ({
    active: sort?.key === key,
    desc: Boolean(sort?.desc),
    onSort: () => onSort(key),
  });
  const allTicked = visible.length > 0 && visible.filter((r) => canActOn(r)).every((r) => selected.has(r.uuid));
  const tickAll = (on: boolean) => setSelected(on ? new Set(visible.filter((r) => canActOn(r)).map((r) => r.uuid)) : new Set());
  /* Active has one column more than Pending: Location (owner, 10 Oct 2026). */
  const colCount = (isAdministrator ? 1 : 0) + (pending ? 7 : 8);
  const firstName = (row: PersonRow) => row.name.split(/\s+/)[0] || row.name;

  /* The avatar square: their photo where they have one, else their initials. */
  const avatarOf = (row: PersonRow) =>
    row.image ? (
      <span className="pk-av" aria-hidden="true"><CustomAvatar name={row.name} image={row.image} size="32" /></span>
    ) : (
      <span className="pk-av" aria-hidden="true">{initialsFor(row.name)}</span>
    );

  /* Name, then the "You" tag beside it - outside the name, so the name reads alone. */
  const nameLine = (row: PersonRow, editable: boolean) => (
    <span className="ppl-nameline">
      {editable ? (
        <button type="button" className="font-medium ppl-name" title={row.name} onClick={() => openPerson(row)}>{row.name}</button>
      ) : (
        <span className="font-medium ppl-name" title={row.name}>{row.name}</span>
      )}
      {row.uuid === myUuid ? <span className="pk-tag acc">You</span> : null}
    </span>
  );

  const openRow = (row: PersonRow, editable: boolean) => (e: MouseEvent) => {
    if (!editable) return;
    if ((e.target as HTMLElement).closest('button, a, input, select, label, [role="menu"], [role="menuitem"], [data-no-open]')) return;
    openPerson(row);
  };

  /* Today's row menu, unchanged: every verb that was here still is. */
  const moreMenu = (row: PersonRow, identity: boolean, roleChange: { allowed: boolean; reason: string }, planOff: string | null) => (
    /* This was a <details> holding an absolutely positioned box. The table
       sits inside a scroll box, which clips its other axis too, so the box
       was cut off at the container edge. The menu portals out and picks its
       own side. "More" on its own is the same name on every row, so the
       trigger and the menu are named after the person. */
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Actions for ${row.name}`} className="pk-btn sm ppl-more">
        More <ChevronDown aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 text-left">
        {/* PE-4. A role is written into the account the invited person is
            about to create, so changing it now is a change that vanishes when
            they accept. Disabled with the reason under it rather than hidden.
            The server refuses it too from the next release
            (backend-patches/account-people-truth/, step `pending`). */}
        {identity && (roleChange.allowed ? (
          <DropdownMenuItem onSelect={() => setRoleFor(row)}>Change role</DropdownMenuItem>
        ) : (
          <div className="rounded px-2 py-1.5">
            <span className="block text-muted-foreground">Change role</span>
            <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">{roleChange.reason}</span>
          </div>
        ))}
        {virtualNumbersAccess?.assign_number && <DropdownMenuItem onSelect={() => openFor(row, 'assignUser')}>Assign a number</DropdownMenuItem>}
        {/* Fax attaches to a person, so a line is added from their row. Both
            permissions, because `POST /api/fax/assign-line` asks for both: it
            orders a number and gives it to this person. It uses a fax licence;
            with none spare the dialog sells one first (docs/FAX-LICENCE-MODEL.md). */}
        {virtualNumbersAccess?.assign_number && virtualNumbersAccess?.buy && <DropdownMenuItem onSelect={() => setAddingFaxLine(row)}>Add a fax line</DropdownMenuItem>}
        {(identity || virtualNumbersAccess?.assign_number) && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => setConfirm({ kind: 'signout', row })}>Sign out everywhere</DropdownMenuItem>
        {identity && !planOff && (row.state === 'SUSPENDED'
          ? <DropdownMenuItem onSelect={() => doReactivate(row.uuid)}>Reactivate</DropdownMenuItem>
          : <DropdownMenuItem onSelect={() => setConfirm({ kind: 'suspend', row })}>Suspend</DropdownMenuItem>)}
        {identity && <DropdownMenuItem className="text-destructive" onSelect={() => setConfirm({ kind: 'remove', row })}>Remove (restorable 72 h)</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const editButton = (row: PersonRow, title = 'Edit') => (
    <button type="button" className="pk-ib" title={title} aria-label={`Edit ${row.name}`} onClick={() => openPerson(row)}>
      <Pencil aria-hidden="true" />
    </button>
  );

  const statusChip = (row: PersonRow) => {
    const state = row.state ? PERSON_STATE_LABEL[row.state] : null;
    const planOff = planOffLabel(row.raw?.status);
    if (planOff) {
      return <span className="pk-tag" title="The company's plan turned this person off. They come back when the plan is active again.">{planOff}</span>;
    }
    if (state) {
      return <span className={`pk-tag${row.state === 'ACTIVE' ? ' ok' : row.state === 'SUSPENDED' ? ' bad' : row.state === 'PENDING' ? ' warn' : ''}`} title={state.note}>{state.label}</span>;
    }
    return (
      <button type="button" className="pk-tag"
        title={isStatesError ? "This person's status could not be loaded. Click to try again." : "This person's status is not known yet. Click to ask again."}
        onClick={() => refetchStates()}>Status unknown</button>
    );
  };

  /* The role tag. A button that opens the change-role dialog when the viewer
     may change this person's role; a plain tag when they may not. The owner
     reads dark, a built-in role plain, a custom role in the accent, as in
     the prototype. */
  const roleTag = (row: PersonRow, clickable: boolean) => {
    const tone = isOwnerRole(row.role) ? ' sys' : isBuiltInRole(row.role) ? '' : ' acc';
    return clickable ? (
      <button type="button" className={`pk-tag${tone}`} aria-haspopup="dialog" title={`Change role for ${row.name}`} onClick={() => setRoleFor(row)}>
        <span className="ppl-tagtxt" title={row.roleLabel}>{row.roleLabel}</span>
      </button>
    ) : (
      <span className={`pk-tag${tone}`} title={row.roleLabel}><span className="ppl-tagtxt">{row.roleLabel}</span></span>
    );
  };

  const loadingRows = isLoading ? (
    <tr><td className="ppl-msg" colSpan={colCount}>Loading people…</td></tr>
  ) : isRosterError ? (
    <tr><td className="ppl-msg" colSpan={colCount}>
      <div className="flex flex-wrap items-center gap-2" role="alert">
        <span>Couldn&rsquo;t load people.</span>
        <button type="button" className="pk-btn sm" disabled={isFetching} onClick={() => refetchRoster()}>Try again</button>
      </div>
    </td></tr>
  ) : visible.length === 0 ? (
    <tr><td colSpan={colCount}>
      <div className="pk-empty">
        <Users aria-hidden="true" />
        <b>{pending ? 'No pending invites' : 'Nobody matches'}</b>
        <span>{pending ? 'Nobody is waiting on an invite.' : 'Nobody matches these filters.'}</span>
      </div>
    </td></tr>
  ) : null;

  const tickHeader = isAdministrator ? (
    <th className="ppl-cb">
      <input type="checkbox" aria-label={pending ? 'Select everyone pending' : 'Select everyone shown'} checked={allTicked} disabled={!visible.some((r) => canActOn(r))} onChange={(e) => tickAll(e.target.checked)} />
    </th>
  ) : null;
  const tickCell = (row: PersonRow, actionable: boolean) => isAdministrator ? (
    <td className="ppl-cb" data-no-open>
      <input type="checkbox" aria-label={`Select ${row.name}`} disabled={!actionable} checked={selected.has(row.uuid)} onChange={() => toggleRow(row.uuid)} />
    </td>
  ) : null;

  const activeTable = (
    <table className="pk-tbl ppl-tbl">
      <thead>
        <tr>
          {tickHeader}
          <PkTh label="Person" {...sortOf('name')} />
          <PkTh label="Role" className="ppl-col-role" {...sortOf('role')} />
          <PkTh label="Location" className="ppl-col-place" {...sortOf('location')} />
          <PkTh label="Reach" className="ppl-col-reach" {...sortOf('reach')} />
          <PkTh label="Groups" className="ppl-col-groups" {...sortOf('groups')} />
          <PkTh label="Last signed in" className="ppl-col-seen" {...sortOf('lastSeen')} />
          <th className="ppl-col-status">Status</th>
          <th className="ppl-right">Actions</th>
        </tr>
      </thead>
      <tbody>
        {loadingRows ?? visible.map((row) => {
          const planOff = planOffLabel(row.raw?.status);
          const actionable = canActOn(row);
          const identity = canChangeIdentity(row);
          const editable = canEdit(row);
          const roleChange = canChangeRole(row, invites);
          const seen = lastSeenOf(row);
          const groupText = groupNames(row);
          const place = row.location && row.location !== '—' ? row.location : '';
          const sub = row.extension ? `Ext ${row.extension}` : '';
          const groupList = row.departmentNames?.length ? row.departmentNames : groupText ? [groupText] : [];
          const reach = reachWords(row, locations, groups);
          return (
            <tr key={row.uuid} className={editable ? 'click' : ''} onClick={openRow(row, editable)}>
              {tickCell(row, actionable)}
              <td className="ppl-person">
                <div className="pk-who">
                  {avatarOf(row)}
                  <div className="ppl-whotext">
                    {nameLine(row, editable)}
                    {/* Extension · location · e-mail, wrapping where it has to and
                        never cut short (it used to end in "…"). The e-mail moves to
                        the next line whole, and only breaks if it is wider than the
                        column. */}
                    <span className="ppl-sub">
                      {sub || (row.email ? '' : 'No extension yet')}
                      {sub && row.email ? ' · ' : ''}
                      {row.email ? <span className="ppl-email">{row.email}</span> : null}
                    </span>
                    <span className="ppl-sub ppl-only-narrow">{row.roleLabel}</span>
                    {/* On a phone the Status column folds into the person. */}
                    <span className="ppl-only-phone">{statusChip(row)}</span>
                  </div>
                </div>
              </td>
              <td className="ppl-col-role">{roleTag(row, identity && roleChange.allowed)}</td>
              <td className="ppl-col-place">
                {place ? <div className="ppl-wrap">{place}</div> : <span className="ppl-dim">No location</span>}
              </td>
              <td className="ppl-col-reach"><div className="ppl-wrap" title={reach.title}>{reach.text}</div></td>
              <td className="ppl-col-groups">
                {/* Every group, each its own chip, wrapping onto more lines. */}
                {groupList.length ? (
                  <div className="ppl-chips">
                    {groupList.map((name) => <span key={name} className="pk-tag">{name}</span>)}
                  </div>
                ) : (
                  <span className="ppl-dim">No group</span>
                )}
              </td>
              <td className="ppl-col-seen ppl-dim" style={{ whiteSpace: 'nowrap' }}>
                {seen ? lastSeenText(seen)
                  : !signInKnown ? (lastSignIn.isPending ? '…' : 'Not available yet')
                  : <span className="pk-tag warn">Never</span>}
              </td>
              <td className="ppl-col-status">{statusChip(row)}</td>
              <td data-no-open>
                <div className="pk-acts">
                  {editable && editButton(row)}
                  {(isAdministrator || row.uuid === myUuid) && (
                    <Link className="pk-ib" to={checkAccessPath(row.uuid)} title={`Check what ${firstName(row)} can do`} aria-label={`Check what ${firstName(row)} can do`}>
                      <Eye aria-hidden="true" />
                    </Link>
                  )}
                  {actionable && moreMenu(row, identity, roleChange, planOff)}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const pendingTable = (
    <table className="pk-tbl ppl-tbl">
      <thead>
        <tr>
          {tickHeader}
          <PkTh label="Person" {...sortOf('name')} />
          <PkTh label="Role" className="ppl-col-role" {...sortOf('role')} />
          <PkTh label="Location" className="ppl-col-loc" {...sortOf('location')} />
          <PkTh label="Ext" className="ppl-col-ext" {...sortOf('ext')} />
          <PkTh label="Invite expires" className="ppl-col-seen" {...sortOf('expires')} />
          <th className="ppl-col-status">Status</th>
          <th className="ppl-right">Actions</th>
        </tr>
      </thead>
      <tbody>
        {loadingRows ?? visible.map((row) => {
          const inv = invites.get(row.uuid);
          const planOff = planOffLabel(row.raw?.status);
          const actionable = canActOn(row);
          const identity = canChangeIdentity(row);
          const editable = canEdit(row);
          const roleChange = canChangeRole(row, invites);
          const groupText = groupNames(row);
          const place = row.location && row.location !== '—' ? row.location : '';
          return (
            <tr key={row.uuid} className={editable ? 'click' : ''} onClick={openRow(row, editable)}>
              {tickCell(row, actionable)}
              <td className="ppl-person">
                <div className="pk-who">
                  {avatarOf(row)}
                  <div className="ppl-whotext">
                    {nameLine(row, editable)}
                    <span className="ppl-sub ppl-email">{row.email}</span>
                    <span className="ppl-sub ppl-only-narrow">{[row.roleLabel, place, row.extension ? `ext ${row.extension}` : ''].filter(Boolean).join(' · ')}</span>
                    <span className="ppl-only-phone"><span className={`pk-tag ${inv?.expired ? 'bad' : 'warn'}`}>{inviteBadgeText(inv)}</span></span>
                  </div>
                </div>
              </td>
              <td className="ppl-col-role">{roleTag(row, false)}</td>
              <td className="ppl-col-loc">
                <span className="ppl-cell2">
                  <span className="ppl-wrap">{place || 'No location'}</span>
                  {groupText ? <span className="ppl-sub ppl-wrapsub">{groupText}</span> : null}
                </span>
              </td>
              <td className="ppl-col-ext pk-num">{row.extension || <span className="ppl-dim">None</span>}</td>
              <td className="ppl-col-seen">
                {inv?.expired
                  ? <span className="pk-tag bad">Expired {inv.expiresText}</span>
                  : inv?.expiresText ? <span className="pk-tag">Expires {inv.expiresText}</span> : null}
              </td>
              {/* PE-4. "Invited 3 Sep" says what was done and when, so an
                  administrator can see at a glance who needs chasing. */}
              <td className="ppl-col-status"><span className={`pk-tag ${inv?.expired ? 'bad' : 'warn'}`}>{inviteBadgeText(inv)}</span></td>
              <td data-no-open>
                <div className="pk-acts">
                  {actionable && (
                    <>
                      <button type="button" className="pk-btn sm" disabled={isResending} onClick={() => doResend({ user_uuid: row.uuid })}>{inv?.expired ? 'Re-invite' : 'Resend'}</button>
                      {/* Drawn and disabled, with the reason on it and in the
                          note above the table. The endpoint is built and not
                          installed; a live-looking button that does nothing
                          is worse than either. aria-disabled, not disabled, so
                          a keyboard user still reaches it and hears why. */}
                      <CustomTooltip text={INVITE_REVOKE_LIVE ? 'Cancel this invite' : REVOKE_NOT_LIVE_NOTE}>
                        <span>
                          <button
                            type="button"
                            className="pk-btn sm danger"
                            aria-disabled={!INVITE_REVOKE_LIVE || isRevoking || undefined}
                            aria-describedby={INVITE_REVOKE_LIVE ? undefined : 'revoke-not-live'}
                            onClick={() => {
                              if (!INVITE_REVOKE_LIVE || isRevoking) return;
                              setConfirm({ kind: 'revoke', row });
                            }}
                          >
                            Revoke
                          </button>
                        </span>
                      </CustomTooltip>
                    </>
                  )}
                  {editable && editButton(row, 'Edit invite')}
                  {actionable && moreMenu(row, identity, roleChange, planOff)}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  /* The bulk bar: today's verbs, in the prototype's bar. On Pending, Revoke
     joins them and Change role leaves (an invited person's role cannot change). */
  const bulkBar = selectedRows.length > 0 ? (
    <div className="pk-bulk ppl-bulk" role="group" aria-label="Bulk actions">
      <b className="pk-num">{selectedRows.length} selected</b>
      {bulkAction === 'role' ? (
        <>
          <select className="pk-select" value={bulkRole} onChange={(e) => setBulkRole(e.target.value)} aria-label="New role">
            <option value="">Choose a role</option>
            {roleOptions.map((r: any) => <option key={r.value} value={r.value}>{r.name}</option>)}
          </select>
          <button type="button" className="pk-btn primary sm" onClick={runBulk} disabled={!bulkRole || bulkBusy}>Apply</button>
          <button type="button" className="pk-btn sm" onClick={() => setBulkAction(null)}>Cancel</button>
        </>
      ) : bulkAction ? (
        <>
          <span className="ppl-bulk-q">{BULK_QUESTION[bulkAction].ask}</span>
          <button type="button" className={`pk-btn sm ${bulkAction === 'remove' || bulkAction === 'revoke' ? 'dangerfill' : 'primary'}`} onClick={runBulk} disabled={bulkBusy}>
            {BULK_QUESTION[bulkAction].yes}
          </button>
          <button type="button" className="pk-btn sm" onClick={() => setBulkAction(null)}>Cancel</button>
        </>
      ) : (
        <>
          {active && !identityLockedForMe && <button type="button" className="pk-btn primary sm" onClick={() => setBulkAction('role')}>Change role</button>}
          {pending && (
            <button
              type="button"
              className="pk-btn sm danger"
              aria-disabled={!INVITE_REVOKE_LIVE || undefined}
              aria-describedby={INVITE_REVOKE_LIVE ? undefined : 'revoke-not-live'}
              title={INVITE_REVOKE_LIVE ? undefined : REVOKE_NOT_LIVE_NOTE}
              onClick={() => { if (INVITE_REVOKE_LIVE) setBulkAction('revoke'); }}
            >
              Revoke
            </button>
          )}
          {!identityLockedForMe && <button type="button" className="pk-btn sm" onClick={() => setBulkAction('suspend')}>Suspend</button>}
          <button type="button" className="pk-btn sm" onClick={() => setBulkAction('signout')}>Sign out everywhere</button>
          {!identityLockedForMe && <button type="button" className="pk-btn sm danger" onClick={() => setBulkAction('remove')}>Remove</button>}
          <button type="button" className="pk-btn sm" onClick={() => setSelected(new Set())}>Clear</button>
        </>
      )}
    </div>
  ) : null;

  return (
    <>
      <PkPage className="ppl-page" testId="people-screen">
        {/* One row: the title, the stat strip and Add people (owner, 10 Oct
            2026: the header took too much of the screen). The strip drops to
            its own line where the row is too narrow; the description shows
            only on a tall screen. */}
        <div className="pk-head ppl-head">
          <div className="pk-head-text">
            <h1>People</h1>
          </div>
          <PkKpis items={kpis} />
          {isAdministrator ? (
            <div className="pk-head-actions">
              <button type="button" className="pk-btn primary" onClick={() => setDrawerState({ addUser: true })}>
                <Plus aria-hidden="true" /> Add people
              </button>
            </div>
          ) : null}
        </div>
        <p className="pk-sub ppl-desc">
          Everyone in the company. Add, invite, edit, suspend, remove and restore people here; the Directory and the
          role screens only look them up.
        </p>

        <div className="ppl-tabrow">
          <div className="pk-seg big ppl-tabs" role="tablist" aria-label="Who is listed">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => changeTab(t.key)}>
                {t.label}
                {t.key === 'active' && <span className="pk-count">{counts.active}</span>}
                {t.key === 'pending' && <span className="pk-count">{counts.pending}</span>}
                {t.key === 'removed' && <span className="pk-count">{removedCount}</span>}
              </button>
            ))}
          </div>
          {flatTab && !showGrouped && isAdministrator
            ? bulkBar ?? (active && !identityLockedForMe ? <span className="ppl-tabhint">Tick people to change their role in bulk</span> : null)
            : null}
          <span className="ppl-grow" />
          {flatTab && hasManagerApi && (
            <div className="pk-seg" role="group" aria-label="How the list is arranged">
              <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>Flat list</button>
              <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>By manager</button>
            </div>
          )}
          {pending && isAdministrator && expiredToResend.length > 0 && (
            <button type="button" className="pk-btn" onClick={reinviteAllExpired} disabled={reinviting}>
              {reinviting ? 'Sending…' : `Re-invite all expired (${expiredToResend.length})`}
            </button>
          )}
          {flatTab && isAdministrator && (
            <button type="button" className="pk-btn" onClick={exportRoster} disabled={!visible.length}>
              <Download aria-hidden="true" /> Export CSV
            </button>
          )}
        </div>

        {/* The grouping is the server's whole answer and these filters do not
            reach it, so they are not offered over it. */}
        {flatTab && !showGrouped && (
          <div className="pk-toolbar ppl-toolbar">
            <div className="pk-sbox">
              <Search aria-hidden="true" />
              <input
                aria-label="Search people"
                placeholder="Search name, e-mail, extension"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button type="button" className="pk-btn sm ppl-filters-toggle" aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}>
              Filters{isDefaultFilters ? '' : ' (on)'}
            </button>
            <div className={`ppl-filters${filtersOpen ? ' open' : ''}`}>
              <select className="pk-select" value={location} onChange={(e) => setLocation(e.target.value)} aria-label="Location">
                <option value="All">Location: All</option>
                {locations.map((site) => <option key={site.uuid} value={site.uuid}>{site.name}</option>)}
              </select>
              {groups.length > 0 && (
                <select className="pk-select" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Group">
                  <option value="All">Group: All</option>
                  {groups.map((entry) => <option key={entry.uuid} value={entry.uuid}>{entry.name}</option>)}
                </select>
              )}
              <select className="pk-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Role">
                <option value="All">Role: All</option>
                {roleLabels.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              {signInKnown && (
                <select className="pk-select" value={lastSeen} onChange={(e) => setLastSeen(e.target.value as LastSeenFilter)} aria-label="Last signed in">
                  {lastSeenFilters.map((f) => <option key={f.key} value={f.key}>Last signed in: {f.label}</option>)}
                </select>
              )}
            </div>
          </div>
        )}

        {/* On screen, not only in the Revoke button's tooltip. A tooltip is not
            a label: it needs a pointer, it is gone on a phone, and somebody
            reading down the page never meets it. */}
        {pending && !INVITE_REVOKE_LIVE && isAdministrator && (
          <div id="revoke-not-live">
            <PkNote tone="warn">{REVOKE_NOT_LIVE_NOTE}</PkNote>
          </div>
        )}

        {tab === 'removed' ? (
          <RemovedPeople variant="kit" canRestore={isAdministrator && !identityLockedForMe} />
        ) : tab === 'reserved' ? (
          <ReservedNumbers rows={reserved as ReservedNumber[]} loading={isReservedLoading} />
        ) : showGrouped ? (
          <ManagerView
            loading={byManager.isLoading}
            error={byManager.isError ? byManager.error : null}
            onRetry={() => byManager.refetch()}
            named={managerView.named}
            unassigned={managerView.unassigned}
            unassignedLabel={managerView.label}
            missing={managerView.missing}
            total={managerView.total}
            myUuid={myUuid}
            rowByUuid={rowByUuid}
            canEdit={canEdit}
            onOpen={openPerson}
            onSetManager={(person, current) => setManagerFor({ ...person, current })}
          />
        ) : (
          /* The list scrolls inside its own box on a laptop, so the heading
             row, the filters and the Admin hub menu stay put. */
          <div className="pk-card ppl-listcard">
            <div className="pk-tblwrap" data-people-scroll>
              {pending ? pendingTable : activeTable}
            </div>
          </div>
        )}
      </PkPage>

      {drawerState.addUser && (
        <Dialog open={drawerState.addUser} onOpenChange={(val) => !val && attemptCloseAddUserDialog()}>
          <DialogContent className="w-full sm:max-w-[765px] max-h-[calc(100dvh-2rem)] p-0 gap-0 overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b">
              <DialogTitle className="text-base font-semibold">Add people</DialogTitle>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-5 pt-3 pb-5">
              <AddUsers
                initialDraft={addDraft}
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
      <ChangeRoleDialog
        open={Boolean(roleFor)}
        person={roleFor ? { uuid: roleFor.uuid, name: roleFor.name, role: roleFor.role } : null}
        viewerIsOwner={isOwner}
        onClose={() => setRoleFor(null)}
      />
      <SetManagerDialog
        person={managerFor ? { uuid: managerFor.uuid, name: managerFor.name } : null}
        currentManagerName={managerFor?.current}
        onClose={() => setManagerFor(null)}
      />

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
