import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { DUTY_LABEL } from '@/lib/agent-duty';
import { downloadCsv } from '@/lib/csv-download';
import { describeTargets } from '@/lib/queue-series';
import { LineGoal, StackBars } from '../kit/charts';
import { fmtN, fmtP, hhmm, mmss } from '../kit/format';
import { analyticsDates } from '../kit/range';
import { EmptyState, Kpis, Panel, Pill, SkelBlock, SlPill, Timer, type KpiProps, type Tone } from '../kit/ui';
import { goalTone, useAnalyticsTargets } from '../data/targets';
import { STATE_LABEL, STATE_ORDER, STATE_TONE, personNow, type StateKey } from '../phone/presence-model';
import { useWfBreaks, useWfClock, useWfSummary } from '../workforce/data';
import { EMPTY_DAY, useAgentDay } from './monitor-agent-day';
import { PersonName } from './monitor-cells';
import { type LiveRow, type MonQueue, type PeopleIndex } from './monitor-model';
import { queueNow, type QueueFeed } from './monitor-queue';
import {
  ABANDON_CEILING_PCT,
  buildAlerts,
  byQueue,
  hoursSoFar,
  workTotals,
  type AgentLive,
  type QueueLive,
} from './monitor-report-model';

/* Monitoring › Live report: the contact centre right now and today so far,
   measured the way the industry measures it - service level against each
   queue's own goal, speed of answer, abandon rate, handle time, occupancy -
   with what needs attention now at the top, each queue in a row, today hour
   by hour, and a scorecard for every agent.

   Sources, and how fresh each is:
    - who is on what, callers waiting, longest wait: the live call board and
      presence (socket, live);
    - on duty / on break and its reason: the duty list (pushed on change);
    - queue figures today: the queue report's service-level series, every 30 s;
    - agent time today (talk, wrap-up, break, occupancy, handled): the
      agent-day summary from the duty history, every 60 s;
    - missed calls per agent: the agents report, every 30 s.
   A source that does not answer says so where its figures would be. */

const SERIES_MS = 30_000;
const SUMMARY_MS = 60_000;
const PAGE = 48;

const useTick = (ms: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
};

type SortKey = 'now' | 'name' | 'handled' | 'aht' | 'talk' | 'wrap' | 'occ' | 'brk' | 'signed' | 'missed';
const FIRST_DOWN: SortKey[] = ['handled', 'aht', 'talk', 'wrap', 'occ', 'brk', 'signed', 'missed'];
const ON_CALL: StateKey[] = ['call', 'ringing', 'hold'];

const Defs = () => (
  <details className="mon-defs" data-testid="mon-report-defs">
    <summary>
      <Ic n="book" size={13} />
      How these figures are worked out
    </summary>
    <dl>
      <dt>Service level</dt>
      <dd>Calls answered within the queue&apos;s goal (for example 80% within 20 s) ÷ calls that can be judged: answered calls with a recorded wait plus callers who hung up after the short-abandon floor. Each queue is judged against its own goal.</dd>
      <dt>Average speed of answer (ASA)</dt>
      <dd>Total time answered callers waited ÷ answered calls.</dd>
      <dt>Abandon rate</dt>
      <dd>Callers who hung up while waiting ÷ calls offered. Hang-ups inside the queue&apos;s short-abandon floor are not counted. Above {ABANDON_CEILING_PCT}% is flagged.</dd>
      <dt>Offered</dt>
      <dd>Every call that reached a queue today: answered, abandoned, or sent on to voicemail, a menu or another number.</dd>
      <dt>Average handle time (AHT)</dt>
      <dd>(Talk time + wrap-up time) ÷ handled calls.</dd>
      <dt>Occupancy</dt>
      <dd>(Talk + wrap-up) ÷ (talk + wrap-up + free time on duty). Break time is left out. The goal comes from Analytics › Settings › Targets.</dd>
      <dt>Missed</dt>
      <dd>Incoming calls that rang the agent and were not answered.</dd>
      <dt>Needs attention</dt>
      <dd>A caller waiting longer than the queue&apos;s goal, callers waiting with nobody free, a service level under goal, an abandon rate over {ABANDON_CEILING_PCT}%, an agent taken off the queues for unanswered calls, a break over its allowance, and a call longer than twice today&apos;s handle time (at least 10 min).</dd>
    </dl>
  </details>
);

export const LiveReportView = ({
  people,
  rows,
  queues,
  presence,
  active,
  feed,
}: {
  people: PeopleIndex;
  rows: LiveRow[];
  queues: MonQueue[];
  presence: any[];
  active: any[];
  feed: QueueFeed;
}) => {
  const nowMs = useTick(5_000);
  const { targets } = useAnalyticsTargets();
  const occGoal = targets.occupancyTargetPct;

  /* ---- queues: today from the series report, now from the live board ---- */
  const callQueues = useMemo(() => queues.filter((q) => q.kind === 'queue'), [queues]);
  const today = analyticsDates('Today');
  const series = useQueueSeries(today, {
    granularity: 'hour',
    queueUuids: callQueues.map((q) => q.id),
    enabled: callQueues.length > 0,
    refetchMs: SERIES_MS,
  });
  const seriesById = useMemo(() => byQueue(series.data?.queues), [series.data]);
  const totals = series.data?.totals?.totals || null;
  const seriesFailed = series.isError && !series.data;
  const seriesWait = callQueues.length > 0 && series.isPending;

  const qLive: QueueLive[] = useMemo(
    () =>
      callQueues.map((q) => {
        const n = queueNow(q, rows, feed, presence, active);
        const s = seriesById.get(q.id);
        return {
          id: q.id,
          name: q.name,
          goalPercent: q.target?.percent ?? s?.target.percent ?? null,
          goalSeconds: q.target?.seconds ?? s?.target.seconds ?? null,
          waiting: n.waiting.length,
          longestWaitS: n.longest ? Math.max(0, (nowMs - n.longest) / 1000) : null,
          free: n.free,
          onCalls: n.onCalls.length,
          today: s?.totals || null,
        };
      }),
    [callQueues, rows, feed, presence, active, seriesById, nowMs],
  );
  const goal = describeTargets(callQueues.map((q) => q.target).filter(Boolean) as any);
  const waitingNow = qLive.reduce((n, q) => n + q.waiting, 0);
  const longest = qLive.reduce<number | null>((m, q) => (q.longestWaitS !== null && (m === null || q.longestWaitS > m) ? q.longestWaitS : m), null);
  const minGoalS = qLive.reduce<number | null>((m, q) => (q.goalSeconds && (m === null || q.goalSeconds < m) ? q.goalSeconds : m), null);

  /* ---- people: live state + duty + today's time ---- */
  const clock = useWfClock();
  const summary = useWfSummary(clock.today, clock.today, clock.tz, { refetchMs: SUMMARY_MS });
  const breaks = useWfBreaks(clock.today, clock.today, clock.tz);
  const duty = useAgentDuty();
  const day = useAgentDay(people);

  const sumByUser = useMemo(() => {
    const m = new Map<string, any>();
    (summary.rows as any[]).forEach((r) => m.set(String(r.user_uuid), r));
    return m;
  }, [summary.rows]);
  const openBreak = useMemo(() => {
    const m = new Map<string, { over: number; reason: string }>();
    (breaks.rows || []).forEach((b) => b.ended === null && m.set(String(b.user_uuid), { over: Number(b.over_by_s) || 0, reason: String(b.reason || '') }));
    return m;
  }, [breaks.rows]);

  const agents = useMemo(
    () =>
      people.list.map((p) => {
        const now = personNow(p.ext, presence, active);
        const d = (p.uuid && duty.byUser?.[p.uuid]) || null;
        const w = (p.uuid && sumByUser.get(p.uuid)) || null;
        const a = (p.ext && day.byExt.get(p.ext)) || null;
        const row = now.call ? rows.find((r) => r.call === now.call) || null : null;
        const callSince = row?.clock ?? (now.sinceKind === 'call' ? now.since : null);
        const t = workTotals(w ? [w] : []);
        return { p, now, duty: d, w, t, a, row, callSince };
      }),
    [people.list, presence, active, duty.byUser, sumByUser, day.byExt, rows],
  );
  type Agent = (typeof agents)[number];
  const queueAgents = agents.filter((x) => x.duty && (Number(x.duty.queues) || 0) > 0);
  const [who, setWho] = useState<'queue' | 'all' | null>(null);
  const scope = who ?? (queueAgents.length ? 'queue' : 'all');
  const scoped = scope === 'queue' ? queueAgents : agents;

  const team = useMemo(() => workTotals(scoped.map((x) => x.w).filter(Boolean)), [scoped]);
  const onDuty = scoped.filter((x) => x.duty?.duty === 'on_duty');
  const onBreak = scoped.filter((x) => x.duty?.duty === 'on_break');
  const talking = scoped.filter((x) => ON_CALL.includes(x.now.key));
  const freeNow = scoped.filter((x) => x.now.key === 'available' && x.duty?.duty !== 'on_break' && x.duty?.duty !== 'off_duty');
  const missed = scoped.reduce((n, x) => n + (x.a?.missed || 0), 0);

  const alerts = buildAlerts({
    queues: qLive,
    agents: scoped.map(
      (x): AgentLive => ({
        key: x.p.uuid || x.p.ext,
        name: x.p.name,
        callS: x.callSince ? (nowMs - x.callSince) / 1000 : null,
        breakOverS: (x.p.uuid && openBreak.get(x.p.uuid)?.over) || 0,
        breakReason: (x.p.uuid && openBreak.get(x.p.uuid)?.reason) || x.duty?.reason || '',
        stopped: Boolean(x.duty?.missed_too_many),
        noAnswer: Number(x.duty?.no_answer_count) || 0,
      }),
    ),
    ahtS: team.aht,
    nearGoalPts: targets.nearGoalPts,
  });

  /* ---- tiles ---- */
  const qv = (v: ReactNode) => (seriesWait ? 'Loading' : seriesFailed || !callQueues.length ? 'Not available' : v);
  const wv = (v: ReactNode) => (summary.isPending ? 'Loading' : summary.isError ? 'Not available' : v);
  const slTone = goalTone(totals?.service_level_percent, goal.percent, targets.nearGoalPts) as Tone;
  const occTone: Tone = team.occupancy === null ? '' : team.occupancy > 95 ? 'warn' : (goalTone(team.occupancy, occGoal, targets.nearGoalPts) as Tone);
  const sentOn = totals ? (totals.flow_outs ?? 0) + totals.voicemail : 0;
  const serviceTiles: KpiProps[] = [
    {
      label: 'Service level',
      icon: 'target',
      value: qv(fmtP(totals?.service_level_percent, 0, 'No calls yet')),
      tone: slTone,
      sub: seriesFailed ? 'the queue report did not answer' : `goal ${goal.text}`,
      tip: 'Answered within the goal ÷ calls that can be judged, summed over every queue today.',
    },
    {
      label: 'Speed of answer',
      icon: 'bolt',
      value: qv(totals?.asa_seconds == null ? '0:00' : mmss(totals.asa_seconds)),
      sub: 'average wait before an answer',
    },
    {
      label: 'Abandon rate',
      icon: 'hangup',
      value: qv(fmtP(totals?.abandon_percent, 1, 'No calls yet')),
      tone: totals?.abandon_percent != null && totals.abandon_percent > ABANDON_CEILING_PCT ? 'warn' : '',
      sub: totals ? `${fmtN(totals.abandoned)} hung up · ${fmtN(totals.short_abandons)} short, not counted` : ' ',
    },
    {
      label: 'Offered today',
      icon: 'phone',
      value: qv(fmtN(totals?.offered)),
      sub: totals ? `${fmtN(totals.answered)} answered · ${fmtN(sentOn)} sent on` : ' ',
    },
    {
      label: 'Waiting now',
      icon: 'list',
      value: fmtN(waitingNow),
      tone: waitingNow ? 'warn' : '',
      sub: `${fmtN(qLive.reduce((n, q) => n + q.free, 0))} free in the queues`,
    },
    {
      label: 'Longest wait now',
      icon: 'alert',
      value: longest === null ? '0:00' : mmss(longest),
      tone: longest !== null && minGoalS !== null && longest > minGoalS ? 'crit' : longest ? 'warn' : '',
      sub: longest === null ? 'nobody waiting' : 'caller still waiting',
    },
  ];
  const peopleTiles: KpiProps[] = [
    {
      label: 'On duty now',
      icon: 'users',
      value: fmtN(onDuty.length),
      sub: `${fmtN(talking.length)} on calls · ${fmtN(freeNow.length)} free`,
    },
    {
      label: 'On break now',
      icon: 'pause',
      value: fmtN(onBreak.length),
      tone: onBreak.length && onBreak.length >= Math.max(1, onDuty.length) ? 'warn' : '',
      sub: onBreak.length ? Array.from(new Set(onBreak.map((x) => x.duty?.reason || 'Break'))).slice(0, 2).join(' · ') : 'nobody on a break',
    },
    {
      label: 'Occupancy today',
      icon: 'gauge',
      value: wv(fmtP(team.occupancy, 0, 'No time yet')),
      tone: occTone,
      sub: `goal ${occGoal}% · talk + wrap-up ÷ duty time`,
    },
    {
      label: 'Handle time (AHT)',
      icon: 'clock',
      value: wv(team.aht === null ? '0:00' : mmss(team.aht)),
      sub: 'talk + wrap-up per handled call',
    },
    {
      label: 'Handled today',
      icon: 'headset',
      value: wv(fmtN(team.calls)),
      sub: `${hhmm(team.talk)} talk · ${hhmm(team.wrap)} wrap-up`,
    },
    {
      label: 'Missed today',
      icon: 'miss',
      value: day.pending ? 'Loading' : day.failed ? 'Not available' : fmtN(missed),
      tone: !day.pending && missed ? 'warn' : '',
      sub: 'rang an agent, not answered',
    },
  ];

  /* ---- today by hour ---- */
  const nowHour = new Date(nowMs).getHours();
  const hours = useMemo(
    () =>
      hoursSoFar(series.data?.totals?.series || [], nowHour).map((b) => ({
        label: (b.bucket.split(' ')[1] || '').slice(0, 5),
        within: b.answered_within_target,
        later: Math.max(0, b.answered - b.answered_within_target),
        abandoned: b.abandoned,
        sl: b.service_level_percent,
      })),
    [series.data, nowHour],
  );

  /* ---- scorecard ---- */
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [sort, setSort] = useState<{ k: SortKey; d: 1 | -1 }>({ k: 'now', d: 1 });
  const nowRank = (x: Agent) => {
    if (ON_CALL.includes(x.now.key)) return STATE_ORDER.indexOf(x.now.key);
    if (x.duty?.duty === 'on_break') return 3.5;
    if (x.duty?.duty === 'off_duty' && x.now.key !== 'offline') return 6.5;
    return STATE_ORDER.indexOf(x.now.key);
  };
  const val = (x: Agent, k: SortKey): number | string => {
    if (k === 'name') return x.p.name.toLowerCase();
    if (k === 'now') return nowRank(x);
    if (k === 'handled') return x.t.calls;
    if (k === 'aht') return x.t.aht ?? -1;
    if (k === 'talk') return x.t.talk;
    if (k === 'wrap') return x.t.wrap;
    if (k === 'occ') return x.t.occupancy ?? -1;
    if (k === 'brk') return x.t.brk;
    if (k === 'signed') return x.t.signedIn;
    return x.a?.missed ?? 0;
  };
  const needle = q.trim().toLowerCase();
  const shown = scoped
    .filter((x) => !needle || x.p.name.toLowerCase().includes(needle) || x.p.ext.includes(needle))
    .sort((a, b) => {
      const x = val(a, sort.k);
      const y = val(b, sort.k);
      const by = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
      return by * sort.d || nowRank(a) - nowRank(b) || a.p.name.localeCompare(b.p.name);
    });
  const page = all ? shown : shown.slice(0, PAGE);

  const stateOf = (x: Agent): { label: string; tone: string; since: number | null } => {
    if (ON_CALL.includes(x.now.key)) return { label: STATE_LABEL[x.now.key], tone: STATE_TONE[x.now.key], since: x.callSince };
    if (x.duty?.duty === 'on_break') return { label: x.duty.reason ? `Break · ${x.duty.reason}` : 'On break', tone: 'warn', since: Number(x.duty.since) ? Number(x.duty.since) * 1000 : null };
    if (x.duty?.duty === 'off_duty' && x.now.key !== 'offline') return { label: DUTY_LABEL.off_duty, tone: 'mute', since: Number(x.duty.since) ? Number(x.duty.since) * 1000 : null };
    if (x.now.key === 'available') return { label: 'Free', tone: STATE_TONE.available, since: x.duty?.duty === 'on_duty' && Number(x.duty.since) ? Number(x.duty.since) * 1000 : null };
    return { label: STATE_LABEL[x.now.key], tone: STATE_TONE[x.now.key], since: null };
  };

  const sorter = (k: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => setSort((s) => ({ k, d: s.k === k ? (s.d === 1 ? -1 : 1) : FIRST_DOWN.includes(k) ? -1 : 1 }))}
      aria-label={`Sort by ${label}`}
    >
      {label}
      {sort.k === k ? (sort.d === 1 ? ' ↑' : ' ↓') : ''}
    </button>
  );
  const ariaSort = (k: SortKey) => (sort.k === k ? (sort.d === 1 ? 'ascending' : 'descending') : undefined);
  const wfig = (x: Agent, f: () => ReactNode) =>
    x.w ? f() : summary.isPending ? <span className="ab-skel ab-skel-v" aria-label="Loading" /> : <span className="ab-muted">0</span>;

  const exportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-');
    downloadCsv(
      `agent-scorecard-${stamp}`,
      ['Agent', 'Extension', 'Now', 'Handled', 'AHT (s)', 'Talk (s)', 'Wrap-up (s)', 'Occupancy %', 'Break (s)', 'Signed in (s)', 'Missed'],
      shown.map((x) => [
        x.p.name,
        x.p.ext,
        stateOf(x).label,
        x.t.calls,
        x.t.aht === null ? '' : Math.round(x.t.aht),
        Math.round(x.t.talk),
        Math.round(x.t.wrap),
        x.t.occupancy === null ? '' : x.t.occupancy.toFixed(1),
        Math.round(x.t.brk),
        Math.round(x.t.signedIn),
        (x.a || EMPTY_DAY).missed,
      ]),
    );
  };

  if (people.roster.isPending && !people.list.length) return <SkelBlock rows={6} label="Loading the live report…" />;

  return (
    <div className="mon-report" data-testid="mon-report">
      <h3 className="mon-rh">Queues today</h3>
      <div className="cck-block" data-testid="mon-report-service">
        <Kpis items={serviceTiles} />
      </div>
      <h3 className="mon-rh">People today</h3>
      <div className="cck-block" data-testid="mon-report-people">
        <Kpis items={peopleTiles} />
      </div>

      <Panel
        title={
          <>
            Needs attention now{' '}
            <span className="ab-small ab-muted">{alerts.length ? fmtN(alerts.length) : ''}</span>
          </>
        }
      >
        {alerts.length ? (
          <ul className="mon-alerts" data-testid="mon-report-alerts">
            {alerts.map((a) => (
              <li key={a.id} className={`mon-alert ${a.level}`} data-alert={a.id}>
                <Ic n={a.level === 'crit' ? 'alert' : 'eye'} size={14} />
                <span className="mon-who">
                  <b>{a.title}</b>
                  <small>{a.detail}</small>
                </span>
                {a.to ? (
                  <Link className="ab-btn sm" to={a.to}>
                    Open
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="ab-muted mon-allclear" data-testid="mon-report-alerts">
            <Ic n="check" size={14} /> Nothing needs attention right now.
          </p>
        )}
      </Panel>

      <Panel
        title="Queues right now and today"
        right={<span className="ab-small ab-muted">Now: live · today: every 30 s</span>}
        flush={qLive.length > 0}
      >
        {!callQueues.length ? (
          <EmptyState title="No call queues" icon="list">
            Queue figures appear once the company has a call queue.
          </EmptyState>
        ) : (
          <div className="ab-tw">
            <table className="ab-table mon-table mon-rqtable" data-testid="mon-report-queues">
              <thead>
                <tr>
                  <th>Queue</th>
                  <th className="n">Waiting</th>
                  <th className="n">Longest</th>
                  <th className="n" title="Free now · on calls now">
                    Agents
                  </th>
                  <th className="n">Offered</th>
                  <th className="n">Answered</th>
                  <th className="n" title="Callers who hung up waiting, and their share of offered">
                    Abandoned
                  </th>
                  <th>Service level</th>
                  <th className="n" title="Average speed of answer">
                    ASA
                  </th>
                </tr>
              </thead>
              <tbody>
                {qLive.map((x) => {
                  const t = x.today;
                  const late = x.longestWaitS !== null && x.goalSeconds !== null && x.longestWaitS > x.goalSeconds;
                  const none = seriesWait ? <span className="ab-skel ab-skel-v" aria-label="Loading" /> : <span className="ab-muted">0</span>;
                  return (
                    <tr key={x.id} data-queue={x.id}>
                      <td>
                        <span className="mon-who">
                          <b>{x.name}</b>
                          <small>{x.goalPercent !== null ? `Goal ${x.goalPercent}% within ${x.goalSeconds ?? 0} s` : 'No goal set'}</small>
                        </span>
                      </td>
                      <td className="n">{x.waiting ? <b className="mon-agmiss">{fmtN(x.waiting)}</b> : '0'}</td>
                      <td className="n">{x.longestWaitS === null ? '0:00' : <b className={late ? 'mon-agmiss' : undefined}>{mmss(x.longestWaitS)}</b>}</td>
                      <td className="n">
                        {fmtN(x.free)} free · {fmtN(x.onCalls)} on
                      </td>
                      <td className="n">{t ? fmtN(t.offered) : none}</td>
                      <td className="n">{t ? fmtN(t.answered) : none}</td>
                      <td className="n">{t ? `${fmtN(t.abandoned)} · ${fmtP(t.abandon_percent, 0, '0%')}` : none}</td>
                      <td>{t ? <SlPill value={t.service_level_percent} goal={x.goalPercent ?? goal.percent ?? 80} /> : seriesFailed ? <Pill>Not available</Pill> : none}</td>
                      <td className="n">{t?.asa_seconds == null ? (t ? '0:00' : none) : mmss(t.asa_seconds)}</td>
                    </tr>
                  );
                })}
              </tbody>
              {totals && qLive.length > 1 ? (
                <tfoot>
                  <tr>
                    <td>
                      <b>All queues</b>
                    </td>
                    <td className="n">{fmtN(waitingNow)}</td>
                    <td className="n">{longest === null ? '0:00' : mmss(longest)}</td>
                    <td className="n">
                      {fmtN(qLive.reduce((n, x) => n + x.free, 0))} free · {fmtN(qLive.reduce((n, x) => n + x.onCalls, 0))} on
                    </td>
                    <td className="n">{fmtN(totals.offered)}</td>
                    <td className="n">{fmtN(totals.answered)}</td>
                    <td className="n">
                      {fmtN(totals.abandoned)} · {fmtP(totals.abandon_percent, 0, '0%')}
                    </td>
                    <td>
                      <SlPill value={totals.service_level_percent} goal={goal.percent ?? 80} />
                    </td>
                    <td className="n">{totals.asa_seconds == null ? '0:00' : mmss(totals.asa_seconds)}</td>
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
        )}
        {seriesFailed && callQueues.length ? (
          <p className="ab-small ab-muted mon-rnote">The queue report did not answer, so today&apos;s queue figures are not shown. Waiting and agents are still live.</p>
        ) : null}
      </Panel>

      {callQueues.length ? (
        <div className="mon-rgrid">
          <Panel title="Calls by hour today">
            {seriesWait ? (
              <SkelBlock rows={4} label="Loading today by hour…" />
            ) : hours.length ? (
              <StackBars
                data={hours}
                keys={[
                  { key: 'within', label: 'Answered in goal' },
                  { key: 'abandoned', label: 'Abandoned' },
                  { key: 'later', label: 'Answered later' },
                ]}
                height={200}
              />
            ) : (
              <EmptyState title="No queue calls yet today" icon="chart" />
            )}
          </Panel>
          <Panel title="Service level by hour">
            {seriesWait ? (
              <SkelBlock rows={4} label="Loading today by hour…" />
            ) : hours.some((h) => h.sl !== null) ? (
              <LineGoal data={hours.filter((h) => h.sl !== null)} yKey="sl" label="Service level" goal={goal.percent} height={200} />
            ) : (
              <EmptyState title="Nothing to judge yet today" icon="chart" />
            )}
          </Panel>
        </div>
      ) : null}

      <Panel
        title={
          <>
            Agent scorecard today <span className="ab-small ab-muted">{fmtN(shown.length)}</span>
          </>
        }
        right={
          <span className="mon-agright">
            <label className="ab-fld">
              <span>Show</span>
              <select value={scope} onChange={(e) => setWho(e.target.value as 'queue' | 'all')} aria-label="Who to show">
                <option value="queue">Queue agents ({queueAgents.length})</option>
                <option value="all">Everyone ({agents.length})</option>
              </select>
            </label>
            <label className="pr-search">
              <Ic n="search" size={13} />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or extension" aria-label="Find an agent by name or extension" />
            </label>
            <button type="button" className="ab-btn sm" onClick={exportCsv} disabled={!shown.length} title="Download the scorecard as a CSV file">
              <Ic n="dl" size={12} />
              Export
            </button>
          </span>
        }
        flush={page.length > 0}
      >
        {!page.length ? (
          <EmptyState title="Nobody to show" icon="users">
            {scope === 'queue' ? 'Nobody is a member of a queue yet. Choose Everyone to see all people.' : 'Clear the search to see everyone.'}
          </EmptyState>
        ) : (
          <div className="ab-tw">
            <table className="ab-table mon-table mon-agtable" data-testid="mon-report-agents">
              <thead>
                <tr>
                  <th aria-sort={ariaSort('name')}>{sorter('name', 'Agent')}</th>
                  <th aria-sort={ariaSort('now')}>{sorter('now', 'Now')}</th>
                  <th className="n" aria-sort={ariaSort('handled')} title="Calls connected today">
                    {sorter('handled', 'Handled')}
                  </th>
                  <th className="n" aria-sort={ariaSort('aht')} title="(Talk + wrap-up) ÷ handled calls">
                    {sorter('aht', 'AHT')}
                  </th>
                  <th className="n" aria-sort={ariaSort('talk')}>{sorter('talk', 'Talk')}</th>
                  <th className="n" aria-sort={ariaSort('wrap')}>{sorter('wrap', 'Wrap-up')}</th>
                  <th className="n" aria-sort={ariaSort('occ')} title={`(Talk + wrap-up) ÷ duty time, goal ${occGoal}%`}>
                    {sorter('occ', 'Occupancy')}
                  </th>
                  <th className="n" aria-sort={ariaSort('brk')}>{sorter('brk', 'Break')}</th>
                  <th className="n" aria-sort={ariaSort('signed')}>{sorter('signed', 'Signed in')}</th>
                  <th className="n" aria-sort={ariaSort('missed')} title="Incoming calls that rang and were not answered">
                    {sorter('missed', 'Missed')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.map((x) => {
                  const st = stateOf(x);
                  const occT = goalTone(x.t.occupancy, occGoal, targets.nearGoalPts);
                  return (
                    <tr key={x.p.uuid || x.p.ext || x.p.name} data-person={x.p.ext} className={x.row ? 'mon-agon' : undefined}>
                      <td>
                        <PersonName person={x.p} ext={x.p.ext} sub={x.p.ext ? `Ext ${x.p.ext}` : 'No extension'} />
                      </td>
                      <td>
                        <span className="mon-who">
                          <Pill tone={st.tone} dot>
                            {st.label}
                          </Pill>
                          {st.since ? (
                            <small>
                              <Timer since={st.since} />
                            </small>
                          ) : null}
                        </span>
                      </td>
                      <td className="n">{wfig(x, () => fmtN(x.t.calls))}</td>
                      <td className="n">{wfig(x, () => (x.t.aht === null ? '0:00' : mmss(x.t.aht)))}</td>
                      <td className="n">{wfig(x, () => hhmm(x.t.talk))}</td>
                      <td className="n">{wfig(x, () => hhmm(x.t.wrap))}</td>
                      <td className="n">
                        {wfig(x, () =>
                          x.t.occupancy === null ? (
                            <span className="ab-muted">No time</span>
                          ) : (
                            <b className={occT === 'crit' ? 'mon-agmiss' : occT === 'warn' ? 'mon-warn' : undefined}>{fmtP(x.t.occupancy)}</b>
                          ),
                        )}
                      </td>
                      <td className="n">{wfig(x, () => hhmm(x.t.brk))}</td>
                      <td className="n">{wfig(x, () => hhmm(x.t.signedIn))}</td>
                      <td className="n">
                        {x.a ? x.a.missed ? <b className="mon-agmiss">{fmtN(x.a.missed)}</b> : '0' : day.pending ? <span className="ab-skel ab-skel-v" aria-label="Loading" /> : '0'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {shown.length > PAGE && !all ? (
              <div className="mon-more">
                <button type="button" className="ab-btn sm" onClick={() => setAll(true)}>
                  Show all {fmtN(shown.length)}
                </button>
              </div>
            ) : null}
          </div>
        )}
        {summary.isError ? (
          <p className="ab-small ab-muted mon-rnote">Today&apos;s agent time could not be loaded; the status column is still live.</p>
        ) : null}
      </Panel>

      <p className="ab-small ab-muted mon-rnote" data-testid="mon-report-sources">
        Live: who is on what, callers waiting and duty. Every 30 s: queue figures and missed calls. Every 60 s: agent time, from the duty history ({clock.zoneLabel || clock.tz}).
      </p>
      <Defs />
    </div>
  );
};
