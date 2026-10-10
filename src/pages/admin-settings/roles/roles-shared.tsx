/* What every screen in the Roles area shares: the role list (with the owner
 * row the server leaves out), the company's switch universe, who holds which
 * role, the screen tabs, the change-log query and a small modal.
 *
 * Every number here comes from a real request the Roles page already made —
 * the role list, the people list, the company's plan tree — or from the
 * audit log the Company change log reads. Nothing is demo data.
 */
import { useMemo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { getUserList, listAuditLog, userRolesList } from '@/services/api';
import { extractPlanFeatures, useCompanyFeatures } from '@/hooks/rbac';
import { withWorkdayGroup } from '@/lib/workday-permissions';
import { usePeopleRows, type PersonRow } from '@/pages/directory/people-rows';
import { navList, navListBottom } from '@/components/custom/sidebar';
import { ROLE_REACH, isSystemRole as isSystemKey, type ReachLevel } from '@/lib/role-model';
import { isRefusal, readOutcome, type AuditLogRow } from '@/lib/change-log';
import {
  AREA_STATUS_WORDS,
  PERMISSION_AREAS,
  amendedArea,
  deriveAreaStatus,
  type AreaEnforcement,
} from '@/lib/server-enforcement-truth';
import { OWNER_ROLE_KEY, isOwnerRole, roleDisplayName } from './role-names';
import { normaliseRoleKey } from './add-new-role/role-parent';
import { buildAreaModel, onSet, type AreaModel, type Tree } from './role-areas';
import '@/components/mcm/people-kit/people-kit.css';
import './roles-ui.css';

export type Role = {
  uuid?: string;
  role_uuid?: string | null;
  name?: string;
  description?: string;
  company_uuid?: string;
  type?: string;
  predefined_key?: string | null;
  permission?: unknown;
  user_count?: number;
  users_count?: number;
  total_users?: number;
  usersCount?: number;
  users?: unknown[];
};

export const ROLES_PATH = '/admin-settings/roles';

/** The count arrives under one of several keys depending on the endpoint. */
export const usersOn = (role: Role): number | undefined => {
  const n =
    role?.user_count ??
    role?.users_count ??
    role?.total_users ??
    role?.usersCount ??
    (Array.isArray(role?.users) ? role.users.length : undefined);
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

/** A predefined role belongs to the platform and cannot be edited or removed. */
export const isSystemRow = (role: Role | null | undefined): boolean =>
  role?.company_uuid === 'PREDEFINED' ||
  Boolean(role?.predefined_key) ||
  String(role?.type || '').toLowerCase() === 'system';

export const isOwnerRow = (role: Role | null | undefined): boolean => isOwnerRole(role?.name);

/** The id a role's address uses. */
export const roleIdOf = (role: Role | null | undefined): string =>
  String(role?.uuid || role?.role_uuid || role?.name || '');

/** The id the bulk-assign route wants: a built-in's role row, a custom
    role's own uuid (same rule as assign-users-modal.tsx). */
export const assignIdOf = (role: Role | null | undefined): string =>
  String((isSystemRow(role) ? role?.role_uuid : role?.uuid || role?.role_uuid) || '');

export const OWNER_ROW_ID = 'owner-role';

/* ------------------------------------------------------------------ */
/* Reach                                                               */
/* ------------------------------------------------------------------ */

export const REACH_TEXT: Record<ReachLevel, { n: string; d: string }> = {
  company: { n: 'Whole company', d: 'Everyone and everything' },
  location: { n: 'Chosen locations', d: 'People and records in the locations chosen for them' },
  group: { n: 'Chosen groups', d: 'The groups they look after' },
  self: { n: 'Only themselves', d: 'Their own calls and records' },
};

/** The stored word a role is checked as on the server: its own for a
    built-in, its parent's for a custom role (custom_roles.role_uuid). */
export const parentKeyOf = (role: Role | null | undefined, roles: Role[]): string => {
  if (!role) return '';
  if (isOwnerRow(role)) return OWNER_ROLE_KEY;
  if (isSystemRow(role)) return normaliseRoleKey(role.name);
  const parent = roles.find((row) => isSystemRow(row) && row.role_uuid && row.role_uuid === role.role_uuid);
  return parent ? normaliseRoleKey(parent.name) : '';
};

export const reachOfKey = (key: string): { n: string; d: string } | null => {
  if (!isSystemKey(key)) return null;
  if (key === 'SUPERVISOR') return { n: 'Groups they belong to', d: 'The groups they are a member of' };
  return REACH_TEXT[ROLE_REACH[key]];
};

/* ------------------------------------------------------------------ */
/* The data                                                            */
/* ------------------------------------------------------------------ */

const holderRoleOf = (raw: any, roles: Role[]): Role | undefined => {
  const customId = raw?.custom_role_uuid || raw?.custom_role_data?.uuid;
  if (customId) {
    const custom = roles.find((r) => !isSystemRow(r) && r.uuid === customId);
    if (custom) return custom;
  }
  const key = normaliseRoleKey(raw?.role || raw?.role_data?.name);
  if (!key) return undefined;
  return (
    roles.find((r) => isSystemRow(r) && normaliseRoleKey(r.name) === key) ||
    roles.find((r) => normaliseRoleKey(r.name) === key)
  );
};

export interface RolesData {
  roles: Role[];
  isPending: boolean;
  isFetching: boolean;
  refetch: () => unknown;
  model: AreaModel;
  companyTree: Tree;
  treeOf: (role: Role | null | undefined) => Tree;
  setOf: (role: Role | null | undefined) => Set<string>;
  /** Roster rows (up to the roster limit). */
  people: PersonRow[];
  peopleTotal: number | undefined;
  peopleLoading: boolean;
  /** True when every person is in `people`, so counts from it are whole. */
  rosterComplete: boolean;
  holdersOf: (role: Role | null | undefined) => PersonRow[];
  /** How many hold it: from the roster when it is whole, else the server's count. */
  countOf: (role: Role | null | undefined) => number | undefined;
  roleOfPerson: (person: PersonRow | null | undefined) => Role | undefined;
  isAdmin: boolean;
}

export const useRolesData = (): RolesData => {
  const { companyPlanFeatures, IS_ADMIN } = useCompanyFeatures();

  const {
    data: listed = [],
    isPending,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['rolesList', 'directoryRoles'],
    queryFn: () => userRolesList({ page: 1, limit: 200 }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as Role[],
  });

  const serverHasOwner = useMemo(() => listed.some((role) => isOwnerRole(role?.name)), [listed]);

  /* The list endpoint never returns the owner row (role_features is written
     only for MANAGER, SUB-ADMIN and AGENT), so it is added here, read-only,
     with a head count from the user list. If the server ever sends it, the
     server's row wins. */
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
      uuid: OWNER_ROW_ID,
      name: OWNER_ROLE_KEY,
      description: '',
      company_uuid: 'PREDEFINED',
      type: 'system',
      user_count: Number.isFinite(ownerCount) ? ownerCount : undefined,
    };
    return [owner, ...listed];
  }, [listed, isPending, serverHasOwner, ownerCount]);

  /* The agent workday group is not a plan feature but the old editor merged
     it in, so the boxes stay here too. */
  const companyTree = useMemo(() => withWorkdayGroup(companyPlanFeatures), [companyPlanFeatures]);
  const model = useMemo(() => buildAreaModel(companyTree), [companyTree]);

  /* The owner's tree IS the company's: rbac.tsx gives an ADMIN the company
     plan features, whatever any role row says. */
  const treeOf = useMemo(
    () => (role: Role | null | undefined): Tree => {
      if (!role) return {};
      if (isOwnerRow(role)) return companyTree;
      return extractPlanFeatures(role.permission);
    },
    [companyTree],
  );
  const setOf = useMemo(
    () => (role: Role | null | undefined) => onSet(model, treeOf(role)),
    [model, treeOf],
  );

  const {
    rows: people = [],
    total: peopleTotal,
    isLoading: peopleLoading,
  } = usePeopleRows(undefined, { lite: true, refetchInterval: false, quiet: true });

  const rosterComplete = !peopleLoading && people.length > 0 && people.length >= Number(peopleTotal || 0);

  const holders = useMemo(() => {
    const map = new Map<string, PersonRow[]>();
    people.forEach((person) => {
      const role = holderRoleOf(person.raw, roles);
      if (!role) return;
      const id = roleIdOf(role);
      map.set(id, [...(map.get(id) || []), person]);
    });
    return map;
  }, [people, roles]);

  const holdersOf = (role: Role | null | undefined) => (role ? holders.get(roleIdOf(role)) || [] : []);
  const countOf = (role: Role | null | undefined) => {
    if (!role) return undefined;
    if (rosterComplete) return holdersOf(role).length;
    return usersOn(role);
  };

  return {
    roles,
    isPending,
    isFetching,
    refetch,
    model,
    companyTree,
    treeOf,
    setOf,
    people,
    peopleTotal: Number.isFinite(Number(peopleTotal)) ? Number(peopleTotal) : undefined,
    peopleLoading,
    rosterComplete,
    holdersOf,
    countOf,
    roleOfPerson: (person) => (person ? holderRoleOf(person.raw, roles) : undefined),
    isAdmin: IS_ADMIN,
  };
};

/* ------------------------------------------------------------------ */
/* The menu a tree would show                                          */
/* ------------------------------------------------------------------ */

export interface MenuItem {
  name: string;
  on: boolean;
}

/**
 * What the app's own menu would show somebody holding this tree, from the same
 * checks the menu makes (components/custom/sidebar.tsx). The owner sees
 * everything. Somebody given a fax line also gets Inbox; that is per person,
 * not per role, so it is left out here.
 */
export const menuFor = (tree: Tree, isOwner: boolean): { rail: MenuItem[]; admin: boolean } => {
  const everything = navList({ plan_features: tree }, true);
  const theirs = new Set(navList({ plan_features: tree }, isOwner).map((item) => item.name));
  const admin = navListBottom({ plan_features: tree }, isOwner).length > 0;
  return {
    rail: everything.map((item) => ({ name: item.name, on: theirs.has(item.name) })),
    admin,
  };
};

/* ------------------------------------------------------------------ */
/* What the server does with a switch                                  */
/* ------------------------------------------------------------------ */

/**
 * The server's handling of one switch, from the measured census in
 * lib/server-enforcement-truth.ts (statuses derived there, never typed here).
 * Null when no guarded route reads the key: the switch only shapes the app.
 */
export const serverStatusOf = (
  path: string,
): { status: AreaEnforcement; words: string; area: string } | null => {
  const area = PERMISSION_AREAS.find((a) => a.keys.includes(path));
  if (!area) return null;
  const status = deriveAreaStatus(amendedArea(area));
  return { status, words: AREA_STATUS_WORDS[status], area: area.label };
};

/* ------------------------------------------------------------------ */
/* Change log                                                          */
/* ------------------------------------------------------------------ */

export type HistoryKind = 'role' | 'people';

/** Which audit rows belong to the Roles area, by the action's first word
    ("people.role.bulk" -> people) and the entity type. */
export const historyKindOf = (row: AuditLogRow): HistoryKind | null => {
  const action = String(row?.action || '').toLowerCase();
  const entity = String(row?.entity_type || '').toLowerCase();
  const head = action.split('.')[0];
  if (head === 'role' || head === 'roles' || head === 'custom_role' || entity.includes('role')) return 'role';
  if (head === 'people' || head === 'person' || head === 'user' || head === 'users' || entity === 'person' || entity === 'user') {
    return 'people';
  }
  return null;
};

export interface RoleHistory {
  available: boolean;
  isLoading: boolean;
  rows: (AuditLogRow & { kind: HistoryKind })[];
  /** True when at least one row says how the request ended. */
  outcomesRecorded: boolean;
  refused: number;
}

export const useRoleHistory = (enabled = true): RoleHistory => {
  const { data, isLoading } = useQuery({
    queryKey: ['rolesAuditLog'],
    queryFn: async () => {
      try {
        const response: any = await listAuditLog({ limit: 200 });
        const result = response?.data?.data?.result ?? response?.data?.result ?? response?.data;
        if (!Array.isArray(result?.rows)) return { available: false, rows: [] as AuditLogRow[] };
        return { available: true, rows: result.rows as AuditLogRow[] };
      } catch {
        /* Older server without the audit route: say so, never invent rows. */
        return { available: false, rows: [] as AuditLogRow[] };
      }
    },
    enabled,
    staleTime: 30_000,
  });
  const rows = useMemo(
    () =>
      (data?.rows || [])
        .map((row) => ({ row, kind: historyKindOf(row) }))
        .filter((x): x is { row: AuditLogRow; kind: HistoryKind } => Boolean(x.kind))
        .map(({ row, kind }) => ({ ...row, kind }))
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))),
    [data],
  );
  return {
    available: Boolean(data?.available),
    isLoading,
    rows,
    outcomesRecorded: rows.some((row) => readOutcome(row.outcome) !== undefined),
    refused: rows.filter((row) => isRefusal(readOutcome(row.outcome))).length,
  };
};

/* ------------------------------------------------------------------ */
/* Small pieces of UI                                                  */
/* ------------------------------------------------------------------ */

export type RolesTab = 'roles' | 'check' | 'history';

/** Roles · Check access · Change history, as the prototype's screen tabs. */
export const RolesTabs = ({ current, roleCount }: { current?: RolesTab; roleCount?: number }) => {
  const tabs: [RolesTab, string, string][] = [
    ['roles', 'Roles', ROLES_PATH],
    ['check', 'Check access', `${ROLES_PATH}/check`],
    ['history', 'Change history', `${ROLES_PATH}/history`],
  ];
  return (
    <nav className="pk-tabs" aria-label="Roles screens">
      {tabs.map(([id, label, to]) => (
        <Link key={id} to={to} aria-current={current === id ? 'page' : undefined}>
          {label}
          {id === 'roles' && typeof roleCount === 'number' ? <span className="pk-count">{roleCount}</span> : null}
        </Link>
      ))}
    </nav>
  );
};

export const initialsOf = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?';

/** The name a role is shown under. */
export const roleName = (role: Role | null | undefined): string => roleDisplayName(role?.name);

/**
 * A centred dialog in the People kit's look. Radix gives the focus trap,
 * Escape and the outside click; the `mcm-page` class brings the colours,
 * because the dialog is portalled outside the page.
 */
export const PrlModal = ({
  open,
  onClose,
  title,
  children,
  footer,
  wide = false,
  testId,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  testId?: string;
}) => (
  <DialogPrimitive.Root open={open} onOpenChange={(value) => !value && onClose()}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="mcm-page prl-scrim" />
      <DialogPrimitive.Content
        className={`mcm-page prl-modal${wide ? ' wide' : ''}`}
        data-testid={testId}
        aria-describedby={undefined}
      >
        <div className="prl-dh">
          <DialogPrimitive.Title asChild>
            <h2>{title}</h2>
          </DialogPrimitive.Title>
          <DialogPrimitive.Close className="pk-ib" aria-label="Close">
            <X aria-hidden="true" />
          </DialogPrimitive.Close>
        </div>
        <div className="prl-db">{children}</div>
        {footer ? <div className="prl-df">{footer}</div> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
);

/** A right-hand drawer, same mechanics as PrlModal. */
export const PrlDrawer = ({
  open,
  onClose,
  title,
  icon,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
}) => (
  <DialogPrimitive.Root open={open} onOpenChange={(value) => !value && onClose()}>
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="mcm-page prl-scrim" />
      <DialogPrimitive.Content className="mcm-page prl-drawer" aria-describedby={undefined}>
        <div className="prl-dh">
          {icon}
          <DialogPrimitive.Title asChild>
            <h2>{title}</h2>
          </DialogPrimitive.Title>
          <DialogPrimitive.Close className="pk-ib" aria-label="Close">
            <X aria-hidden="true" />
          </DialogPrimitive.Close>
        </div>
        <div className="prl-db">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  </DialogPrimitive.Root>
);

/** Level chip: Full / Most / Some / View only / None. */
export const LevelTag = ({ lv, label, title }: { lv: string; label: string; title?: string }) => (
  <span className={`prl-lv ${lv}`} title={title}>
    {label}
  </span>
);
