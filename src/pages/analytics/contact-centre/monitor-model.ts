import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { callQueueList, getCallQueueInvolvements, getWorkableCampaigns } from '@/services/api';
import { serviceLevelTargetOf, queueKeyOf, type ServiceLevelTarget } from '@/lib/queue-service-target';
import { getContextPathValues } from '@/pages/monitoring/call-path-cell';
import {
  getMonitoringCallTimestamp,
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForForwardValue,
} from '@/pages/monitoring/live-call-helpers';
import { ROUTE_LABEL } from '../phone/calls-model';
import { useLivePeople } from '../phone/live-sources';
import { extensionOf, nameOf, parseMembers, toMs } from '../phone/presence-model';

/*
 * Contact centre › Monitoring: what the page reads, in one place.
 *
 * Every figure comes from a source the app already has:
 *  - the calls in progress: the socket's live-call board
 *    (dash-live-calls-response, kept fresh by useLiveCallsRefresh), with the
 *    same "is it live" rule every monitoring screen uses;
 *  - queues: the queue list Live › Queues reads (POST /api/call-queue/list,
 *    the same cache entry) and the queues the viewer belongs to or looks after
 *    (the older Queues monitor's queue-involvement list);
 *  - campaigns: the running campaigns the older Campaign monitor listed;
 *  - free agents per queue: the presence service's live queue feed
 *    (dash-live-queue-calls-response, available_count), else the members'
 *    own presence;
 *  - people: the user list Calls & presence reads (scoped by the server).
 * Nothing here polls on its own: the queue lists are read once and kept.
 */

export type LiveState = 'talking' | 'hold' | 'ringing' | 'waiting';
export type LiveDir = 'in' | 'out' | 'internal';

export const STATE_TEXT: Record<LiveState, string> = {
  talking: 'Talking',
  hold: 'On hold',
  ringing: 'Ringing',
  waiting: 'Waiting in queue',
};
export const STATE_TONE: Record<LiveState, string> = { talking: 'live', hold: 'hold', ringing: 'info', waiting: 'warn' };
/** The order the board is read in: held callers first, then talking, ringing, waiting. */
export const STATE_SORT: LiveState[] = ['hold', 'talking', 'ringing', 'waiting'];
export const DIR_TEXT: Record<LiveDir, string> = { in: 'Inbound', out: 'Outbound', internal: 'Internal' };

const str = (v: unknown) => String(v ?? '').trim();
const low = (v: unknown) => str(v).toLowerCase();

/** An extension or number as the board writes it, without sip:, @domain or the _web/_hw device suffix. */
export const normExt = (v: unknown) =>
  str(v).replace(/\s+/g, '').replace(/^sip:/i, '').split('@')[0].replace(/_(web|hw)$/i, '');

const isShort = (v: unknown) => /^\d{2,6}$/.test(normExt(v));

export const stateOf = (c: any): LiveState => {
  const s = low(c?.status);
  if (c?.call_type === 'conference' || s === 'answered' || s === 'bridged') return 'talking';
  if (s === 'on_hold' || s === 'hold') return 'hold';
  if (s === 'waiting') return 'waiting';
  return 'ringing';
};

export const dirOfLive = (c: any): LiveDir => {
  const d = low(c?.direction);
  if (d === 'local' || d === 'internal') return 'internal';
  if (!str(c?.did_number) && isShort(c?.caller_number) && isShort(c?.called_number)) return 'internal';
  if (d === 'outbound' || d === 'outgoing') return 'out';
  return 'in';
};

export const isQueueLive = (c: any) =>
  str(c?.forward_type).toUpperCase() === 'QUEUE' || Boolean(c?.queue_uuid || c?.queue_id);

export const isCampaignLive = (c: any) =>
  str(c?.forward_type).toUpperCase() === 'CAMPAIGN' ||
  str(c?.call_type).toUpperCase() === 'CAMPAIGN' ||
  Boolean(c?.campaign_uuid || c?.campaign_id);

/** Whether the board says the call is being recorded. Today's board sends no such field, so this stays false. */
export const isRecordingLive = (c: any) =>
  c?.is_recording === true || c?.recording === true || ['recording', 'on', 'started'].includes(low(c?.recording_status));

export const startedAt = (c: any) => toMs(c?.start_time) ?? toMs(c?.started_at) ?? toMs(c?.created_at);
export const answeredAt = (c: any) => toMs(c?.answered_time) ?? toMs(c?.answered_at) ?? toMs(c?.bridged_at);

/** When the clock on the row started: the answer for a connected call, the start for the rest. */
export const clockOf = (c: any, state: LiveState) =>
  state === 'talking' || state === 'hold' ? getMonitoringCallTimestamp(c) : startedAt(c) ?? getMonitoringCallTimestamp(c);

export type Wait = { kind: 'live'; since: number } | { kind: 'done'; seconds: number } | { kind: 'none' };

/**
 * A queue call's wait: still waiting, the time since it started; answered,
 * the time from its start to the answer (the board keeps no separate queue
 * entry time, so any menu before the queue is in it). Other calls: none.
 */
export const waitOfLive = (c: any, state: LiveState): Wait => {
  if (!isQueueLive(c)) return { kind: 'none' };
  const start = startedAt(c);
  if (state === 'waiting' || state === 'ringing') return start ? { kind: 'live', since: start } : { kind: 'none' };
  const ans = answeredAt(c);
  if (start && ans && ans >= start) return { kind: 'done', seconds: Math.round((ans - start) / 1000) };
  return { kind: 'none' };
};

/** The route so far, as the switch names it: the contexts the call passed, then where it was sent. */
export const routeOfLive = (c: any): string[] => {
  const steps: string[] = [];
  getContextPathValues(c?.context_path).forEach((s) => {
    if (s && steps[steps.length - 1] !== s) steps.push(s);
  });
  if (!steps.length && str(c?.current_context)) steps.push(str(c.current_context));
  const type = ROUTE_LABEL[str(c?.forward_type).toUpperCase()];
  const target = str(c?.forward_name) || str(c?.queue_name) || str(c?.campaign_name);
  if (type && target && !steps.some((s) => low(s) === low(target) || low(s).includes(low(target)))) steps.push(`${type}: ${target}`);
  return steps;
};

export interface Party {
  name: string;
  number: string;
}

/** The other side of the call from the company: the caller, or the number dialled. */
export const partyOfLive = (c: any, dir: LiveDir, nameOfExt: (e: string) => string): Party => {
  if (c?.call_type === 'conference') return { name: 'Conference', number: '' };
  const number = normExt(
    dir === 'out' ? c?.called_number || c?.to?.number : c?.caller_number || c?.caller_id_number || c?.ani || c?.from?.number,
  );
  const named = [c?.contact_name, dir === 'out' ? c?.to?.name : c?.from?.name]
    .map(str)
    .find((n) => n && n !== 'Unknown Contact');
  return { name: named || (dir !== 'in' || isShort(number) ? nameOfExt(number) : '') || '', number };
};

/* ---------- people ------------------------------------------------------ */

export interface PersonRef {
  uuid: string;
  name: string;
  ext: string;
  siteUuid: string;
  siteName: string;
  user: any;
}

/** The people in scope, from the user list Calls & presence reads, keyed by extension. */
export const usePeopleIndex = () => {
  const roster = useLivePeople();
  return useMemo(() => {
    const byExt = new Map<string, PersonRef>();
    const list: PersonRef[] = [];
    (roster.data?.rows || []).forEach((u: any) => {
      const ext = normExt(extensionOf(u) || u?.value);
      const ref: PersonRef = {
        uuid: str(u?.uuid || u?.user_uuid),
        name: nameOf(u),
        ext,
        siteUuid: str(u?.site_uuid || u?.site?.uuid),
        siteName: str(u?.site?.name || u?.site_name),
        user: u,
      };
      list.push(ref);
      if (ext && !byExt.has(ext)) byExt.set(ext, ref);
    });
    return { roster, list, byExt, nameOfExt: (e: string) => byExt.get(normExt(e))?.name || '' };
  }, [roster]);
};
export type PeopleIndex = ReturnType<typeof usePeopleIndex>;

/** The company person on the call: the agent the board names, else the extension side of the call. */
export const agentOfLive = (c: any, dir: LiveDir, people: PeopleIndex): { ext: string; person: PersonRef | null; name: string } => {
  const cands = [c?.agent_extension, c?.member_extension, c?.user_extension, dir === 'out' ? c?.caller_number : c?.called_number]
    .map(normExt)
    .filter(Boolean);
  const known = cands.find((e) => people.byExt.has(e));
  if (known) return { ext: known, person: people.byExt.get(known) || null, name: people.byExt.get(known)?.name || '' };
  const ext = cands.find(isShort) || '';
  return { ext, person: null, name: str(c?.agent_name) || '' };
};

/* ---------- the board ----------------------------------------------------- */

export interface LiveRow {
  id: string;
  call: any;
  state: LiveState;
  dir: LiveDir;
  party: Party;
  agent: { ext: string; person: PersonRef | null; name: string };
  route: string[];
  clock: number | null;
  wait: Wait;
  rec: boolean;
  queueId: string;
}

export const rowIdOf = (c: any, i: number) =>
  str(c?.call_uuid || c?.uuid || c?.b_leg_uuid || c?.sip_call_id || c?.conference_id) || `call-${i}`;

/** Every call in progress, with what each column needs, in the board's reading order. */
export const useLiveBoard = (people: PeopleIndex) => {
  const { liveCalls, eventLiveCallsData, campaignLiveCallsData } = useSocketEvents();
  const calls = useMemo(
    () => getMonitoringLiveCalls(liveCalls, eventLiveCallsData).filter(isActiveMonitoringCall),
    [liveCalls, eventLiveCallsData],
  );
  const rows = useMemo<LiveRow[]>(() => {
    const seen = new Set<string>();
    const out = calls.map((c: any, i: number) => {
      let id = rowIdOf(c, i);
      if (seen.has(id)) id = `${id}#${i}`;
      seen.add(id);
      const state = stateOf(c);
      const dir = dirOfLive(c);
      return {
        id,
        call: c,
        state,
        dir,
        party: partyOfLive(c, dir, people.nameOfExt),
        agent: agentOfLive(c, dir, people),
        route: routeOfLive(c),
        clock: clockOf(c, state),
        wait: waitOfLive(c, state),
        rec: isRecordingLive(c),
        queueId: str(c?.queue_uuid || c?.queue_id || (isQueueLive(c) ? c?.forward_value : '')),
      };
    });
    return out.sort(
      (a, b) => STATE_SORT.indexOf(a.state) - STATE_SORT.indexOf(b.state) || (a.clock ?? Infinity) - (b.clock ?? Infinity),
    );
  }, [calls, people]);
  /* The board has answered once (or the events have started) - before that
     the tiles shimmer instead of claiming nobody is on a call. */
  const answered = eventLiveCallsData !== null || campaignLiveCallsData !== null || calls.length > 0;
  return { calls, rows, answered };
};

/* ---------- queues and campaigns ---------------------------------------- */

export interface MonQueue {
  id: string;
  name: string;
  kind: 'queue' | 'campaign';
  members: any[];
  target: ServiceLevelTarget | null;
  info: string;
  /** Every id the row carries (a campaign has a Mongo _id and may have a uuid); calls may name either. */
  ids: string[];
}

const dedupeMembers = (members: any[]) =>
  Array.from(
    new Map(
      members.map((m: any, i: number) => [str(m?.user_uuid || m?.uuid || m?.extension || m?.value || m?.email) || `m-${i}`, m]),
    ).values(),
  );

const queueIdOf = (row: any) => str(queueKeyOf(row) || row?.uuid || row?.queue_uuid || row?._id || row?.id || row?.value);
const campaignIdOf = (row: any) => str(row?.uuid || row?.campaign_uuid || row?._id || row?.id || row?.value);

const toQueues = (rows: any[]): MonQueue[] => {
  const map = new Map<string, MonQueue>();
  rows.forEach((row: any) => {
    const id = queueIdOf(row);
    if (!id) return;
    const members = dedupeMembers(parseMembers(row?.members));
    const prev = map.get(id);
    if (prev) {
      if (!prev.members.length && members.length) prev.members = members;
      if (!prev.target && row?.settings) prev.target = serviceLevelTargetOf(row);
      return;
    }
    map.set(id, {
      id,
      name: str(row?.name || row?.label || row?.queueName) || 'Untitled queue',
      kind: 'queue',
      members,
      target: row?.settings ? serviceLevelTargetOf(row) : null,
      info: '',
      ids: [id],
    });
  });
  return [...map.values()];
};

/**
 * Queues. `listed`: the queue list Live › Queues reads (the strip and the
 * filters use it). `all`: those joined with the queues the viewer belongs to
 * or looks after (the older Queues monitor's list), asked for only once
 * By queue is opened.
 */
export const useMonitorQueues = (withInvolved: boolean) => {
  const list = useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    staleTime: 60 * 1000,
  });
  const involved = useQuery({
    queryKey: ['getCallQueueInvolvements', 'monitoring'],
    queryFn: () => getCallQueueInvolvements(),
    select: (res: any) => (res?.data?.data?.result ?? []) as any[],
    staleTime: 60 * 1000,
    enabled: withInvolved,
  });
  const listed = useMemo(() => toQueues(list.data || []), [list.data]);
  const all = useMemo(
    () => (withInvolved ? toQueues([...(list.data || []), ...(Array.isArray(involved.data) ? involved.data : [])]) : listed),
    [withInvolved, list.data, involved.data, listed],
  );
  return {
    listed,
    all,
    listPending: list.isPending,
    allPending: list.isPending || (withInvolved && involved.isPending),
  };
};

/** Campaigns: the running campaigns the older Campaign monitor listed. */
export const useMonitorCampaigns = (enabled: boolean, userUuid: string) => {
  const q = useQuery({
    queryKey: ['getRunningCampaignsList'],
    queryFn: () => getWorkableCampaigns(userUuid),
    select: (data: any) => (data?.data?.data?.result?.rows || []) as any[],
    enabled,
    staleTime: 60 * 1000,
  });
  const campaigns = useMemo<MonQueue[]>(
    () =>
      (q.data || [])
        .map((row: any) => ({
          id: campaignIdOf(row),
          name: str(row?.name || row?.campaignName || row?.label) || 'Untitled campaign',
          kind: 'campaign' as const,
          members: dedupeMembers(parseMembers(row?.members)),
          target: null,
          info: [str(row?.dialMethod || row?.dial_method), str(row?.campaignStatus || row?.status)]
            .filter(Boolean)
            .map((s) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' '))
            .join(' · '),
          ids: [row?.uuid, row?.campaign_uuid, row?._id, row?.id].map(str).filter(Boolean),
        }))
        .filter((c: MonQueue) => c.id),
    [q.data],
  );
  return { campaigns, pending: enabled && q.isPending };
};

/** Calls on the board that belong to a queue or campaign. */
export const callsFor = (rows: LiveRow[], q: MonQueue) =>
  rows.filter((r) => {
    const c = r.call;
    const typed = q.kind === 'queue' ? isQueueLive(c) : isCampaignLive(c);
    return typed && q.ids.some((id) => isMonitoringCallForForwardValue(c, id));
  });

/** Free members of a queue: the live queue feed's count when it has the queue, else members whose presence says available. */
export const useLiveQueueFeed = () => {
  const { liveQueueCalls } = useSocketEvents();
  return useMemo(() => {
    const byId = new Map<string, number>();
    const byName = new Map<string, number>();
    (Array.isArray(liveQueueCalls) ? liveQueueCalls : []).forEach((q: any) => {
      if (typeof q?.available_count !== 'number') return;
      if (q?.uuid) byId.set(str(q.uuid), q.available_count);
      if (q?.name) byName.set(low(q.name), q.available_count);
    });
    return { byId, byName };
  }, [liveQueueCalls]);
};
