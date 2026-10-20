import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { handleDate } from '@/components/custom/date-dropdown/constant';
import { useUser } from '@/hooks/use-user';
import {
  effectiveScope,
  managedGroupUuids,
  memberGroupUuids,
  normaliseScope,
  type SystemRole,
} from '@/lib/admin-scope';
import { callsUsersReport, peopleInReach, resultOf, type RangeBody } from '@/services/api/analytics-api';
import { useAnalyticsAccess } from './access';
import { useAnalyticsCapabilities } from './capabilities';
import { serverReportQuery } from './speed';
import { useLivePeople, usePhoneDepartments } from './phone/live-sources';
import { parseMembers } from './phone/presence-model';
import type { Reach } from './nav';

/*
 * Whose people and figures an Analytics page may show the viewer.
 *
 * The people list (POST /api/user/list) is NOT cut by role on the server: it
 * answers the whole company to anyone who may read it. So every people list
 * and per-person table in Analytics is cut here, to the same reach the call
 * reports apply (tenant-api helpers/reportScope.js):
 *
 *   ADMIN        the whole company
 *   MANAGER      a stored location (or company) scope, else their own office
 *   SUB-ADMIN    a stored group scope, else the groups they manage
 *   SUPERVISOR   the groups they are a member of
 *   anyone else  only themselves
 *
 * Where the server has answered a call report it says which level it used
 * (`result.scope.level`), and that answer is the authority: a group admin who
 * manages no group is "own" there, so here too. The people the server itself
 * returned figures for (report/calls/users) are always inside the reach.
 * What cannot be placed fails closed: a viewer whose groups or office cannot
 * be read sees only themselves.
 *
 * A gateway with POST /api/analytics/people/reach (v5, capability
 * `people-reach`) answers the list itself; it is then the whole answer, and
 * the rule above is only the fallback for a gateway without it.
 */

export type ViewLevel = 'company' | 'location' | 'group' | 'own';

const OF_REACH: Record<Reach, ViewLevel> = { company: 'company', location: 'location', group: 'group', self: 'own' };
const LEVELS: ViewLevel[] = ['company', 'location', 'group', 'own'];

export const LEVEL_TEXT: Record<ViewLevel, string> = {
  company: 'Whole company',
  location: 'Your offices',
  group: 'Your groups',
  own: 'Only your own',
};

/** Today, as a sidebar link asks for it: the body the calls/users report is cached under. */
export const todayBody = (): RangeBody => {
  const v = handleDate('Today');
  return { from: v.from, to: v.to, tz: v.timezone, interval: 'hour' };
};

const str = (v: unknown) => String(v ?? '').trim();

const parseSettings = (raw: unknown): any => {
  if (typeof raw !== 'string') return raw && typeof raw === 'object' ? raw : null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const systemRoleOf = (raw: unknown): SystemRole => {
  const key = str(raw).toUpperCase().replace(/[\s_]+/g, '-');
  return key === 'ADMIN' || key === 'MANAGER' || key === 'SUB-ADMIN' || key === 'SUPERVISOR' || key === 'AGENT' ? key : null;
};

/**
 * The level the server cut today's call report to, or null when it has not
 * said (the report is not installed, still loading, or failed). One cached
 * request (the same one People & groups makes for today), asked only for a
 * viewer below the whole company.
 */
export const peopleReachQuery = {
  queryKey: ['analyticsPeopleReach'] as const,
  queryFn: async () => resultOf<any>(await peopleInReach()),
  staleTime: 60 * 1000,
  retry: false as const,
};

export const useServerScope = () => {
  const { reach } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
  const wanted = reach !== 'company';
  /* The server's own list of the people in reach, where the gateway has it. */
  const listOn = wanted && caps.has('people-reach');
  const list = useQuery({ ...peopleReachQuery, enabled: listOn });
  const listed = listOn && list.data && Array.isArray(list.data.rows) ? list.data : null;
  /* Else the level today's call report was cut to (404 or failure: the rule alone). */
  const on = wanted && caps.has('calls-users') && !listed && (!listOn || list.isError);
  const q = useQuery({ ...serverReportQuery<any>('calls-users', callsUsersReport, todayBody()), enabled: on });
  const raw = str(listed ? listed.scope : q.data?.scope?.level).toLowerCase() as ViewLevel;
  const level = LEVELS.includes(raw) ? raw : null;
  const vetted = useMemo(() => {
    const out = new Set<string>();
    (listed ? listed.rows : Array.isArray(q.data?.rows) ? q.data.rows : []).forEach((r: any) => {
      const id = str(r?.uuid || r?.user_uuid);
      if (id) out.add(id);
    });
    return out;
  }, [listed, q.data]);
  const vettedExts = useMemo(() => {
    const out = new Set<string>();
    (listed ? listed.rows : []).forEach((r: any) => str(r?.extension) && out.add(str(r.extension)));
    return out;
  }, [listed]);
  return {
    level,
    /** People the server placed inside the reach (the whole list when `complete`). */
    vetted,
    vettedExts,
    /** True when the server listed everyone in reach (people-reach): nothing else is added. */
    complete: Boolean(listed),
    settled: !wanted || (caps.ready && (!listOn || !list.isPending) && (!on || !q.isPending)),
  };
};

/** The level only (no people list): for a scope chip or a note. */
export const useViewerLevel = () => {
  const { reach } = useAnalyticsAccess();
  const server = useServerScope();
  const level: ViewLevel = server.level ?? OF_REACH[reach];
  return { level, text: LEVEL_TEXT[level], fromServer: server.level !== null, ready: server.settled };
};

export interface ViewerReach {
  /** True once the reach is known; lists stay in their loading state until then. */
  ready: boolean;
  level: ViewLevel;
  text: string;
  /** The whole company: nothing is cut. */
  all: boolean;
  me: string;
  myExt: string;
  has: (uuid: unknown) => boolean;
  hasExt: (extension: unknown) => boolean;
  /** A person row (uuid, else extension). */
  hasUser: (u: any) => boolean;
}

export const useViewerReach = (): ViewerReach => {
  const { reach } = useAnalyticsAccess();
  const server = useServerScope();
  const roster = useLivePeople();
  const departments = usePhoneDepartments();
  const { user } = useUser() as any;
  const info = user?.user_info || {};
  const me = str(info.uuid || user?.uuid);
  const myExt = str(info.extension);
  const level: ViewLevel = server.level ?? OF_REACH[reach];

  const sets = useMemo(() => {
    const ids = new Set<string>();
    const exts = new Set<string>();
    if (level === 'company') return { ids, exts };
    if (me) ids.add(me);
    if (myExt) exts.add(myExt);
    /* The server listed everyone in reach: that list is the answer. */
    if (server.complete) {
      server.vetted.forEach((id) => ids.add(id));
      server.vettedExts.forEach((e) => exts.add(e));
      return { ids, exts };
    }
    if (level === 'own') return { ids, exts };

    const people: any[] = Array.isArray(roster.data?.rows) ? roster.data.rows : [];
    /* The departments list is an array; some answers wrap it ({ rows }). */
    const rawGroups: any = departments.data;
    const groups: any[] = Array.isArray(rawGroups) ? rawGroups : Array.isArray(rawGroups?.rows) ? rawGroups.rows : [];
    const settings = parseSettings(info.settings);
    /* Only a scope the scope route wrote counts, as on the server. */
    const storedRaw = settings?.admin_scope;
    const stored = storedRaw && storedRaw.granted_by && storedRaw.granted_at ? normaliseScope(storedRaw) : null;
    const self = { uuid: me, extension: myExt };
    const eff = effectiveScope({
      role: systemRoleOf(info.role),
      stored,
      site_uuid: str(info.site_uuid) || null,
      managed_group_uuids: managedGroupUuids(self, groups),
      member_group_uuids: memberGroupUuids(self, groups),
    });

    const add = (u: any) => {
      const id = str(u?.uuid || u?.user_uuid);
      if (id) ids.add(id);
      const ext = str(u?.extension ?? u?.user_info?.extension);
      if (ext) exts.add(ext);
    };

    if (level === 'location' && eff?.scope.level === 'location') {
      const sites = new Set(eff.scope.location_uuids);
      people.forEach((u) => sites.has(str(u?.site_uuid || u?.site?.uuid)) && add(u));
    }
    if (level === 'group' && eff?.scope.level === 'group') {
      const chosen = new Set(eff.scope.group_uuids);
      const keys = new Set<string>();
      groups
        .filter((g) => chosen.has(str(g?.uuid)))
        .forEach((g) =>
          parseMembers(g?.members).forEach((m: any) => {
            const uuid = str(m?.user_uuid ?? m?.uuid);
            if (uuid) keys.add(uuid);
            else if (str(m?.value)) keys.add(`ext:${str(m.value)}`);
          }),
        );
      people.forEach((u) => {
        const ext = str(u?.extension ?? u?.user_info?.extension);
        if (keys.has(str(u?.uuid)) || (ext && keys.has(`ext:${ext}`))) add(u);
      });
    }
    /* Whoever the server returned figures for is inside the reach. */
    if (server.level === level) {
      server.vetted.forEach((id) => {
        const u = people.find((p) => str(p?.uuid) === id);
        if (u) add(u);
        else ids.add(id);
      });
    }
    return { ids, exts };
  }, [level, me, myExt, roster.data, departments.data, info.settings, info.role, info.site_uuid, server.level, server.vetted, server.vettedExts, server.complete]);

  const all = level === 'company';
  const ready =
    all ||
    (server.complete && server.settled) ||
    level === 'own' ||
    (server.settled && !roster.isPending && (level !== 'group' || !departments.isPending));

  return useMemo(() => {
    const has = (uuid: unknown) => all || sets.ids.has(str(uuid));
    const hasExt = (extension: unknown) => all || (Boolean(str(extension)) && sets.exts.has(str(extension)));
    return {
      ready,
      level,
      text: LEVEL_TEXT[level],
      all,
      me,
      myExt,
      has,
      hasExt,
      hasUser: (u: any) => {
        if (all) return true;
        const id = str(u?.uuid || u?.user_uuid);
        if (id) return sets.ids.has(id);
        return hasExt(u?.extension ?? u?.user_info?.extension);
      },
    };
  }, [all, ready, level, me, myExt, sets]);
};

/**
 * The people list, cut to the viewer's reach. The same shape as
 * useLivePeople (data.rows, data.total), and pending until the reach is known
 * so a list never draws the whole company first and narrows after.
 */
export const useScopedPeople = () => {
  const roster = useLivePeople();
  const reach = useViewerReach();
  const data = useMemo(() => {
    if (!roster.data) return roster.data;
    if (reach.all) return roster.data;
    if (!reach.ready) return undefined;
    const rows = (roster.data.rows || []).filter((u: any) => reach.hasUser(u));
    return { rows, total: rows.length };
  }, [roster.data, reach]);
  const isPending = roster.isPending || (!reach.all && !reach.ready);
  const { isError, isFetching, refetch } = roster;
  return useMemo(() => ({ data, isPending, isError, isFetching, refetch, reach }), [data, isPending, isError, isFetching, refetch, reach]);
};
