import type { McmIconName } from '@/components/mcm/icons';
import { isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import { formatSecsToClock } from '@/pages/performance/format';
import type { LiveQueue } from '@/hooks/use-live-contact-centre';
import { SERVICE_LEVEL_DEFAULTS } from '@/lib/queue-service-target';

/**
 * "Needs you now" — the artifact's Home opens with a ranked list of things
 * that are wrong right now, not a wall of charts. The artifact filled it with
 * scripted examples; these are the same four shapes derived from live data.
 *
 * Rules:
 *   - only facts the platform actually reports; nothing inferred or invented
 *   - critical before warning, and within a tier the worst number first
 *   - every item carries somewhere to go, so the list is a work queue
 */

export type AttentionLevel = 'crit' | 'warn';

export type AttentionItem = {
  id: string;
  level: AttentionLevel;
  icon: McmIconName;
  title: string;
  detail: string;
  action: { label: string; to: string; primary?: boolean };
};

/* Each queue is judged against its OWN target, from its settings - the same
   one the Service level tile uses. A fixed 80% here meant a queue that asked
   for 90% and ran at 85% was red on the tile and "all clear" in this list.
   The platform default stands in only for a queue that set no target. */
const targetPercentOf = (queue: LiveQueue) =>
  queue.target?.percent ?? SERVICE_LEVEL_DEFAULTS.percent;

/* How long a caller may wait before it is worth a supervisor's attention: the
   strictest answer-time goal any queue has set, else the platform default.
   It was a flat 120 s whatever the queues asked for. */
export const waitGoalSecs = (queues: LiveQueue[]) => {
  const seconds = queues
    .map((queue) => queue.target?.seconds)
    .filter((value): value is number => typeof value === 'number' && value > 0);
  return seconds.length ? Math.min(...seconds) : SERVICE_LEVEL_DEFAULTS.seconds;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const buildAttentionItems = ({
  queues,
  activeQueueCalls,
  waitingCalls,
  longestWaitSecs,
  liveSlaByName,
  usersOnlineStatus,
  onlineAgentsCount,
}: {
  queues: LiveQueue[];
  activeQueueCalls: any[];
  waitingCalls: any[];
  longestWaitSecs: number;
  liveSlaByName: Record<string, number>;
  usersOnlineStatus: any[];
  onlineAgentsCount: number;
}): AttentionItem[] => {
  const items: AttentionItem[] = [];

  // 1. Queues under the service-level target, worst first.
  const breaching = queues
    .map((queue) => ({
      queue,
      sla: liveSlaByName[String(queue.name || '').toLowerCase()],
      target: targetPercentOf(queue),
    }))
    .filter(
      (entry): entry is { queue: LiveQueue; sla: number; target: number } =>
        typeof entry.sla === 'number' && entry.sla < entry.target,
    )
    .sort((a, b) => a.sla - a.target - (b.sla - b.target));

  breaching.forEach(({ queue, sla, target }) => {
    const queueCalls = activeQueueCalls.filter((call: any) =>
      isMonitoringCallForForwardValue(call, queue.uuid),
    );
    const queueWaiting = queueCalls.filter((call: any) => call?.status === 'waiting').length;
    items.push({
      id: `sla-${queue.uuid}`,
      level: sla < target / 2 ? 'crit' : 'warn',
      icon: 'trend',
      title: `${queue.name} is below its service level goal`,
      detail: `${Math.round(sla)}% answered in time against a ${target}% goal, with ${plural(
        queueWaiting,
        'call',
      )} waiting and ${plural(queue.membersCount, 'agent')} assigned.`,
      action: { label: 'Open queues', to: '/analytics/contact-centre/queues' },
    });
  });

  // 2. Somebody has been holding longer than the answer-time goal.
  const waitGoal = waitGoalSecs(queues);
  if (longestWaitSecs > waitGoal) {
    items.push({
      id: 'longest-wait',
      /* Past the goal is worth a look; past twice the goal is urgent. With
         the goal now the queue's own (often 20 s) rather than a flat 120 s,
         one tier would have made every short wait an emergency. */
      level: longestWaitSecs > waitGoal * 2 ? 'crit' : 'warn',
      icon: 'clock',
      title: `Someone has been waiting ${formatSecsToClock(longestWaitSecs)}`,
      detail: `${plural(waitingCalls.length, 'caller')} in queue right now. The longest is past the ${waitGoal} s answer goal.`,
      action: { label: 'Watch live', to: '/analytics/contact-centre/queues-live', primary: true },
    });
  }

  // 3. Calls are queueing with nobody logged in to take them.
  if (waitingCalls.length > 0 && onlineAgentsCount === 0) {
    items.push({
      id: 'no-agents',
      level: 'crit',
      icon: 'user',
      title: 'Calls are queueing with no agents online',
      detail: `${plural(waitingCalls.length, 'caller')} waiting and nobody logged in to answer.`,
      action: { label: 'Open call', to: '/phone', primary: true },
    });
  }

  // 4. Agents online but marked unavailable while a queue is backing up.
  const unavailable = usersOnlineStatus.filter((user: any) => {
    const status = String(user?.status || '').toLowerCase();
    return user?.online && ['dnd', 'do_not_disturb', 'do-not-disturb', 'busy'].includes(status);
  }).length;

  if (waitingCalls.length > 0 && unavailable > 0) {
    items.push({
      id: 'unavailable-agents',
      level: 'warn',
      icon: 'user',
      title: `${plural(unavailable, 'agent')} online but unavailable`,
      detail: `Set to busy or do-not-disturb while ${plural(
        waitingCalls.length,
        'caller',
      )} ${waitingCalls.length === 1 ? 'is' : 'are'} waiting.`,
      action: { label: 'Check', to: '/analytics/contact-centre/agents-live' },
    });
  }

  const rank: Record<AttentionLevel, number> = { crit: 0, warn: 1 };
  return items.sort((a, b) => rank[a.level] - rank[b.level]);
};
