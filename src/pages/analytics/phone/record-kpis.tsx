import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import moment from 'moment';
import { callList, getFaxLedger, getSmsLogList } from '@/services/api';
import { defaultLedgerFilters, ledgerBody, readLedger, type LedgerRow } from '@/lib/fax-ledger';
import { dropdownCallInitialVal } from '@/components/custom/date-dropdown/constant';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForMember,
} from '@/pages/monitoring/live-call-helpers';
import type { ReportRange } from '@/pages/reports/report-range';
import { fmtN, hhmm } from '../kit/format';
import { Kpis, type KpiProps } from '../kit/ui';
import { SampleOf } from '../data/phone-data';
import { smsDateFilter, smsDirection, smsFailed } from '../data/sms-figures';
import { useScopedPeople } from '../reach';
import { withRange } from './history-link';
import { liveRefreshFor } from '../speed';
import './kpi.css';

/* The KPI rows drawn above the Business Phone record screens (Call history,
   SMS log, Fax log, Activity timeline) and above Calls & presence. Every
   figure comes from a source the screen under it already reads, for the same
   dates the screen shows: the screen tells the page its dates through
   ReportRangeSink. Where a figure is counted from a capped list rather than
   by the server, the row says so. */

const LOADING = 'Loading';

/** The dates a record screen opens on, until it says otherwise. */
export const defaultReportRange = (): ReportRange => ({ ...dropdownCallInitialVal.value });

/** A range held by the page, set by the screen below it. Repeats of the same dates are ignored. */
export const useReportRangeState = (initial: () => ReportRange = defaultReportRange) => {
  const [range, setRange] = useState<ReportRange>(initial);
  const take = useMemo(
    () => (next: ReportRange) =>
      setRange((held) =>
        held.from === next.from && held.to === next.to && held.timezone === next.timezone ? held : next,
      ),
    [],
  );
  return [range, take, setRange] as const;
};

const Row = ({ items, note }: { items: KpiProps[]; note?: ReactNode }) => (
  <div className="ab-rk">
    <Kpis items={items} />
    {note ? <p className="ab-small ab-rk-note">{note}</p> : null}
  </div>
);

/* ---------- Call history ------------------------------------------------- */

/**
 * The call list's own totals for a range: the same request and cache entry
 * Call history makes for its count cards, so the page never asks twice.
 */
export const useCallHistoryStats = (range: ReportRange) =>
  useQuery({
    queryKey: ['callHistoryStats', range.from, range.to],
    queryFn: () =>
      callList({
        page: 1,
        limit: 1,
        filter_date: { from: range.from, to: range.to, timezone: range.timezone },
      }),
    select: (res: any) => res?.data?.data?.result?.call_stats || null,
    enabled: Boolean(range.from && range.to),
    ...liveRefreshFor(range.from, range.to),
  });

const num = (v: unknown) => Number(v) || 0;

export const HistoryKpis = ({ stats, isPending, isError }: { stats: any; isPending: boolean; isError: boolean }) => {
  const show = (v: unknown) => (isPending ? LOADING : isError ? 'Not available' : fmtN(num(v)));
  /* A tile opens its tab on the dates shown (Call history opens on Last 7 Days). */
  const { search } = useLocation();
  const tabTo = (tab: string) => withRange(`/analytics/phone/history?tab=${tab}`, search, '7d');
  return (
    <Row
      items={[
        { label: 'Calls', icon: 'phone', value: show(stats?.total_calls), sub: 'every direction' },
        /* inbound_calls counts answered incoming calls only (missed and voicemail have their own tiles),
           so the label says so; the Received tab lists every incoming call. */
        { label: 'Answered incoming', icon: 'arrow-in', value: show(stats?.inbound_calls), sub: 'missed and voicemail not included', to: tabTo('in') },
        { label: 'Outgoing', icon: 'arrow-out', value: show(stats?.outbound_calls), to: tabTo('out') },
        {
          label: 'Missed',
          icon: 'miss',
          value: show(stats?.missed_calls),
          sub: 'nobody answered',
          tone: num(stats?.missed_calls) ? 'warn' : '',
          to: tabTo('missed'),
        },
        { label: 'Voicemails', icon: 'vm', value: show(stats?.voicemail), to: tabTo('voicemail') },
        { label: 'Talk time', icon: 'clock', value: isPending ? LOADING : isError ? 'Not available' : hhmm(num(stats?.total_duration)) },
      ]}
    />
  );
};

/* ---------- SMS log ------------------------------------------------------ */

const SMS_LIMIT = 1000;

/** The texts in a range, at most a thousand, with the server's own total beside them. */
const useSmsLogSample = (range: ReportRange) =>
  useQuery({
    queryKey: ['analyticsPhoneSms', range.from, range.to],
    queryFn: () =>
      getSmsLogList({
        page: 1,
        limit: SMS_LIMIT,
        filter_date: { from: range.from, to: range.to, timezone: range.timezone },
        filter: smsDateFilter(range.from, range.to),
      }),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return {
        rows: (Array.isArray(result.rows) ? result.rows : []) as any[],
        total: Number(result.totalItems ?? result.total ?? 0) || 0,
      };
    },
    enabled: Boolean(range.from && range.to),
    staleTime: 60 * 1000,
  });

export const SmsKpis = ({ range }: { range: ReportRange }) => {
  const { data, isPending, isError } = useSmsLogSample(range);
  const counts = useMemo(() => {
    const rows = data?.rows || [];
    let sent = 0;
    let failed = 0;
    let cost = 0;
    let costed = false;
    rows.forEach((r) => {
      if (smsDirection(r) === 'out') sent += 1;
      if (smsFailed(r)) failed += 1;
      const c = Number(r?.messageCost);
      if (r?.messageCost !== undefined && r?.messageCost !== null && Number.isFinite(c)) {
        cost += c;
        costed = true;
      }
    });
    return { sent, recv: rows.length - sent, failed, cost, costed };
  }, [data]);
  const show = (v: number) => (isPending ? LOADING : isError ? 'Not available' : fmtN(v));
  const sampled = (data?.total || 0) > (data?.rows.length || 0);
  return (
    <Row
      items={[
        { label: 'Messages', icon: 'chat', value: isPending ? LOADING : isError ? 'Not available' : fmtN(data?.total || data?.rows.length || 0), sub: 'sent and received' },
        { label: 'Sent', icon: 'arrow-out', value: show(counts.sent) },
        { label: 'Received', icon: 'arrow-in', value: show(counts.recv) },
        {
          label: 'Failed',
          icon: 'alert',
          value: show(counts.failed),
          sub: 'not delivered',
          tone: counts.failed ? 'warn' : '',
        },
        /* Always shown: with nothing charged it reads 0.00, and when the messages carry no charge at all it says so. */
        {
          label: 'Cost',
          icon: 'trend' as const,
          value: isPending ? LOADING : isError ? 'Not available' : counts.costed ? counts.cost.toFixed(2) : (data?.rows.length || 0) ? 'Not measured' : '0.00',
          sub: counts.costed ? 'as each message was charged' : (data?.rows.length || 0) ? 'the messages carry no charge' : 'nothing charged in these dates',
        },
      ]}
      note={sampled && data ? <SampleOf shown={data.rows.length} total={data.total} what="text messages" /> : undefined}
    />
  );
};

/* ---------- Fax log ------------------------------------------------------ */

const FAX_PAGE = 200;
const FAX_MAX_PAGES = 5;

/** The fax ledger for a range, a few pages at most, as Messages & fax reads it. */
const useFaxLedgerSample = (range: ReportRange) =>
  useQuery({
    queryKey: ['analyticsPhoneFax', range.from, range.to],
    enabled: Boolean(range.from && range.to),
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const filters = {
        ...defaultLedgerFilters(),
        from: String(range.from).slice(0, 10),
        to: String(range.to).slice(0, 10),
      };
      const rows: LedgerRow[] = [];
      let total: number | null = null;
      for (let page = 1; page <= FAX_MAX_PAGES; page += 1) {
        const ledger = readLedger(await getFaxLedger(ledgerBody(filters, page, FAX_PAGE)));
        if (!ledger) throw new Error('fax ledger unreadable');
        total = ledger.total;
        rows.push(...ledger.rows);
        if (ledger.rows.length < FAX_PAGE || (total !== null && rows.length >= total)) break;
      }
      return { rows, total };
    },
  });

/** The fax log opens on this month, in UTC days, as the ledger does. */
export const defaultFaxRange = (): ReportRange => {
  const { from, to } = defaultLedgerFilters();
  return { from, to };
};

export const FaxKpis = ({ range }: { range: ReportRange }) => {
  const { data, isPending, isError } = useFaxLedgerSample(range);
  const counts = useMemo(() => {
    const rows = data?.rows || [];
    const pages = rows.filter((r) => r.pages != null);
    return {
      sent: rows.filter((r) => r.direction === 'outbound').length,
      recv: rows.filter((r) => r.direction === 'inbound').length,
      failed: rows.filter((r) => r.status === 'failed').length,
      pages: pages.reduce((s, r) => s + (r.pages || 0), 0),
      pagesKnown: pages.length > 0 || rows.length === 0,
    };
  }, [data]);
  const show = (v: number) => (isPending ? LOADING : isError ? 'Not available' : fmtN(v));
  const total = data?.total ?? data?.rows.length ?? 0;
  const sampled = data?.total != null && data.total > data.rows.length;
  return (
    <Row
      items={[
        { label: 'Faxes', icon: 'note', value: show(total), sub: 'sent and received' },
        { label: 'Sent', icon: 'arrow-out', value: show(counts.sent) },
        { label: 'Received', icon: 'arrow-in', value: show(counts.recv) },
        { label: 'Failed', icon: 'alert', value: show(counts.failed), tone: counts.failed ? 'crit' : '' },
        {
          label: 'Pages',
          icon: 'list',
          value: isPending ? LOADING : isError ? 'Not available' : counts.pagesKnown ? fmtN(counts.pages) : 'Not counted',
          sub: 'as the ledger counted them',
        },
      ]}
      note={sampled && data ? <SampleOf shown={data.rows.length} total={data.total} what="faxes" /> : undefined}
    />
  );
};

/* ---------- Activity timeline ------------------------------------------- */

const ACT = { start: 'call_start', online: 'online', offline: 'offline' };

/** What the timeline below has drawn: the same list, counted. */
export const ActivityKpis = () => {
  const { userActivitiesList, activityLoader } = useSocketEvents();
  const events = useMemo(() => {
    const list = (userActivitiesList as any)?.data;
    return (Array.isArray(list) ? list : []).flatMap((d: any) => (Array.isArray(d?.activity) ? d.activity : [])) as any[];
  }, [userActivitiesList]);
  const v = useMemo(() => {
    const starts = events.filter((e) => e?.activity === ACT.start);
    const dirOf = (e: any) => String(e?.data?.Direction || '').toLowerCase();
    const stamps = events
      .map((e) => moment.parseZone(e?.timestamp))
      .filter((m) => m.isValid())
      .sort((a, b) => a.valueOf() - b.valueOf());
    return {
      calls: starts.length,
      recv: starts.filter((e) => dirOf(e) === 'recipient').length,
      made: starts.filter((e) => dirOf(e) === 'initiator').length,
      signIns: events.filter((e) => e?.activity === ACT.online).length,
      signOuts: events.filter((e) => e?.activity === ACT.offline).length,
      first: stamps[0],
      last: stamps[stamps.length - 1],
    };
  }, [events]);
  const at = (m?: moment.Moment) => (m ? m.format('h:mm A') : 'None');
  const day = (m?: moment.Moment) => (m ? m.format('D MMM') : 'in these hours');
  if (activityLoader) {
    return <Row items={['Calls', 'Sign-ins', 'First activity', 'Last activity'].map((label) => ({ label, value: LOADING }))} />;
  }
  return (
    <Row
      items={[
        { label: 'Calls', icon: 'phone', value: fmtN(v.calls), sub: `${fmtN(v.recv)} received · ${fmtN(v.made)} made` },
        { label: 'Sign-ins', icon: 'globe', value: fmtN(v.signIns), sub: `${fmtN(v.signOuts)} sign-outs` },
        { label: 'First activity', icon: 'clock', value: at(v.first), sub: day(v.first) },
        { label: 'Last activity', icon: 'clock', value: at(v.last), sub: day(v.last) },
      ]}
    />
  );
};

/* ---------- Calls & presence -------------------------------------------- */

const presenceOf = (status: unknown): 'available' | 'dnd' | 'busy' | 'other' => {
  const s = String(status || '').trim().toLowerCase();
  if (['dnd', 'do_not_disturb', 'do-not-disturb'].includes(s)) return 'dnd';
  if (s === 'busy') return 'busy';
  if (!s || ['online', 'available', 'ready', 'idle'].includes(s)) return 'available';
  return 'other';
};

/**
 * Who is on a call, free, on do-not-disturb or offline, over the people the
 * table below lists (the same user list, cut to the viewer's reach), from the
 * same presence and live-call feeds the table reads. Calls in progress are
 * counted over those people only, unless the viewer sees the whole company.
 */
export const LiveKpis = () => {
  const { usersOnlineStatus, liveCalls, eventLiveCallsData } = useSocketEvents();
  const { data, isPending, reach } = useScopedPeople();
  const v = useMemo(() => {
    const live = (getMonitoringLiveCalls(liveCalls, eventLiveCallsData) || []).filter(isActiveMonitoringCall);
    const exts = (data?.rows || []).map((u: any) => String(u?.extension ?? u?.user_info?.extension ?? '').trim()).filter(Boolean);
    const calls = reach.all ? live : live.filter((c: any) => exts.some((ext: string) => isMonitoringCallForMember(c, ext)));
    const presence = Array.isArray(usersOnlineStatus) ? usersOnlineStatus : [];
    const out = { onCall: 0, available: 0, dnd: 0, busy: 0, other: 0, offline: 0, calls: calls.length };
    (data?.rows || []).forEach((u: any) => {
      const ext = String(u?.extension ?? u?.user_info?.extension ?? '').trim();
      const p = ext ? presence.find((x: any) => String(x?.userId ?? '').trim() === ext) : undefined;
      const onCall = Boolean(ext) && (calls.some((c: any) => isMonitoringCallForMember(c, ext)) || Boolean(p?.onCall));
      if (onCall) out.onCall += 1;
      else if (!p?.online) out.offline += 1;
      else out[presenceOf(p?.status)] += 1;
    });
    return out;
  }, [data, usersOnlineStatus, liveCalls, eventLiveCallsData, reach.all]);
  const show = (n: number) => (isPending ? LOADING : fmtN(n));
  const capped = (data?.total || 0) > (data?.rows.length || 0);
  return (
    <Row
      items={[
        { label: 'On a call', icon: 'phone', value: show(v.onCall), sub: `${fmtN(v.calls)} ${v.calls === 1 ? 'call' : 'calls'} in progress, all types` },
        { label: 'Available', icon: 'check', value: show(v.available), sub: v.other ? `${fmtN(v.other)} more with another status` : 'signed in and free' },
        {
          label: 'Do not disturb',
          icon: 'moon',
          value: show(v.dnd + v.busy),
          sub: v.busy ? `${fmtN(v.busy)} set to Busy` : 'signed in, not taking calls',
        },
        { label: 'Offline', icon: 'users', value: show(v.offline), sub: data ? `of ${fmtN(data.rows.length)} people` : undefined },
      ]}
      note={capped && data ? <span className="ab-sample">Counted over the first {fmtN(data.rows.length)} of {fmtN(data.total)} people</span> : undefined}
    />
  );
};
