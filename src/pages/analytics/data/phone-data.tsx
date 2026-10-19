import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { Ic } from '@/components/mcm/icons';
import { useUser } from '@/hooks/use-user';
import { CDR_LIMIT, useCallStats } from '@/hooks/use-call-stats';
import type { ReportContext, ReportTable } from '@/pages/performance/reports/builders';
import type { RangeBody } from '@/services/api/analytics-api';
import { useAnalyticsCapabilities } from '../capabilities';
import { keepFiguresOf, serverReportQuery } from '../speed';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, SkelBlock } from '../kit/ui';

/* What the Business Phone report pages share: asking the server's report when
   it exists, otherwise counting from today's sources and saying so. */

/** The server report behind a page, asked for only when the server has it. */
export const useServerReport = <T,>(
  capability: string,
  fetcher: (body: RangeBody) => Promise<any>,
  extra: Partial<RangeBody> = {},
) => {
  const caps = useAnalyticsCapabilities();
  const range = useAnalyticsRange();
  const on = caps.has(capability);
  const body: RangeBody = { ...range.body, interval: range.interval, ...extra };
  const query = useQuery({
    ...serverReportQuery<T>(capability, fetcher, body),
    enabled: on,
    /* New dates: the last dates' figures stay up (dimmed by the layout) until the new ones arrive. */
    placeholderData: keepFiguresOf((key) => key[1] === capability),
  });
  return { on, ready: caps.ready, data: (on ? query.data : undefined) as T | undefined, isPending: on && query.isPending, isError: query.isError };
};


/** The latest calls in the range (the call log, capped), with the exact server totals beside them. */
export const useCallSample = (enabled = true) => {
  const range = useAnalyticsRange();
  /* Off: nothing is asked (useCallStats asks only for a range). */
  const stats = useCallStats(enabled ? range.value : (null as any));
  const num = (v: unknown) => Number(v) || 0;
  const cs = stats.callStats || {};
  return {
    isPending: stats.isPending,
    rows: stats.rows as any[],
    shown: stats.rows.length,
    total: stats.totalCount || stats.totalCalls,
    sampled: stats.isQueueBreakdownSampled,
    limit: CDR_LIMIT,
    totals: {
      calls: num(cs.total_calls),
      in: num(cs.inbound_calls),
      out: num(cs.outbound_calls),
      missed: num(cs.missed_calls),
      voicemail: num(cs.voicemail),
      charge: num(cs.total_charge),
      seconds: num(cs.total_duration),
    },
  };
};

/** The signed-in person: the only link from a call row to a person is the extension. */
export const useMe = () => {
  const { user } = useUser() as any;
  const info = user?.user_info || {};
  return {
    uuid: String(info.uuid || ''),
    extension: String(info.extension || ''),
    name: `${info.first_name || ''} ${info.last_name || ''}`.trim(),
  };
};

export const chargeOf = (row: any) => Number(row?.chargeTotal) || Number(row?.charge) || 0;
export const dayOf = (stamp: unknown) => {
  const m = moment(stamp as any);
  return m.isValid() ? m.format('YYYY-MM-DD') : '';
};
export const dayLabel = (day: string) => moment(day, 'YYYY-MM-DD').format('D MMM');

/** Every day from the start to the end of the range, so a quiet day shows as zero rather than vanishing. */
export const daysIn = (from: string, to: string): string[] => {
  const out: string[] = [];
  const end = moment(String(to).slice(0, 10), 'YYYY-MM-DD');
  const cur = moment(String(from).slice(0, 10), 'YYYY-MM-DD');
  if (!cur.isValid() || !end.isValid()) return out;
  while (!cur.isAfter(end) && out.length < 400) {
    out.push(cur.format('YYYY-MM-DD'));
    cur.add(1, 'day');
  }
  return out;
};

/** A builder context made of call rows alone; the report builders read only `rows`. */
export const ctxOf = (rows: any[], isSampled: boolean): ReportContext => ({
  rows,
  isSampled,
  agentStatsRows: [],
  agentDayRows: [],
  campaigns: [],
  aiResult: null,
  smsRows: [],
  contactLists: [],
});

/** The one note that goes beside a figure counted from a capped list. */
export const SampleOf = ({ shown, total, what = 'calls' }: { shown: number; total?: number | null; what?: string }) => (
  <span className="ab-sample">
    <Ic n="alert" size={11} />
    Counted from the latest {shown.toLocaleString('en-GB')}
    {total && total > shown ? ` of ${total.toLocaleString('en-GB')}` : ''} {what} in this range
  </span>
);

const looksNumeric = (v: string | number) => typeof v === 'number' || /^[\d.,:%$\s-]+[hm]?$/.test(String(v));

/** A report builder's table, drawn in the Analytics table style. */
export const ReportTableView = ({ table, extraCol }: { table: ReportTable; extraCol?: { head: string; values: Record<string, string> } }) => {
  if (!table.rows.length) return null;
  return (
    <>
      <div className="ab-tw">
        <table className="ab-table">
          <thead>
            <tr>
              {table.head.map((h, i) => (
                <th key={h} className={i > 0 && looksNumeric(table.rows[0]?.[i] ?? '') ? 'n' : ''}>
                  {h}
                </th>
              ))}
              {extraCol ? <th className="n">{extraCol.head}</th> : null}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td key={ci} className={ci > 0 && looksNumeric(c) ? 'n' : ''}>
                    {ci === 0 ? <b>{c}</b> : c}
                  </td>
                ))}
                {extraCol ? <td className="n">{extraCol.values[String(r[0])] ?? '0.00'}</td> : null}
              </tr>
            ))}
          </tbody>
          {table.total ? (
            <tfoot>
              <tr>
                {table.total.map((c, ci) => (
                  <td key={ci} className={ci > 0 && looksNumeric(c) ? 'n' : ''}>
                    {c}
                  </td>
                ))}
                {extraCol ? <td /> : null}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {table.note ? <p className="ab-small ab-muted" style={{ padding: '10px 14px', margin: 0 }}>{table.note}</p> : null}
    </>
  );
};

/** A report still on its way: shimmer lines (read out as the label), not the word on screen. */
export const LoadingNote = ({ children = 'Loading…' }: { children?: ReactNode }) =>
  typeof children === 'string' ? <SkelBlock label={children} /> : <div className="ab-empty-note">{children}</div>;

export const ReportFailed = () => (
  <EmptyState title="Could not load this report">Try again in a moment.</EmptyState>
);

/** Names for people the server report returns by id. */
export const usePeopleNames = (users: any[]) =>
  useMemo(() => {
    const byUuid: Record<string, string> = {};
    const byExt: Record<string, string> = {};
    users.forEach((u: any) => {
      const name = `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || '';
      if (u?.uuid) byUuid[u.uuid] = name;
      if (u?.extension) byExt[String(u.extension)] = name;
    });
    return { byUuid, byExt };
  }, [users]);
