/* Campaign › Reports / My results: where the figures come from.
 *
 * Every number on the page is read from an endpoint that already exists;
 * nothing is invented and nothing is derived twice.
 *
 *   campaign call log   /campaign/compliance/report - calls, answered by a
 *                       person, abandoned and talk time per campaign per day
 *                       over the window. Company-wide; it cannot be narrowed
 *                       to one agent.
 *   lead outcomes       /campaign/call/statistics filtered by disposition -
 *                       how many leads carry each outcome. The lead keeps the
 *                       LAST outcome only and has no date filter, so this is
 *                       "all time", and an outcome has no success flag.
 *   agent day           /call-queue/agent-day/summary and /preview - duty,
 *                       breaks, and per campaign: calls that connected to the
 *                       agent, talk time, wrap-up time. The server gives an
 *                       agent their own rows only, which is what makes
 *                       "My results" possible without showing anybody else.
 */

import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { getCampaignActivtyLogs, getCampaignComplianceReport, getDispositions } from '@/services/api';
import { todayIn } from '@/lib/company-time-zone';
import { csvCellText } from '@/lib/csv-download';

export type RangeKey = '1d' | '7d' | '30d';

export const RANGE_OPTIONS: Array<{ value: RangeKey; label: string }> = [
  { value: '1d', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];

export const ABANDON_CAP_PERCENT = 3;

export const rangeDates = (range: RangeKey, timeZone: string) => {
  const to = todayIn(timeZone);
  const back = range === '1d' ? 0 : range === '7d' ? 6 : 29;
  const from = back ? todayIn(timeZone, new Date(Date.now() - back * 86400000)) : to;
  return { from, to };
};

export const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

export const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/* "6h 10m" / "12m" for a span of time. */
export const spanText = (seconds: number) => {
  const total = Math.max(0, Math.round(num(seconds)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
};

/* ── campaign call log, per campaign ─────────────────────────────────── */

export type CampaignFigures = {
  campaignId: string;
  name: string;
  dialMethod: string | null;
  calls: number;
  answered: number;
  answeredLive: number;
  abandoned: number;
  talkSeconds: number;
};

export const useCampaignFigures = ({
  from,
  to,
  timeZone,
  enabled = true,
}: {
  from: string;
  to: string;
  timeZone: string;
  enabled?: boolean;
}) => {
  const query = useQuery({
    queryKey: ['campaignComplianceReport', from, to, undefined, timeZone],
    queryFn: () =>
      getCampaignComplianceReport({ from, to, timezone: timeZone, abandonCapPercent: ABANDON_CAP_PERCENT }),
    select: (res: any) => res?.data?.data?.result || null,
    enabled: enabled && Boolean(from && to && timeZone),
    staleTime: 60 * 1000,
  });

  const rows: CampaignFigures[] = useMemo(() => {
    const acc = new Map<string, CampaignFigures>();
    for (const r of (query.data?.byDay || []) as any[]) {
      const id = String(r?.campaignId || '');
      if (!id) continue;
      const cur = acc.get(id) || {
        campaignId: id,
        name: String(r?.campaignName || id),
        dialMethod: r?.dialMethod || null,
        calls: 0,
        answered: 0,
        answeredLive: 0,
        abandoned: 0,
        talkSeconds: 0,
      };
      cur.calls += num(r?.calls);
      cur.answered += num(r?.answered);
      cur.answeredLive += num(r?.answeredLive);
      cur.abandoned += num(r?.abandoned);
      cur.talkSeconds += num(r?.talkSeconds);
      acc.set(id, cur);
    }
    return Array.from(acc.values()).sort((a, b) => b.calls - a.calls);
  }, [query.data]);

  return { ...query, rows, totals: query.data?.totals || null };
};

/* ── outcomes, from the leads ────────────────────────────────────────── */

const MAX_OUTCOMES = 30;

export const useOutcomeMix = (enabled = true) => {
  const names = useQuery({
    queryKey: ['getDispositionsList'],
    queryFn: () => getDispositions({ page: 1, limit: 200 }),
    select: (data: any) => data?.data?.data?.result?.rows || [],
    enabled,
  });
  const list: string[] = useMemo(
    () =>
      Array.from(
        new Set(
          ((names.data || []) as any[])
            .map((row) => String(row?.disposition?.name || row?.name || '').trim())
            .filter(Boolean),
        ),
      ).slice(0, MAX_OUTCOMES),
    [names.data],
  );

  const counts = useQueries({
    queries: list.map((name) => ({
      queryKey: ['campaignDispositionCount', 'all', name],
      queryFn: () =>
        getCampaignActivtyLogs({ page: 1, limit: 1, filters: [{ key: 'disposition_uuid', value: name }] }),
      select: (response: any) => num(response?.data?.data?.result?.total),
      enabled,
      staleTime: 60 * 1000,
      refetchOnWindowFocus: false,
    })),
  });

  return useMemo(() => {
    const rows = list
      .map((name, i) => ({ name, count: num(counts[i]?.data) }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count);
    const total = rows.reduce((sum, r) => sum + r.count, 0);
    return {
      isLoading: names.isPending || counts.some((c) => c.isPending),
      isError: names.isError,
      rows,
      total,
      configured: list.length,
    };
  }, [list, counts, names.isPending, names.isError]);
};

/* ── agent day: per person, and per person per campaign ──────────────── */

export type PersonFigures = {
  user_uuid: string;
  row: any;
  onDuty: number;
  breaks: number;
  reached: number;
  talk: number;
  wrapup: number;
};

export const byPerson = (summaryRows: any[], previewRows: any[]): PersonFigures[] => {
  const acc = new Map<string, PersonFigures>();
  const get = (row: any) => {
    const id = String(row?.user_uuid || row?.extension || '');
    const cur = acc.get(id) || { user_uuid: id, row, onDuty: 0, breaks: 0, reached: 0, talk: 0, wrapup: 0 };
    acc.set(id, cur);
    return cur;
  };
  summaryRows.forEach((row) => {
    const cur = get(row);
    cur.onDuty += num(row?.on_duty_s);
    cur.breaks += num(row?.break_s);
  });
  previewRows.forEach((row) => {
    const cur = get(row);
    cur.reached += num(row?.connected_calls);
    cur.talk += num(row?.talk_seconds);
    cur.wrapup += num(row?.wrapup_seconds);
  });
  return Array.from(acc.values())
    .filter((p) => p.user_uuid && (p.onDuty || p.breaks || p.reached || p.talk || p.wrapup))
    .sort((a, b) => b.reached - a.reached || b.onDuty - a.onDuty);
};

export type MyCampaignFigures = {
  campaignId: string;
  name: string;
  reached: number;
  talk: number;
  wrapup: number;
  previewed: number;
};

export const byCampaign = (previewRows: any[]): MyCampaignFigures[] => {
  const acc = new Map<string, MyCampaignFigures>();
  previewRows.forEach((row) => {
    const id = String(row?.campaign_id || '');
    if (!id) return;
    const cur = acc.get(id) || {
      campaignId: id,
      name: String(row?.campaign_name || id),
      reached: 0,
      talk: 0,
      wrapup: 0,
      previewed: 0,
    };
    cur.reached += num(row?.connected_calls);
    cur.talk += num(row?.talk_seconds);
    cur.wrapup += num(row?.wrapup_seconds);
    cur.previewed += num(row?.leads_previewed);
    acc.set(id, cur);
  });
  return Array.from(acc.values()).sort((a, b) => b.reached - a.reached);
};

/* ── CSV of the table on screen ──────────────────────────────────────── */

export const downloadCsv = (fileName: string, head: string[], rows: Array<Array<string | number>>) => {
  /* Each cell through the spreadsheet guard (lib/csv-download.ts): a
     campaign's or an agent's name is typed by a person. A count stays a number. */
  const text = [head, ...rows].map((line) => line.map((cell) => csvCellText(cell)).join(',')).join('\n');
  const blob = new Blob([text], { type: 'text/csv' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(link.href);
};
