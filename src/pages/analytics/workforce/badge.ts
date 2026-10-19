import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AGENT_DUTY_QUERY_KEY } from '@/hooks/use-agent-duty';
import { rtaRowOf, type ScheduleRowLike } from '@/lib/workforce-analytics';
import { listAgentDuty } from '@/services/api';
import { useWfClock, useWfCodes, useWfSchedules } from './data';

/**
 * The sidebar's count beside Real-time adherence: people whose duty state is
 * not the one today's published schedule expects. It reads the duty list
 * under the header chip's own cache key (no poller of its own: it follows
 * whatever the header refreshes) and today's schedules once a minute.
 */
export const useWfOutCount = (enabled: boolean): number => {
  const clock = useWfClock(60000);
  const codes = useWfCodes();
  const schedules = useWfSchedules(clock.today, clock.today, { enabled, refetchMs: enabled ? 60000 : undefined });
  const duty = useQuery({
    queryKey: AGENT_DUTY_QUERY_KEY,
    queryFn: () => listAgentDuty({}),
    staleTime: 30 * 1000,
    enabled,
  });
  return useMemo(() => {
    if (!enabled) return 0;
    const rows: any[] = (duty.data as any)?.data?.data?.rows || [];
    const byUser = new Map(rows.map((r) => [String(r?.user_uuid), r]));
    return (schedules.data || []).filter((s: ScheduleRowLike) => {
      if (s.date !== clock.today) return false;
      const r = rtaRowOf({ user_uuid: s.user_uuid, schedule: s, duty: byUser.get(s.user_uuid), categories: codes.categories, nowMin: clock.nowMin, nowMs: clock.nowMs });
      return r.judged && !r.ok;
    }).length;
  }, [enabled, duty.data, schedules.data, codes.categories, clock]);
};
