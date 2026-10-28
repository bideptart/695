import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { callReportAgentListQuiet } from '@/services/api';
import { AGENT_STATS_REFRESH_MS } from '@/hooks/use-live-contact-centre';
import { analyticsDates } from '../kit/range';
import { type PeopleIndex } from './monitor-model';

/*
 * Monitoring › By agent: each person's figures for today, from the agents
 * report Live › Agents now reads (POST /api/tenant/report/agents, one row per
 * extension asked for). Only the extensions of the people in the viewer's
 * scope are asked for, and the report is asked again every 30 seconds - the
 * same pace as Agents now, because the server runs one query per extension.
 * The live part (status, the call in progress) comes from the socket, not
 * from here.
 */

export interface AgentDay {
  /** Every call the person took part in today. */
  total: number;
  inbound: number;
  /** Inbound calls they answered. */
  inboundAnswered: number;
  /** Inbound calls that reached them and were not answered. */
  missed: number;
  outbound: number;
  /** Calls connected (either way). */
  answered: number;
  talkSec: number;
  /** Talk time per connected call, in seconds; null with none. */
  avgSec: number | null;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

export const dayOf = (row: any): AgentDay => {
  const s = row?.stats && typeof row.stats === 'object' ? row.stats : row || {};
  const inbound = num(s.incoming_calls);
  const inboundAnswered = num(s.incoming_answered_calls);
  const answered = num(s.answered_calls);
  const talkSec =
    s.time_on_calls_raw !== undefined ? num(s.time_on_calls_raw) : num(s.time_on_calls_minutes) * 60 + num(s.time_on_calls_seconds);
  return {
    total: num(s.total_calls) || inbound + num(s.outgoing_calls),
    inbound,
    inboundAnswered,
    missed: Math.max(0, inbound - inboundAnswered),
    outbound: num(s.outgoing_calls),
    answered,
    talkSec,
    avgSec: answered ? talkSec / answered : null,
  };
};

export const EMPTY_DAY: AgentDay = { total: 0, inbound: 0, inboundAnswered: 0, missed: 0, outbound: 0, answered: 0, talkSec: 0, avgSec: null };

export const useAgentDay = (people: PeopleIndex) => {
  const extensions = useMemo(
    () => Array.from(new Set(people.list.map((p) => p.ext).filter(Boolean))).sort(),
    [people.list],
  );
  const today = analyticsDates('Today');
  const q = useQuery({
    queryKey: ['monitorAgentDay', today.from, extensions],
    /* The report refuses a body without extensions (422), so nothing is asked until there are some. */
    enabled: extensions.length > 0,
    queryFn: () =>
      callReportAgentListQuiet({ page: 1, limit: 500, timezone: today.timezone, filter_date: today, extensions }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: AGENT_STATS_REFRESH_MS,
    staleTime: AGENT_STATS_REFRESH_MS - 5000,
    retry: false,
  });
  const byExt = useMemo(() => {
    const m = new Map<string, AgentDay>();
    (q.data || []).forEach((row: any) => {
      const ext = String(row?.extension ?? '').trim();
      if (ext) m.set(ext, dayOf(row));
    });
    return m;
  }, [q.data]);
  return {
    byExt,
    /* A first answer is on its way. */
    pending: extensions.length > 0 && q.isPending,
    failed: q.isError && !q.data,
    updatedAt: q.dataUpdatedAt || null,
  };
};

export type AgentDayIndex = ReturnType<typeof useAgentDay>;
