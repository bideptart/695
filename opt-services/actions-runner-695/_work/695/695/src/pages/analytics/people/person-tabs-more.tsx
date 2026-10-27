import { useCallback, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { useTimeOff } from '@/hooks/use-workforce';
import { useAgentDay } from '@/hooks/use-agent-day';
import { bandForMos } from '@/lib/call-quality';
import { defaultLedgerFilters, ledgerBody, readLedger, type LedgerRow } from '@/lib/fax-ledger';
import {
  BUCKET_LABEL,
  adherenceTotals,
  breakFigures,
  breakInWindow,
  cleanBlocks,
  datesBetween,
  exceptionType,
  expectedBucket,
  hm,
  judgedDuty,
  rangeWindow,
  shiftOf,
  type SummaryRowLike,
  type TimeOffRowLike,
} from '@/lib/workforce-analytics';
import { getAiQualityReport, getFaxLedger, getSmsLogList } from '@/services/api';
import { inboxConversationsReport, meetingsReport, resultOf } from '@/services/api/analytics-api';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { useCaptainRangeReport } from '../data/captain-data';
import { daysIn, dayLabel, dayOf } from '../data/phone-data';
import { serverReportQuery } from '../speed';
import { smsDateFilter, smsDirection, smsFailed, smsTime } from '../data/sms-figures';
import { useAnalyticsTargets } from '../data/targets';
import { StackBars } from '../kit/charts';
import { fmtN, fmtP, hhmm, mmss, ofShare, pct } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, Panel, Pill, SampleNote, SkelBlock } from '../kit/ui';
import { ITEM_BY_ID } from '../nav';
import CallDetails from '../phone/call-details';
import { ActPill, AdhMeter, BUCKET_COLOUR, Timeline, blockSegs, dayText, hrs, pct1, type TimelineRow } from '../workforce/parts';
import { scheduleIndex, timeOffTest, useWfBreaks, useWfSchedules, useWfSummary } from '../workforce/data';
import { usePersonCallRows } from './data';
import { dutyHistoryRow } from './person-tabs';
import type { PersonCtx } from './person-ctx';
import { NeedsBackend, NeedsNote, Sources, clockOf, clockOnDay } from './parts';
import { CoachingPanel, MonitoredBy, PersonInbox, TopicsPanel } from './person-tabs-extra';
import { useSmsByPerson } from '../data/gap-reports';
import { money } from '../kit/format';
import { useCaptainCapabilities } from '../data/captain-data';

/* Workforce, Quality, Messages, Captain and Meetings of a person's page. */

const datesOf = (range: PersonCtx['range']) => ({ from: range.value.from.slice(0, 10), to: range.value.to.slice(0, 10) });

const TIME_OFF_TONE: Record<string, string> = { approved: 'good', pending: 'warn', declined: 'crit', cancelled: 'mute' };

/* ======================================================================== Workforce */

export const WorkforceTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, clock, codes, range, own, first } = ctx;
  const { targets } = useAnalyticsTargets();
  const { levelOf } = useAnalyticsAccess();
  const { from, to } = datesOf(range);
  const summary = useWfSummary(from, to, clock.tz);
  const schedules = useWfSchedules(from, to);
  const breaks = useWfBreaks(from, to, clock.tz);
  const timeOff = useTimeOff({ user_uuid: uuid });

  const mineRows = useMemo(() => (summary.rows as SummaryRowLike[]).filter((r) => String(r.user_uuid) === uuid), [summary.rows, uuid]);
  const mineSched = useMemo(() => (schedules.data || []).filter((r) => String(r.user_uuid) === uuid), [schedules.data, uuid]);
  const index = useMemo(() => scheduleIndex(mineSched), [mineSched]);
  const isTimeOff = useMemo(() => timeOffTest(index, codes.categories), [index, codes.categories]);
  const t = useMemo(() => adherenceTotals(mineRows, isTimeOff), [mineRows, isTimeOff]);
  const myBreaks = useMemo(() => breaks.rows.filter((b) => String(b.user_uuid) === uuid).sort((a, b) => b.started - a.started), [breaks.rows, uuid]);
  /* A break counts on the day it began (the summary's rule); one carried in from before these dates adds only its minutes inside them. */
  const bf = useMemo(() => breakFigures(myBreaks, rangeWindow(from, to, clock.tz)), [myBreaks, from, to, clock.tz]);
  const requests: TimeOffRowLike[] = useMemo(() => {
    const rows = ((timeOff.data as any)?.rows || []) as TimeOffRowLike[];
    return rows.filter((r) => String(r.user_uuid) === uuid).sort((a, b) => String(b.date_from).localeCompare(String(a.date_from)));
  }, [timeOff.data, uuid]);

  const exceptions = useMemo(() => {
    const out: { date: string; start: string; end: string; expected: string; actual: string; minutes: number; type: string }[] = [];
    mineRows.forEach((r) => {
      if (isTimeOff(r)) return;
      const sched = index.get(`${r.user_uuid}|${r.date}`);
      const shift = sched ? shiftOf(sched.blocks, codes.categories) : null;
      (r.exceptions || []).forEach((x) =>
        out.push({ date: r.date, start: x.start, end: x.end, expected: x.expected, actual: x.actual, minutes: Math.round(x.seconds / 60), type: exceptionType(x, shift, codes.categories) }),
      );
    });
    return out.sort((a, b) => b.minutes - a.minutes);
  }, [mineRows, isTimeOff, index, codes.categories]);

  const days = useMemo(() => datesBetween(from, to).filter((d) => d <= clock.today), [from, to, clock.today]);
  const single = days.length === 1;
  const day = days[0];
  /* Duty history for the one day shown: drawn even when no schedule is published. */
  const intervals = useAgentDay('intervals', { date_from: day || '', date_to: day || '', timezone: clock.tz, user_uuids: [uuid] }, { enabled: single && Boolean(day) });
  const daySched = single && day ? index.get(`${uuid}|${day}`) : undefined;
  const lanes: TimelineRow[] = useMemo(() => {
    if (!single || !day) return [];
    const sched = index.get(`${uuid}|${day}`);
    const row = mineRows.find((r) => r.date === day);
    const out: TimelineRow[] = [];
    if (sched?.published) out.push({ key: 's', label: 'Scheduled', sub: 'published', lines: [{ segs: blockSegs(sched.blocks, codes), name: 'Scheduled' }] });
    if (!sched?.published) {
      /* No published schedule: the duty history still shows when they were on duty and on break; nothing is judged. */
      /* Every break that covers the day, one carried over from an earlier day included (drawn from midnight). */
      const dayBreaks = myBreaks.filter((b) => breakInWindow(b, rangeWindow(day, day, clock.tz)).seconds > 0);
      const duty = dutyHistoryRow(intervals.rows || [], dayBreaks, uuid, clock.tz, day);
      if (duty) out.push({ key: 's', label: 'Scheduled', sub: 'none published', lines: [{ segs: [], name: 'Scheduled' }] }, duty);
    }
    if (sched?.published && row)
      out.push({
        key: 'd',
        label: 'Duty',
        sub: 'as judged',
        lines: [
          {
            name: 'Duty',
            segs: judgedDuty(sched.blocks, row.exceptions || [], codes.categories, day === clock.today ? clock.nowMin : null).map((g) => ({
              start: g.start,
              end: g.end,
              color: BUCKET_COLOUR[g.bucket],
              tip: `${BUCKET_LABEL[g.bucket]}\n${hm(g.start)}–${hm(g.end)}`,
            })),
          },
        ],
      });
    return out;
  }, [single, day, index, uuid, mineRows, codes, clock.today, clock.nowMin, clock.tz, myBreaks, intervals.rows]);

  useExportRows(
    own ? 'my-exceptions' : 'person-exceptions',
    ['Date', 'From', 'To', 'Scheduled', 'Expected', 'Actual', 'Minutes', 'Type'],
    summary.isPending ? null : exceptions.map((e) => [e.date, e.start, e.end, codes.nameOf(e.expected), BUCKET_LABEL[expectedBucket(e.expected, codes.categories)], e.actual, e.minutes, e.type]),
  );

  const approved = requests.filter((r) => r.status === 'approved').length;
  const pending = requests.filter((r) => r.status === 'pending').length;
  const goal = targets.adherenceGoalPct;
  const manage = levelOf(ITEM_BY_ID['wf-manage']) !== 'none';

  return (
    <>
      <Kpis
        items={[
          { label: 'Adherence', icon: 'target', value: summary.isPending ? 'Loading' : pct1(t.adherence), sub: `goal ${goal}%`, tone: t.adherence != null && t.adherence < goal ? 'warn' : '' },
          { label: 'Conformance', value: summary.isPending ? 'Loading' : pct1(t.conformance), sub: 'on duty ÷ scheduled on queue' },
          { label: 'Out of adherence', value: summary.isPending ? 'Loading' : hrs(t.out_s), sub: `of ${hrs(t.scheduled_s)} scheduled` },
          { label: 'Exceptions', value: fmtN(exceptions.length), sub: 'a minute or longer' },
          { label: 'Breaks over allowance', value: fmtN(bf.over), sub: `of ${fmtN(bf.count)} breaks`, tone: bf.over ? 'warn' : '' },
          { label: 'Time off', value: fmtN(approved), sub: `${fmtN(pending)} waiting for a decision` },
        ]}
      />
      {single && day ? (
        <Panel title={`${dayText(day, clock.today)}: schedule and duty`}>
          {lanes.length ? <Timeline rows={lanes} nowMin={day === clock.today ? clock.nowMin : null} /> : null}
          {!daySched?.published ? (
            <p className="ab-muted" style={{ margin: lanes.length ? '8px 0 0' : 0 }}>
              No published schedule for {first} on this day{lanes.length ? ', so adherence is not judged. Duty is drawn from the duty history.' : '.'}
            </p>
          ) : null}
        </Panel>
      ) : (
        <Panel title="Day by day" flush>
          <div className="ab-tw">
            <table className="ab-table wf-tbl" data-testid="person-days">
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Shift</th>
                  <th>Adherence</th>
                  <th className="n">Conformance</th>
                  <th className="n">Out of adherence</th>
                  <th className="n">Exceptions</th>
                  <th className="n">Breaks over</th>
                </tr>
              </thead>
              <tbody>
                {[...days].reverse().map((d) => {
                  const sched = index.get(`${uuid}|${d}`);
                  const rows = mineRows.filter((r) => r.date === d);
                  const dt = adherenceTotals(rows, isTimeOff);
                  const shift = sched ? shiftOf(sched.blocks, codes.categories) : null;
                  const off = sched && isTimeOff({ user_uuid: uuid, date: d } as SummaryRowLike);
                  const over = myBreaks.filter((b) => clockDate(b.started, clock.tz) === d && Number(b.over_by_s) > 0).length;
                  const offCode = off ? cleanBlocks(sched!.blocks)[0]?.code : null;
                  return (
                    <tr key={d}>
                      <td>
                        <b>{dayText(d, clock.today)}</b>
                      </td>
                      <td className="ab-tnum ab-small">
                        {offCode ? (
                          <ActPill code={offCode} codes={codes} />
                        ) : shift ? (
                          <>
                            {hm(shift.start)}–{hm(shift.end)} {sched && !sched.published ? <Pill tone="warn">Draft</Pill> : null}
                          </>
                        ) : (
                          <span className="ab-muted">Off</span>
                        )}
                      </td>
                      <td>{dt.measured ? <AdhMeter value={dt.adherence} goal={goal} /> : <span className="ab-muted ab-small">Not measured</span>}</td>
                      <td className="n">{dt.conformance == null ? '' : `${dt.conformance.toFixed(1)}%`}</td>
                      <td className="n">{dt.measured ? hrs(dt.out_s) : ''}</td>
                      <td className="n">{dt.exceptions || ''}</td>
                      <td className="n">{over || ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      <div className="ab-cols2">
        <Panel title={`Exceptions (${exceptions.length})`} flush>
          {exceptions.length ? (
            <div className="ab-tw">
              <table className="ab-table wf-tbl">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Scheduled</th>
                    <th>Actual</th>
                    <th className="n">Minutes</th>
                    <th>Type</th>
                  </tr>
                </thead>
                <tbody>
                  {exceptions.slice(0, 20).map((e, i) => (
                    <tr key={i}>
                      <td className="ab-tnum ab-small wrap-sm">
                        {dayText(e.date, clock.today)} {e.start}–{e.end}
                      </td>
                      <td>
                        <ActPill code={e.expected} codes={codes} />
                      </td>
                      <td className="wrap-sm">{BUCKET_LABEL[e.actual as keyof typeof BUCKET_LABEL] || e.actual}</td>
                      <td className="n">{e.minutes}</td>
                      <td className="ab-small wrap-sm">{e.type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No stretch of a minute or more out of adherence.
            </p>
          )}
        </Panel>
        <Panel title={`Breaks (${myBreaks.length})`} flush>
          {myBreaks.length ? (
            <div className="ab-tw">
              <table className="ab-table wf-tbl">
                <thead>
                  <tr>
                    <th>Reason</th>
                    <th>Started</th>
                    <th className="n">Length</th>
                    <th className="n">Allowance</th>
                    <th>Over</th>
                  </tr>
                </thead>
                <tbody>
                  {myBreaks.slice(0, 20).map((b, i) => (
                    <tr key={`${b.started}-${i}`}>
                      <td>{b.reason || 'Break'}</td>
                      <td className="ab-tnum ab-small">
                        {single && day ? (
                          clockOnDay(b.started, clock.tz, day)
                        ) : (
                          <>
                            {`${dayText(clockDate(b.started, clock.tz), clock.today)} `}
                            {clockOf(b.started, clock.tz)}
                          </>
                        )}
                      </td>
                      <td className="n">{b.ended ? `${Math.round(b.seconds / 60)} min` : <Pill tone="live">On it now</Pill>}</td>
                      <td className="n">{b.allowance_minutes ? `${b.allowance_minutes} min` : <span className="ab-muted">None</span>}</td>
                      <td>{Number(b.over_by_s) > 0 ? <Pill tone={Number(b.over_by_s) >= 300 ? 'crit' : 'warn'}>+{Math.round(Number(b.over_by_s) / 60)} min</Pill> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No breaks in these dates.
            </p>
          )}
        </Panel>
      </div>
      <Panel
        title="Time-off requests"
        flush
        right={
          own && manage ? (
            <Link to={`${ITEM_BY_ID['wf-manage'].path}?tab=time-off`} className="ab-btn sm">
              Request time off
            </Link>
          ) : null
        }
      >
        {timeOff.isPending ? (
          <SkelBlock rows={2} />
        ) : requests.length ? (
          <div className="ab-tw">
            <table className="ab-table wf-tbl" data-testid="person-timeoff">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Dates</th>
                  <th className="n">Days</th>
                  <th>Status</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r, i) => (
                  <tr key={r.id || i}>
                    <td>
                      <ActPill code={r.code} codes={codes} />
                    </td>
                    <td className="ab-tnum ab-small">{r.date_from === r.date_to ? dayText(r.date_from) : `${dayText(r.date_from)} – ${dayText(r.date_to)}`}</td>
                    <td className="n">{datesBetween(r.date_from, r.date_to).length}</td>
                    <td>
                      <Pill tone={TIME_OFF_TONE[r.status] || 'mute'}>{r.status.charAt(0).toUpperCase() + r.status.slice(1)}</Pill>
                    </td>
                    <td className="ab-small ab-muted">{r.decision_note || r.note || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
            No time-off requests.
          </p>
        )}
      </Panel>
      <Sources>From the person’s schedules (schedule/list), the agent-day summary and breaks for these dates, and their time-off requests (timeoff/list).</Sources>
    </>
  );
};

const clockDate = (ms: number, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/* ======================================================================== Quality */

interface QualityRow {
  call_uuid: string;
  agent_uuid?: string;
  occurred_at?: string;
  contact?: string;
  issue_resolved?: boolean | null;
  policy_adherence?: boolean | null;
  escalation_needed?: boolean | null;
  sentiment?: string;
  predicted_csat?: number | null;
  confidence?: number | null;
}

const yesNo = (v: boolean | null | undefined) => (v == null ? <span className="ab-muted">Not judged</span> : v ? 'Yes' : 'No');

export const QualityTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, range, ccOn, own } = ctx;
  const { targets } = useAnalyticsTargets();
  const calls = usePersonCallRows(uuid, range.body, { pages: 5 });
  const ai = useQuery({
    queryKey: ['aiQualityReport', range.value],
    queryFn: () => getAiQualityReport({ date_from: range.value.from, date_to: range.value.to }),
    select: (res: any) => res?.data?.data?.result ?? res?.data?.result ?? {},
    enabled: ccOn,
    retry: false,
  });
  const scored: QualityRow[] = useMemo(() => {
    const rows: QualityRow[] = Array.isArray((ai.data as any)?.rows) ? (ai.data as any).rows : [];
    return rows.filter((r) => String(r.agent_uuid || '') === uuid);
  }, [ai.data, uuid]);

  const measured = useMemo(() => calls.rows.filter((r: any) => r?.mos !== null && r?.mos !== undefined && Number(r.mos) > 0), [calls.rows]);
  const avgMos = measured.length ? measured.reduce((s: number, r: any) => s + Number(r.mos), 0) / measured.length : null;
  const poor = measured.filter((r: any) => Number(r.mos) < targets.mosPoor).length;
  const worst = [...measured].sort((a: any, b: any) => Number(a.mos) - Number(b.mos)).slice(0, 5);
  const csat = scored.map((r) => Number(r.predicted_csat)).filter((v) => Number.isFinite(v));
  const policyKnown = scored.filter((r) => r.policy_adherence != null);

  const [params, setParams] = useSearchParams();
  const openId = params.get('call') || '';
  const open = useCallback(
    (id: string) => {
      const p = new URLSearchParams(params);
      p.set('call', id);
      setParams(p);
    },
    [params, setParams],
  );
  const close = useCallback(() => {
    const p = new URLSearchParams(params);
    p.delete('call');
    setParams(p, { replace: true });
  }, [params, setParams]);

  useExportRows(
    own ? 'my-scorecard' : 'person-scorecard',
    ['Evaluated', 'Call', 'Sentiment', 'Predicted CSAT (0-4)', 'Escalation needed', 'Issue resolved', 'Policy followed', 'Confidence'],
    ccOn && !ai.isPending
      ? scored.map((r) => [r.occurred_at || '', r.call_uuid, r.sentiment || '', r.predicted_csat ?? '', r.escalation_needed == null ? '' : r.escalation_needed ? 'Yes' : 'No', r.issue_resolved == null ? '' : r.issue_resolved ? 'Yes' : 'No', r.policy_adherence == null ? '' : r.policy_adherence ? 'Yes' : 'No', r.confidence ?? ''])
      : null,
  );

  const mosPill = (m: number) => {
    const band = bandForMos(m, targets.mosGood, targets.mosPoor);
    return <Pill tone={band === 'good' ? 'good' : band === 'fair' ? 'warn' : 'crit'}>{m.toFixed(2)}</Pill>;
  };

  return (
    <>
      <Kpis
        items={[
          {
            label: 'Average MOS',
            value: !calls.on ? 'Not counted' : calls.isPending ? 'Loading' : avgMos == null ? 'Not measured' : avgMos.toFixed(2),
            sub: `${fmtN(measured.length)} calls measured`,
            tone: avgMos != null && avgMos < targets.mosGood ? 'warn' : '',
          },
          { label: 'Poor calls', value: calls.isPending ? 'Loading' : fmtN(poor), sub: `MOS below ${targets.mosPoor.toFixed(1)}`, tone: poor ? 'warn' : '' },
          ...(ccOn
            ? [
                { label: 'AI-scored calls', value: ai.isPending ? 'Loading' : fmtN(scored.length), sub: scored.length ? 'evaluated interactions' : 'No AI-scored calls in these dates' },
                {
                  label: 'Predicted CSAT',
                  value: ai.isPending ? 'Loading' : csat.length ? `${(csat.reduce((a, b) => a + b, 0) / csat.length).toFixed(1)} / 4` : 'Not measured',
                  sub: csat.length ? `of ${fmtN(csat.length)} judged ${csat.length === 1 ? 'call' : 'calls'} · 0 to 4` : 'No AI-scored calls',
                },
                {
                  label: 'Escalation needed',
                  value: ai.isPending ? 'Loading' : scored.length ? fmtN(scored.filter((r) => r.escalation_needed).length) : 'Not measured',
                  sub: scored.length ? `of ${fmtN(scored.length)} judged ${scored.length === 1 ? 'call' : 'calls'}` : 'No AI-scored calls',
                  tone: scored.some((r) => r.escalation_needed) ? ('warn' as const) : ('' as const),
                },
                {
                  label: 'Policy followed',
                  value: ai.isPending ? 'Loading' : fmtP(pct(policyKnown.filter((r) => r.policy_adherence).length, policyKnown.length), 0, 'Not measured'),
                  sub: policyKnown.length ? `of ${fmtN(policyKnown.length)} judged ${policyKnown.length === 1 ? 'call' : 'calls'}` : 'No AI-scored calls',
                },
              ]
            : []),
        ]}
      />
      {calls.total > calls.rows.length ? <SampleNote shown={calls.rows.length} total={calls.total} /> : null}
      {ccOn ? (
        <Panel title="AI scorecard" flush right={<Pill tone="ai">AI-generated · check before acting</Pill>}>
          {ai.isPending ? (
            <SkelBlock table rows={3} label="Loading AI scores…" />
          ) : ai.isError ? (
            <EmptyState title="AI quality could not be loaded">The reporting service may not be configured yet. No scores have been invented.</EmptyState>
          ) : scored.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-scorecard">
                <thead>
                  <tr>
                    <th>Evaluated</th>
                    <th>Interaction</th>
                    <th>Sentiment</th>
                    <th className="n">Predicted CSAT</th>
                    <th>Escalation needed</th>
                    <th>Resolved</th>
                    <th>Policy followed</th>
                  </tr>
                </thead>
                <tbody>
                  {scored.slice(0, 25).map((r) => (
                    <tr key={r.call_uuid}>
                      <td className="ab-tnum ab-small" style={{ whiteSpace: 'nowrap' }}>{r.occurred_at ? moment(r.occurred_at).format('D MMM, HH:mm') : ''}</td>
                      <td className="ab-small">{r.contact || <span className="pr-mono">{r.call_uuid}</span>}</td>
                      <td>{r.sentiment ? <Pill tone={/pos/i.test(r.sentiment) ? 'good' : /neg/i.test(r.sentiment) ? 'crit' : 'mute'}>{r.sentiment}</Pill> : <span className="ab-muted">None</span>}</td>
                      <td className="n">{r.predicted_csat == null ? '' : Number(r.predicted_csat).toFixed(1)}</td>
                      <td>{r.escalation_needed == null ? yesNo(null) : r.escalation_needed ? <Pill tone="crit">Yes</Pill> : <Pill tone="good">No</Pill>}</td>
                      <td>{yesNo(r.issue_resolved)}</td>
                      <td>{r.policy_adherence === false ? <Pill tone="warn">No</Pill> : yesNo(r.policy_adherence)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No evaluated interactions in these dates" icon="target" />
          )}
        </Panel>
      ) : null}
      <div className="ab-cols2">
        <Panel title="Worst-sounding calls" flush>
          {!calls.on && calls.ready ? (
            <div style={{ padding: 12 }}>
              <NeedsNote>MOS per call for one person is read from the exact call list (report/calls/list with user_uuids), which this server does not have yet.</NeedsNote>
            </div>
          ) : worst.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead>
                  <tr>
                    <th>Call</th>
                    <th className="n">MOS</th>
                    <th className="n">Talk</th>
                  </tr>
                </thead>
                <tbody>
                  {worst.map((r: any) => (
                    <tr key={r.id}>
                      <td className="ab-small">
                        {r.id ? (
                          <button type="button" className="ab-ct-open" onClick={() => open(String(r.id))}>
                            {moment(r.start).format('D MMM, HH:mm')}
                          </button>
                        ) : (
                          moment(r.start).format('D MMM, HH:mm')
                        )}
                      </td>
                      <td className="n">{mosPill(Number(r.mos))}</td>
                      <td className="n">{mmss(Number(r.talk_seconds) || 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No measured calls in these dates.
            </p>
          )}
        </Panel>
        <TopicsPanel ctx={ctx} />
      </div>
      <CoachingPanel ctx={ctx} />
      {!own && ctx.reach !== 'self' ? <MonitoredBy ctx={ctx} /> : null}
      <Sources>
        MOS from this person’s calls (report/calls/list with user_uuids, worst leg per call). Coaching teams from the coaching team list; coaching
        notes from the coaching notes record (tenant coaching/notes) and topics from the AI topics report once the server has them; monitoring from the
        monitoring sessions log.
        {ccOn
          ? ' AI scores from the AI quality report: it has no person filter, so its rows for the dates are read and only the ones whose agent_uuid is this person are shown.'
          : ''}
      </Sources>
      {openId ? <CallDetails id={openId} seed={null} showCost={ctx.reach === 'company' || ctx.reach === 'location'} onClose={close} /> : null}
    </>
  );
};

/* ======================================================================== Messages */

const SMS_LIMIT = 1000;
const FAX_PAGE = 200;
const FAX_MAX_PAGES = 5;

const sameName = (a: unknown, b: string) => String(a || '').trim().toLowerCase() === b.trim().toLowerCase();

export const MessagesTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, name, range, own, first } = ctx;
  const { passes, productOn } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
  const hasFax = passes('fax');
  const inboxAllowed = productOn('cc') && passes('inbox');
  const inboxOn = inboxAllowed && caps.has('inbox-report');
  /* Texts per person, counted on the server (sent, delivered, failed, received, cost), once it has the report. */
  const byPerson = useSmsByPerson({ ...range.body, user_uuids: [uuid] });
  const smsRow = useMemo(() => (byPerson.data?.rows || []).find((r) => String(r.user_uuid) === uuid) || null, [byPerson.data, uuid]);

  /* The same requests and cache entries as Messages & fax. */
  const sms = useQuery({
    queryKey: ['analyticsPhoneSms', range.value.from, range.value.to],
    queryFn: () =>
      getSmsLogList({
        page: 1,
        limit: SMS_LIMIT,
        filter_date: { from: range.value.from, to: range.value.to, timezone: range.value.timezone },
        filter: smsDateFilter(range.value.from, range.value.to),
      }),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return { rows: (Array.isArray(result.rows) ? result.rows : []) as any[], total: Number(result.totalItems ?? result.total ?? 0) || 0 };
    },
    staleTime: 60 * 1000,
  });
  const fax = useQuery({
    queryKey: ['analyticsPhoneFax', range.value.from, range.value.to],
    enabled: hasFax,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => {
      const filters = { ...defaultLedgerFilters(), from: String(range.value.from).slice(0, 10), to: String(range.value.to).slice(0, 10) };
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
  const inbox = useQuery({
    queryKey: ['analyticsPersonInbox', 'report', range.body],
    enabled: inboxOn,
    staleTime: 60 * 1000,
    retry: false,
    queryFn: async () => resultOf<any>(await inboxConversationsReport({ ...range.body })),
  });

  const sent = useMemo(() => (sms.data?.rows || []).filter((r) => smsDirection(r) === 'out' && sameName(r?.fromName, name)), [sms.data, name]);
  const faxes = useMemo(() => (fax.data?.rows || []).filter((f) => String(f.userUuid || '') === uuid), [fax.data, uuid]);
  const byDay = useMemo(() => {
    const days = daysIn(range.value.from, range.value.to);
    const count = new Map<string, number>();
    sent.forEach((r) => {
      const k = dayOf(smsTime(r));
      count.set(k, (count.get(k) || 0) + 1);
    });
    return days.map((d) => ({ label: dayLabel(d), sent: count.get(d) || 0 }));
  }, [sent, range.value.from, range.value.to]);
  const agentRow = useMemo(() => ((inbox.data?.by_agent || []) as any[]).find((r) => String(r?.user_uuid) === uuid) || null, [inbox.data, uuid]);

  useExportRows(
    own ? 'my-messages' : 'person-messages',
    ['When', 'Kind', 'Direction', 'Number', 'Status'],
    sms.isPending
      ? null
      : [
          ...sent.map((r) => [String(smsTime(r) || ''), 'SMS', 'Sent', String(r?.messages?.[0]?.to || ''), String(r?.dlrStatus || '')]),
          ...faxes.map((f) => [f.createdAt || '', 'Fax', f.direction === 'outbound' ? 'Sent' : 'Received', f.remoteNumber, f.status]),
        ],
  );

  const smsSampled = (sms.data?.total || 0) > (sms.data?.rows.length || 0);
  const exact = byPerson.on;
  const v = (n: number | undefined | null) => (byPerson.isPending ? 'Loading' : fmtN(n ?? 0));
  return (
    <>
      <p className="ab-small ab-muted" style={{ margin: 0 }} data-testid="person-messages-kinds">
        Three kinds of message are counted here: <b>SMS</b> (text messages to and from phone numbers), <b>fax</b>
        {inboxAllowed ? (
          <>
            {' '}
            and <b>Inbox conversations</b> with customers (web chat, WhatsApp, e-mail and the other channels)
          </>
        ) : null}
        . Team chat in Messenger is private between colleagues and is not reported; Captain’s AI chats are on the Captain tab.
      </p>
      <Kpis
        items={[
          ...(exact
            ? [
                { label: 'SMS sent', icon: 'chat' as const, value: v(smsRow?.sent), sub: 'texts they sent' },
                {
                  label: 'SMS delivered',
                  value: v(smsRow?.delivered),
                  sub: smsRow?.sent ? `${fmtP(pct(smsRow.delivered, smsRow.sent))} of sent${smsRow.pending ? ` · ${fmtN(smsRow.pending)} no receipt yet` : ''}` : '',
                },
                { label: 'SMS failed', value: v(smsRow?.failed), tone: smsRow?.failed ? ('warn' as const) : ('' as const) },
                { label: 'SMS received', icon: 'arrow-in' as const, value: v(smsRow?.received), sub: 'to numbers assigned to them' },
                { label: 'SMS cost', value: byPerson.isPending ? 'Loading' : smsRow?.cost == null ? 'Not priced' : money(Number(smsRow.cost)) },
              ]
            : [
                { label: 'SMS sent', icon: 'chat' as const, value: sms.isPending ? 'Loading' : sms.isError ? 'Not available' : fmtN(sent.length), sub: 'texts sent under their name' },
                { label: 'SMS failed', value: sms.isPending ? 'Loading' : fmtN(sent.filter(smsFailed).length), tone: sent.some(smsFailed) ? ('warn' as const) : ('' as const) },
              ]),
          ...(hasFax
            ? [
                { label: 'Faxes sent', icon: 'note' as const, value: fax.isPending ? 'Loading' : fax.isError ? 'Not available' : fmtN(faxes.filter((f) => f.direction === 'outbound').length) },
                { label: 'Faxes received', value: fax.isPending ? 'Loading' : fax.isError ? 'Not available' : fmtN(faxes.filter((f) => f.direction !== 'outbound').length) },
                { label: 'Fax pages', value: fax.isPending ? 'Loading' : fmtN(faxes.reduce((s, f) => s + (f.pages || 0), 0)) },
              ]
            : []),
        ]}
      />
      {exact ? null : (
        <p className="ab-small" style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="ab-muted">SMS received, delivered and cost:</span>
          <NeedsBackend why="The SMS log records who sent a text (fromName), but a received text names no person. Counting texts received by someone needs the number’s owner on each received row (report/sms/by-person)." />
          {smsSampled ? <SampleNote shown={sms.data!.rows.length} total={sms.data!.total} /> : null}
        </p>
      )}
      <div className="ab-cols2">
        <Panel title="SMS sent by day">
          {sms.isPending ? (
            <SkelBlock rows={3} />
          ) : sent.length ? (
            <StackBars data={byDay} keys={[{ key: 'sent', label: 'Sent' }]} height={180} />
          ) : (
            <EmptyState title={`No texts sent by ${own ? 'you' : first} in these dates`} icon="chat" />
          )}
        </Panel>
        <Panel title="Latest SMS sent" flush>
          {sent.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-sms">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>To</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sent.slice(0, 8).map((r, i) => (
                    <tr key={r?._id || r?.uuid || i}>
                      <td className="ab-tnum ab-small">{moment(smsTime(r)).format('D MMM, HH:mm')}</td>
                      <td className="pr-mono">
                        {r?.messages?.[0]?.to || ''}
                        {r?.messages?.[0]?.from ? <small className="ab-muted" style={{ display: 'block' }}>from {r.messages[0].from}</small> : null}
                      </td>
                      <td>
                        <Pill tone={smsFailed(r) ? 'crit' : 'good'}>{String(r?.dlrStatus || 'Sent')}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No texts.
            </p>
          )}
        </Panel>
      </div>
      {hasFax ? (
        <Panel title="Faxes" flush>
          {faxes.length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-faxes">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Direction</th>
                    <th>Number</th>
                    <th className="n">Pages</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {faxes.slice(0, 20).map((f) => (
                    <tr key={f.faxId}>
                      <td className="ab-tnum ab-small">{f.createdAt ? moment(f.createdAt).format('D MMM, HH:mm') : ''}</td>
                      <td>{f.direction === 'outbound' ? 'Sent' : 'Received'}</td>
                      <td className="pr-mono">{f.remoteNumber}</td>
                      <td className="n">{f.pages ?? ''}</td>
                      <td>
                        <Pill tone={f.status === 'failed' ? 'crit' : f.status === 'pending' ? 'warn' : 'good'}>{f.status.charAt(0).toUpperCase() + f.status.slice(1)}</Pill>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              {fax.isError ? 'The fax log could not be read.' : 'No faxes.'}
            </p>
          )}
        </Panel>
      ) : null}
      {inboxAllowed ? <PersonInbox ctx={ctx} /> : null}
      {inboxOn ? (
        <Panel title="Inbox report for them">
          {inbox.isPending ? (
            <SkelBlock rows={2} />
          ) : agentRow ? (
            <div className="pp-strip" data-testid="person-inbox-report">
              <div>
                <span>Conversations</span>
                <b>{fmtN(agentRow.conversations)}</b>
              </div>
              <div>
                <span>Resolved</span>
                <b>{fmtN(agentRow.resolved)}</b>
              </div>
              <div>
                <span>First reply</span>
                <b>{agentRow.first_reply_avg_s == null ? 'None' : mmss(agentRow.first_reply_avg_s)}</b>
              </div>
              <div>
                <span>CSAT</span>
                <b>{agentRow.csat_avg == null ? 'None' : `${Number(agentRow.csat_avg).toFixed(1)} / 5`}</b>
              </div>
            </div>
          ) : (
            <p className="ab-muted" style={{ margin: 0 }}>
              No conversations handled by {own ? 'you' : first} in these dates.
            </p>
          )}
        </Panel>
      ) : null}
      <Sources>
        {exact
          ? 'SMS figures from the texts-by-person report (report/sms/by-person: sent, delivered, failed, received on their numbers, cost); the day chart and latest texts from the SMS log'
          : `From the SMS log (texts whose sender name is ${name}: the log has no person filter, so the latest ${fmtN(SMS_LIMIT)} texts in these dates are read and matched by name)`}
        {hasFax ? ', the fax ledger (rows with this person’s user id)' : ''}
        {inboxAllowed ? ', the Inbox’s own conversation filter (assigned to them, by status; meta counts)' : ''}
        {inboxOn ? ' and the inbox report’s per-agent rows' : ''}.
      </Sources>
    </>
  );
};

/* ======================================================================== Captain */

interface CopilotPerson {
  user_uuid: string | null;
  requests: number;
  ok: number;
  failed: number;
  by_action: Record<string, number>;
  cards_shown: number;
  cards_up: number;
  cards_down: number;
  last_at: string | null;
}

interface CopilotByPerson {
  user_uuid: string | null;
  by_day?: { day?: string; date?: string; requests?: number; count?: number; ok?: number; failed?: number }[];
}

const ACTION: Record<string, string> = {
  suggest_reply: 'Suggested replies (Inbox)',
  summary: 'Conversation summary (Inbox)',
  ask: 'Ask Copilot (on a call)',
  recap: 'Call summary (after a call)',
  chat: 'Copilot chat',
  rewrite: 'Rewrite',
  suggest_replies: 'Suggested replies (Messenger)',
  chat_ask: 'Ask Copilot (Messenger)',
};

export const CaptainTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, own, reach, range, first } = ctx;
  /* The owner reads everyone's use; anyone else only their own (the server enforces the same). */
  const owner = reach === 'company';
  const allowed = owner || own;
  /* Use by day for one person (by_person[].by_day[]), once captain-api says it has it. */
  const captainCaps = useCaptainCapabilities();
  const analyticsCaps = useAnalyticsCapabilities();
  const perPerson = captainCaps.has('captain-copilot-person') || analyticsCaps.has('captain-copilot-person');
  const report = useCaptainRangeReport<{ people?: CopilotPerson[]; by_person?: CopilotByPerson[]; measured_since?: string | null }>(
    'captain-copilot',
    'copilot',
    { from: range.body.from, to: range.body.to, tz: range.body.tz },
    { extra: { ...(owner ? {} : { mine: true }), ...(perPerson ? { user_uuids: [uuid] } : {}) }, enabled: allowed },
  );
  const days = useMemo(() => {
    if (!perPerson) return null;
    const list = Array.isArray(report.data?.by_person) ? report.data!.by_person! : [];
    const mine = list.find((x) => String(x.user_uuid || '') === uuid) || (own && !owner ? list[0] : undefined);
    const count = new Map<string, { ok: number; failed: number }>();
    (mine?.by_day || []).forEach((d) => {
      const k = String(d.day || d.date || '').slice(0, 10);
      if (!k) return;
      const total = Number(d.requests ?? d.count ?? 0) || 0;
      const failed = Number(d.failed) || 0;
      count.set(k, { ok: Math.max(0, Number(d.ok ?? total - failed) || 0), failed });
    });
    return daysIn(range.value.from, range.value.to).map((d) => ({ label: dayLabel(d), ok: count.get(d)?.ok || 0, failed: count.get(d)?.failed || 0 }));
  }, [perPerson, report.data, uuid, own, owner, range.value.from, range.value.to]);
  const p = useMemo(() => {
    const people = Array.isArray(report.data?.people) ? report.data!.people! : [];
    return people.find((x) => String(x.user_uuid || '') === uuid) || (own && !owner ? people[0] || null : null);
  }, [report.data, uuid, own, owner]);

  useExportRows(
    own ? 'my-copilot' : 'person-copilot',
    ['Feature', 'Answered requests'],
    p ? Object.entries(p.by_action || {}).map(([k, v]) => [ACTION[k] || k, v]) : null,
  );

  if (!allowed)
    return (
      <EmptyState title="Copilot use by person is for the account owner" icon="brain">
        Only the account owner sees how each person uses Copilot; the server gives anyone else their own use only. {first} can see theirs on My Copilot.
      </EmptyState>
    );
  if (!report.ready || report.isPending) return <SkelBlock rows={4} label="Loading Copilot use…" />;
  if (!report.on)
    return (
      <NeedsNote>
        How each person uses Copilot is counted by the Captain Copilot report on the server (captain-api reports/copilot), which this server does not have yet.
      </NeedsNote>
    );
  if (report.isError) return <EmptyState title="Could not load Copilot use">Try again in a moment.</EmptyState>;
  const ask = p ? (p.by_action?.ask || 0) + (p.by_action?.chat_ask || 0) + (p.by_action?.chat || 0) : 0;
  return (
    <>
      <Kpis
        items={[
          { label: 'Copilot requests', icon: 'brain', value: fmtN(p?.requests || 0), sub: `${fmtN(p?.failed || 0)} failed` },
          { label: 'Cards shown', icon: 'spark', value: fmtN(p?.cards_shown || 0), sub: 'live suggestions on calls' },
          { label: 'Marked helpful', icon: 'check', value: fmtN(p?.cards_up || 0), sub: ofShare(p?.cards_up || 0, p?.cards_shown || 0, 'of shown', 'none shown yet') },
          { label: 'Rewrites', icon: 'note', value: fmtN(p?.by_action?.rewrite || 0) },
          { label: 'Questions asked', icon: 'chat', value: fmtN(ask), sub: 'on calls and in Messenger' },
          { label: 'Last used', icon: 'clock', value: p?.last_at ? moment(p.last_at).format('D MMM, HH:mm') : 'Not in these dates' },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="What it was used for" flush>
          {p && Object.keys(p.by_action || {}).length ? (
            <div className="ab-tw">
              <table className="ab-table" data-testid="person-copilot">
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th className="n">Answered requests</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(p.by_action)
                    .sort((a, b) => b[1] - a[1])
                    .map(([k, v]) => (
                      <tr key={k}>
                        <td>{ACTION[k] || k}</td>
                        <td className="n">{fmtN(v)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
              No Copilot use in these dates.
            </p>
          )}
        </Panel>
        {days ? (
          <Panel title="Copilot by day">
            {days.some((d) => d.ok || d.failed) ? (
              <div data-testid="person-copilot-days">
                <StackBars
                  data={days}
                  keys={[
                    { key: 'ok', label: 'Answered' },
                    { key: 'failed', label: 'Failed' },
                  ]}
                  height={170}
                />
              </div>
            ) : (
              <p className="ab-muted ab-small" style={{ margin: 0 }}>
                No Copilot use in these dates.
              </p>
            )}
          </Panel>
        ) : (
          <Panel title="Copilot by day" right={<NeedsBackend why="The Copilot report gives one row per person for the whole range, and days only for everyone together. Use by day for one person needs a per-person day series (by_person[].by_day[])." />}>
            <p className="ab-muted ab-small" style={{ margin: 0 }}>
              Day-by-day use is counted for everyone together only, so it is not shown for one person.
            </p>
          </Panel>
        )}
      </div>
      <Sources>From the Copilot usage log (captain-api reports/copilot: one row per person with requests, cards shown, marked helpful, by feature and last used{days ? '; by day from its per-person day series' : ''}).</Sources>
    </>
  );
};

/* ======================================================================== Meetings */

interface MeetingsReport {
  by_host: { user_uuid: string; name?: string; meetings: number; minutes: number; recorded?: number; participants?: number }[];
  /* The meetings themselves, scoped by host (CONTRACT-backend-gaps.md item 8); older servers send counts only. */
  rows?: { id: string; title?: string; host_uuid: string; start: string; end?: string | null; minutes?: number; participants?: number; recorded?: boolean | number }[];
  by_day?: { day?: string; date?: string; meetings?: number; count?: number; minutes?: number }[];
}

export const MeetingsTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, own, first } = ctx;
  const caps = useAnalyticsCapabilities();
  const on = caps.has('meetings-report');
  const q = useQuery({ ...serverReportQuery<MeetingsReport>('meetings-report', meetingsReport, { ...ctx.range.body, interval: ctx.range.interval, user_uuids: [uuid] }), enabled: on });
  const report = { on, ready: caps.ready, data: on ? q.data : undefined, isPending: on && q.isPending, isError: q.isError };
  const host = useMemo(() => (report.data?.by_host || []).find((h) => String(h.user_uuid) === uuid) || null, [report.data, uuid]);
  const listed = Array.isArray(report.data?.rows);
  const rows = useMemo(
    () => (report.data?.rows || []).filter((r) => String(r.host_uuid) === uuid).sort((a, b) => String(b.start).localeCompare(String(a.start))),
    [report.data, uuid],
  );
  const byDay = useMemo(() => {
    if (!listed) return [];
    const count = new Map<string, number>();
    rows.forEach((r) => {
      const k = dayOf(r.start);
      count.set(k, (count.get(k) || 0) + 1);
    });
    return daysIn(ctx.range.value.from, ctx.range.value.to).map((d) => ({ label: dayLabel(d), meetings: count.get(d) || 0 }));
  }, [listed, rows, ctx.range.value.from, ctx.range.value.to]);
  const recorded = listed ? rows.filter((r) => Boolean(Number(r.recorded) || r.recorded === true)).length : Number(host?.recorded) || 0;
  const people = listed ? rows.reduce((s, r) => s + (Number(r.participants) || 0), 0) : Number(host?.participants) || 0;
  /* A head count the server sent (or no meetings at all, which is 0); older servers send no participants. */
  const peopleCounted = listed ? !rows.length || rows.some((r) => r.participants != null) : !host || host.participants != null;
  useExportRows(
    own ? 'my-meetings' : 'person-meetings',
    listed ? ['Started', 'Title', 'Minutes', 'Participants', 'Recorded'] : ['Hosted', 'Minutes', 'Recorded'],
    !host && !listed
      ? null
      : listed
        ? rows.map((r) => [r.start, r.title || '', Number(r.minutes) || 0, Number(r.participants) || 0, Number(r.recorded) || r.recorded === true ? 'Yes' : 'No'])
        : [[host!.meetings, Number(host!.minutes) || 0, host!.recorded ?? '']],
  );
  if (!report.ready || report.isPending) return <SkelBlock rows={3} label="Loading meetings…" />;
  if (!report.on)
    return <NeedsNote>Meetings per host come from the meetings report (video report/meetings by_host), which this server does not have yet.</NeedsNote>;
  if (report.isError) return <EmptyState title="Could not load meetings">Try again in a moment.</EmptyState>;
  return (
    <>
      <Kpis
        items={[
          { label: 'Hosted', icon: 'video', value: fmtN(host?.meetings ?? rows.length), sub: 'meetings they hosted' },
          { label: 'Meeting time', icon: 'clock', value: hhmm((Number(host?.minutes) || 0) * 60), sub: 'in meetings they hosted' },
          { label: 'Participants', icon: 'users', value: peopleCounted ? fmtN(people) : 'Not counted', sub: people && (host?.meetings || rows.length) ? `${(people / (host?.meetings || rows.length)).toFixed(1)} a meeting` : '' },
          { label: 'Recorded', icon: 'rec', value: fmtN(recorded) },
        ]}
      />
      {listed ? (
        <div className={byDay.length > 1 ? 'ab-cols2' : ''}>
          {byDay.length > 1 ? (
            <Panel title="Meetings hosted, by day">
              <StackBars data={byDay} keys={[{ key: 'meetings', label: 'Meetings' }]} height={170} />
            </Panel>
          ) : null}
          <Panel title={`Meetings ${own ? 'you' : first} hosted (${fmtN(rows.length)})`} flush>
            {rows.length ? (
              <div className="ab-tw">
                <table className="ab-table" data-testid="person-meetings">
                  <thead>
                    <tr>
                      <th>Started</th>
                      <th>Title</th>
                      <th className="n">Length</th>
                      <th className="n">People</th>
                      <th>Recorded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 25).map((r) => (
                      <tr key={r.id}>
                        <td className="ab-tnum ab-small">{moment(r.start).format('D MMM, HH:mm')}</td>
                        <td className="wrap-sm">{r.title || <span className="ab-muted">Untitled</span>}</td>
                        <td className="n">{r.minutes == null ? '' : hhmm(Number(r.minutes) * 60)}</td>
                        <td className="n">{r.participants ?? ''}</td>
                        <td>{Number(r.recorded) || r.recorded === true ? <Pill tone="good">Yes</Pill> : <span className="ab-muted">No</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="ab-muted" style={{ padding: '12px 16px', margin: 0 }}>
                No meetings hosted by {own ? 'you' : first} in these dates.
              </p>
            )}
          </Panel>
        </div>
      ) : (
        <Panel title="Meetings" right={<NeedsBackend why="The meetings report gives counts per host. The meeting list returns only the viewer’s own meetings, so listing another person’s meetings needs the report’s meeting rows (rows[] by host) on the server." />}>
          <p className="ab-muted ab-small" style={{ margin: 0 }}>
            {own ? (
              <>
                Your meetings, one by one, are under <Link to="/video/past-meetings">Video › Past meetings</Link>.
              </>
            ) : (
              `The meeting list cannot be read for ${first} yet, so only the counts above are shown.`
            )}
          </p>
        </Panel>
      )}
      <Sources>
        {listed
          ? 'From the meetings report for this host (video report/meetings with user_uuids: counts by host and each meeting they hosted).'
          : 'Counts from the meetings report (by_host, for this person’s user id).'}
      </Sources>
    </>
  );
};
