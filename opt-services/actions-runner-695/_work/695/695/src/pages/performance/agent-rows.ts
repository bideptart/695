import {
  getMonitoringCallTimestamp,
  isMonitoringCallForMember,
} from '@/pages/monitoring/live-call-helpers';
/**
 * Only the fields the agent derivation actually reads. Performance ▸ Agents
 * passes a membership-shaped queue and Home passes a full row; both satisfy
 * this, so neither caller has to widen its own data to fit.
 */
type QueueLike = { uuid?: string; name?: string; memberKeys: string[] };

/**
 * One derivation of an agent's live row, shared by Performance ▸ Agents and the
 * Home overview — the companion to `queue-rows.ts`.
 *
 * Presence, live-call state and today's handled/AHT figures are all decided
 * here, so the floor view on Home and the detail on Performance can never
 * disagree about whether someone is on a call.
 */

const RINGING_STATUSES = [
  'ringing',
  'connecting',
  'members-offered',
  'start',
  'started',
  'waiting',
];

export const normalizePresenceStatus = (status?: string) => {
  const normalized = String(status || '')
    .trim()
    .toLowerCase();
  if (normalized === 'busy') return 'Busy';
  if (['dnd', 'do_not_disturb', 'do-not-disturb'].includes(normalized)) return 'Do Not Disturb';
  /* Presence also says away and holiday (online, not taking calls): those were read as Available. */
  if (normalized === 'away' || normalized === 'holiday') return 'Away';
  return 'Available';
};

export const getAgentLiveState = (
  extension: string | undefined,
  usersOnlineStatus: any[],
  activeQueueCalls: any[],
) => {
  if (!extension) return { status: 'Offline', call: null as any };

  const liveCall = activeQueueCalls?.find((call) => isMonitoringCallForMember(call, extension));
  if (liveCall) {
    const callStatus = String(liveCall?.status || '').toLowerCase();
    if (callStatus === 'on_hold' || callStatus === 'hold')
      return { status: 'On Hold', call: liveCall };
    if (RINGING_STATUSES.includes(callStatus)) return { status: 'Ringing', call: liveCall };
    return { status: 'On Call', call: liveCall };
  }

  const presence = usersOnlineStatus?.find((u: any) => String(u?.userId) === String(extension));
  if (presence?.online) return { status: normalizePresenceStatus(presence?.status), call: null };
  return { status: 'Offline', call: null };
};

/* The live call row names the parties caller_number / called_number; the
   other names are kept for older feeds. On an outgoing call the other party
   is the number dialled. */
export const getCallerId = (call: any) =>
  (String(call?.direction || '').toLowerCase() === 'outbound' ? call?.called_number : call?.caller_number) ||
  call?.caller_id_number ||
  call?.ani ||
  call?.from_number ||
  call?.destination_number ||
  '—';

/** Every state an agent row can report, in the order a floor is read. */
export const AGENT_STATES = [
  'On Call',
  'Ringing',
  'On Hold',
  'Available',
  'Busy',
  'Do Not Disturb',
  'Away',
  'Offline',
] as const;

export type AgentState = (typeof AGENT_STATES)[number];

/** The pill styling for each state, shared by every screen that renders one —
    a status shown with its own local copy of this map is exactly how a Busy
    or Do Not Disturb agent used to read as plain "Available" on one screen
    and correctly on another. */
export const AGENT_STATUS_STYLES: Record<AgentState, string> = {
  'On Call': 'state busy',
  Ringing: 'state acw',
  'On Hold': 'state hold',
  Available: 'state q',
  Busy: 'state acw',
  'Do Not Disturb': 'state nr',
  Away: 'state away',
  Offline: 'state away',
};

export type LiveAgentRow = {
  name: string;
  extension: string | undefined;
  image?: string;
  status: string;
  callStart: number | null;
  queueOrCampaign: string;
  callerId: string;
  isOnCall: boolean;
  uuid: string;
  user_uuid: string;
  handledToday: number;
  aht: number | null;
  queuesCount: number;
  incomingCalls: number;
  outgoingCalls: number;
  timeOnCallsMinutes: number;
  isOnline: boolean;
};

type BuildInput = {
  agentRows: any[];
  queues: QueueLike[];
  usersOnlineStatus: any[];
  activeQueueCalls: any[];
};

export const buildAgentRows = ({
  agentRows,
  queues,
  usersOnlineStatus,
  activeQueueCalls,
}: BuildInput): LiveAgentRow[] =>
  agentRows.map((agent: any) => {
    const extension = agent?.extension;
    const stats = agent?.stats || {};
    const answeredToday = typeof stats.answered_calls === 'number' ? stats.answered_calls : 0;
    /* Minutes, from the report's seconds (`time_on_calls_raw`) when present:
       the whole-minute figure is floored and rounds every AHT down. */
    const timeOnCalls =
      typeof stats.time_on_calls_raw === 'number'
        ? stats.time_on_calls_raw / 60
        : typeof stats.time_on_calls_minutes === 'number'
          ? stats.time_on_calls_minutes
          : 0;
    const aht = answeredToday ? timeOnCalls / answeredToday : null;
    const matchKeys = [agent?.uuid, agent?.user_uuid, extension]
      .filter(Boolean)
      .map((value) => String(value));
    const queuesCount = queues.filter((queue) =>
      queue.memberKeys.some((key) => matchKeys.includes(key)),
    ).length;
    const liveState = getAgentLiveState(extension, usersOnlineStatus, activeQueueCalls);
    const liveCall = liveState.call;
    const forwardValue = String(
      liveCall?.queue_uuid || liveCall?.forward_value || liveCall?.campaign_uuid || '',
    );
    const matchedQueue = forwardValue ? queues.find((q) => q.uuid === forwardValue) : null;

    return {
      /* The person's id travels with the row: the Duty and Today cells look
         their duty and day up by it. Without it every agent read "Not on a
         queue" whatever their queues said. */
      uuid: String(agent?.uuid || agent?.user_uuid || ''),
      user_uuid: String(agent?.user_uuid || agent?.uuid || ''),
      name: `${agent?.first_name || ''} ${agent?.last_name || ''}`.trim() || 'Unknown',
      extension,
      image: agent?.profile || agent?.image,
      status: liveState.status,
      callStart: liveCall ? getMonitoringCallTimestamp(liveCall) : null,
      queueOrCampaign: matchedQueue?.name || '--',
      callerId: liveCall ? getCallerId(liveCall) : '--',
      isOnCall: Boolean(liveCall),
      handledToday: answeredToday,
      aht,
      queuesCount,
      incomingCalls: typeof stats.incoming_calls === 'number' ? stats.incoming_calls : 0,
      outgoingCalls: typeof stats.outgoing_calls === 'number' ? stats.outgoing_calls : 0,
      timeOnCallsMinutes: timeOnCalls,
      isOnline:
        usersOnlineStatus?.some((u: any) => String(u?.userId) === String(extension) && u?.online) ??
        false,
    };
  });

export default buildAgentRows;
