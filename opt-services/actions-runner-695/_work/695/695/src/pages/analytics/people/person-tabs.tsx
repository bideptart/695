import { useCallback, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAgentDay } from '@/hooks/use-agent-day';
import { useQueueSeries } from '@/hooks/use-queue-series';
import { serviceLevelTargetOf } from '@/lib/queue-service-target';
import { breakFigures, breakInWindow, datesBetween, hm, occupancyTotals, rangeWindow, type SummaryRowLike } from '@/lib/workforce-analytics';
import { useAnalyticsCapabilities } from '../capabilities';
import { useAnalyticsTargets } from '../data/targets';
import { Donut, HBars, LineGoal, SERIES } from '../kit/charts';
import { fmtN, fmtP, fmtPhone, fmtTalk, hhmm, mmss, pct } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, Legend, Meter, Panel, Pill, SampleNote, SkelBlock, Timer } from '../kit/ui';
import CallDetails from '../phone/call-details';
import CallsTable from '../phone/calls-table';
import { useScopedPeople } from '../reach';
import { STATE_LABEL, STATE_TONE, isMemberOf } from '../phone/presence-model';
import { ActPill, DutyNow, ExpPill, SwatchLegend, Timeline, blockSegs, type Seg, type TimelineRow } from '../workforce/parts';
import { useWfBreaks, useWfSummary } from '../workforce/data';
import { BUCKET_LABEL } from '@/lib/workforce-analytics';
import { ahtOf, queueIdOf, todayBody, useCallsUsers, usageOf, usePersonCallRows, type Usage } from './data';
import { MonitorButtons, type PersonCtx } from './person-ctx';
import { NeedsBackend, NeedsNote, Sources, clockOf, clockOnDay, minuteOf, sinceText, stampOf } from './parts';
import { MissedToReturn, MonitoredBy } from './person-tabs-extra';
import { useCallsRings, type RingRow } from '../data/gap-reports';

/* Today, Calls, Performance and Queues of a person's page. */

const sideName = (s: any) => String(s?.name || '').trim() || fmtPhone(s?.number) || String(s?.extension || '').trim() || 'an unknown number';

/** One line per call, in the words of the prototype's events list. */
const callEvent = (r: any, ext: string) => {
  const dir = String(r?.direction || '').toLowerCase();
  const outcome = String(r?.outcome || '').toLowerCase();
  const talk = Number(r?.talk_seconds) || 0;
  const queue = r?.route?.name && String(r?.route?.type || '').toUpperCase() === 'QUEUE' ? ` (${r.route.name})` : '';
  if (dir === 'internal') {
    const other = String(r?.from?.extension || '') === ext ? r?.to : r?.from;
    return talk ? `Internal call with ${sideName(other)} · ${mmss(talk)}` : `Internal call with ${sideName(other)}, not answered`;
  }
  if (dir === 'out') return talk ? `Called ${sideName(r?.to)} · ${mmss(talk)}` : `Called ${sideName(r?.to)}, no answer`;
  if (outcome === 'voicemail') return `Voicemail left by ${sideName(r?.from)}`;
  if (talk && outcome === 'answered') return `Answered a call from ${sideName(r?.from)}${queue} · ${mmss(talk)}`;
  return `Missed a call from ${sideName(r?.from)}${queue}`;
};

const answered = (r: any) => (Number(r?.talk_seconds) || 0) > 0;

/* The Duty lane from duty history (by half hour) with every break on a thin line,
   or null when the day has neither. Shared by Today and Workforce. With `day`
   (YYYY-MM-DD in tz) a break that began on an earlier day is drawn from the
   day's start, and its tip gives the date it began. */
export const dutyHistoryRow = (
  intervalRows: any[],
  myBreaks: { started: number; ended?: number | null; seconds?: number; reason?: string | null }[],
  uuid: string,
  tz: string,
  day?: string,
): TimelineRow | null => {
  const win = day ? rangeWindow(day, day, tz) : null;
  const dutySegs: Seg[] = intervalRows
    .filter((r: any) => String(r.user_uuid) === uuid)
    .map((r: any) => {
      const a = minuteOf(Number(r.start), tz);
      const b = minuteOf(Number(r.end), tz);
      if (a === null || b === null) return null;
      const onDuty = Number(r.on_duty_s) || 0;
      const brk = Number(r.break_s) || 0;
      const signed = Number(r.signed_in_s) || 0;
      const color = brk > onDuty ? 'var(--brk)' : onDuty > 0 ? 'var(--ab-s1)' : signed > 0 ? 'var(--ink-4)' : '';
      if (!color) return null;
      return {
        start: a,
        end: b <= a ? 24 * 60 : b,
        color,
        tip: `${hm(a)}–${hm(b <= a ? 24 * 60 : b)}\nOn duty ${Math.round(onDuty / 60)} min · on break ${Math.round(brk / 60)} min · signed in ${Math.round(signed / 60)} min`,
      };
    })
    .filter(Boolean) as Seg[];
  const breakSegs: Seg[] = myBreaks
    .map((b) => {
      if (win && day) {
        const part = breakInWindow({ started: b.started, ended: b.ended ?? null, seconds: Number(b.seconds) || 0 }, win);
        if (part.end <= part.start) return null;
        const a = (part.start - win.start) / 60000;
        const e = Math.min(24 * 60, (part.end - win.start) / 60000);
        const from = clockOnDay(b.started, tz, day);
        const to = b.ended ? clockOnDay(b.ended, tz, day) : 'now';
        return { start: a, end: Math.max(e, a + 1), color: 'var(--brk)', tip: `${b.reason || 'Break'} ${from}–${to}${part.carried ? '\nBegan on an earlier day; drawn from midnight' : ''}` };
      }
      const a = minuteOf(b.started, tz);
      const e = minuteOf(b.ended || Date.now(), tz);
      if (a === null || e === null) return null;
      return { start: a, end: Math.max(e, a + 1), color: 'var(--brk)', tip: `${b.reason || 'Break'} ${clockOf(b.started, tz)}–${b.ended ? clockOf(b.ended, tz) : 'now'}` };
    })
    .filter(Boolean) as Seg[];
  if (!dutySegs.length && !breakSegs.length) return null;
  return {
    key: 'duty',
    label: 'Duty',
    sub: 'duty history',
    lines: [
      { segs: dutySegs, name: 'Duty, by half hour' },
      ...(breakSegs.length ? [{ segs: breakSegs, thin: true, name: 'Break' }] : []),
    ],
  };
};

/* ======================================================================== Today */

interface Ev {
  at: number;
  text: string;
  color: string;
  call?: string;
}

export const TodayTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, clock, codes, wfOn, schedToday, now, duty, rta, own, monitor, name, ext } = ctx;
  const { targets } = useAnalyticsTargets();
  const today = clock.today;
  const tz = clock.tz;
  const summary = useWfSummary(today, today, tz, { refetchMs: 60000 });
  const s = (summary.rows as SummaryRowLike[]).find((r) => String(r.user_uuid) === uuid) || null;
  const breaks = useWfBreaks(today, today, tz);
  const myBreaks = useMemo(() => breaks.rows.filter((b) => String(b.user_uuid) === uuid).sort((a, b) => a.started - b.started), [breaks.rows, uuid]);
  const intervals = useAgentDay('intervals', { date_from: today, date_to: today, timezone: tz, user_uuids: [uuid] });
  const body = useMemo(() => todayBody(), []);
  const usage = useCallsUsers(body);
  /* A person the report has no row for made no calls today. */
  const mine = usage.on && !usage.isPending && !usage.isError ? usage.byUser.get(uuid) || usageOf({}) : null;
  const calls = usePersonCallRows(uuid, body, { pages: 3 });
  const [all, setAll] = useState(false);
  const [params, setParams] = useSearchParams();
  const openId = params.get('call') || '';
  const openCall = useCallback(
    (id: string) => {
      const p = new URLSearchParams(params);
      p.set('call', id);
      setParams(p);
    },
    [params, setParams],
  );
  const closeCall = useCallback(() => {
    const p = new URLSearchParams(params);
    p.delete('call');
    setParams(p, { replace: true });
  }, [params, setParams]);

  const occ = s ? occupancyTotals([s]) : null;
  /* The summary's rule: a break counts on the day it began; one carried over from an earlier day adds only today's minutes. */
  const dayBreaks = useMemo(() => breakFigures(myBreaks, rangeWindow(today, today, tz)), [myBreaks, today, tz]);
  const overBreaks = dayBreaks.over;

  /* The timeline: published schedule, duty by half hour with every break, and calls. */
  const lanes: TimelineRow[] = useMemo(() => {
    const out: TimelineRow[] = [];
    if (wfOn && schedToday?.published) out.push({ key: 'sched', label: 'Scheduled', sub: 'published', lines: [{ segs: blockSegs(schedToday.blocks, codes), name: 'Scheduled' }] });
    const duty = dutyHistoryRow(intervals.rows || [], myBreaks, uuid, tz, today);
    if (duty) out.push(duty);
    if (calls.on) {
      const callSegs: Seg[] = calls.rows
        .map((r: any) => {
          const a = minuteOf(r.start, tz);
          if (a === null) return null;
          const talk = Number(r.talk_seconds) || 0;
          const e = r.end ? minuteOf(r.end, tz) : null;
          return {
            start: a,
            end: Math.max(a + 1, e !== null && e > a ? e : a + talk / 60),
            color: talk ? 'var(--live)' : 'var(--crit)',
            tip: `${callEvent(r, ext)}\n${clockOf(r.start, tz)}`,
          };
        })
        .filter(Boolean) as Seg[];
      out.push({ key: 'calls', label: 'Calls', sub: 'call records', lines: [{ segs: callSegs, name: 'Call' }] });
    }
    return out;
  }, [wfOn, schedToday, codes, intervals.rows, uuid, tz, today, myBreaks, calls.on, calls.rows, ext]);

  const events: Ev[] = useMemo(() => {
    const out: Ev[] = [];
    if (s?.first_start) out.push({ at: Number(s.first_start), text: 'Signed in', color: 'var(--ab-good)' });
    myBreaks.forEach((b) => {
      const allowance = b.allowance_minutes ? ` (allowance ${b.allowance_minutes} min)` : '';
      out.push({ at: b.started, text: `On break · ${b.reason || 'Break'}${allowance}`, color: 'var(--brk)' });
      if (b.ended)
        out.push({
          at: b.ended,
          text: `Back from ${String(b.reason || 'break').toLowerCase()} · ${Math.round(b.seconds / 60)} min${Number(b.over_by_s) > 0 ? `, ${Math.round(Number(b.over_by_s) / 60)} min over` : ''}`,
          color: 'var(--ab-s1)',
        });
    });
    calls.rows.forEach((r: any) => {
      const at = Date.parse(String(r.start));
      if (Number.isFinite(at)) out.push({ at, text: callEvent(r, ext), color: answered(r) ? 'var(--live)' : 'var(--crit)', call: r.id ? String(r.id) : undefined });
    });
    return out.sort((a, b) => b.at - a.at);
  }, [s?.first_start, myBreaks, calls.rows, ext]);

  useExportRows(
    own ? 'my-day' : 'person-day',
    ['Time', 'Event'],
    /* The time as the strip shows it, in the same zone, not raw UTC. */
    events.map((e) => [stampOf(e.at, tz), e.text]),
  );

  const shown = all ? events : events.slice(0, 15);
  const dutySince = Number(duty?.since) > 0 ? Number(duty.since) * 1000 : null;
  const callParty = now.call
    ? String(now.call?.contact_name || '').trim() && now.call?.contact_name !== 'Unknown Contact'
      ? `${now.call.contact_name}${now.party ? ` · ${now.party}` : ''}`
      : now.party || 'Number not sent'
    : null;

  return (
    <>
      <div className="pp-strip" data-testid="person-today-strip">
        <div>
          <span>Signed in</span>
          <b>{s && Number(s.signed_in_s) > 0 ? hhmm(Number(s.signed_in_s)) : summary.isPending ? '…' : 'Not yet'}</b>
          <small>{s?.first_start ? `since ${clockOf(Number(s.first_start), tz)}` : 'no session today'}</small>
        </div>
        <div>
          <span>Calls</span>
          <b>{mine ? fmtN(mine.calls) : usage.isPending ? '…' : 'Not available'}</b>
          <small>{mine ? `${fmtTalk(mine.talk)} talking` : usage.on ? (usage.isError ? 'could not be read' : '') : 'needs the calls by person report'}</small>
        </div>
        <div>
          <span>Missed</span>
          <b className={mine && mine.missed + mine.voicemail ? 'dn' : ''}>{mine ? fmtN(mine.missed + mine.voicemail) : usage.isPending ? '…' : 'Not available'}</b>
          <small>incl. voicemail</small>
        </div>
        <div>
          <span>On break</span>
          <b>{s ? hhmm(Number(s.break_s) || 0) : summary.isPending ? '…' : 'None today'}</b>
          <small>
            {dayBreaks.count} break{dayBreaks.count === 1 ? '' : 's'}
            {overBreaks ? ` · ${overBreaks} over` : ''}
            {dayBreaks.carried ? ` · ${dayBreaks.carried} from an earlier day` : ''}
          </small>
        </div>
        {wfOn ? (
          <div>
            <span>Adherence today</span>
            <b>{s && typeof s.adherence === 'number' && !rta?.timeOff ? fmtP(s.adherence) : 'Not measured'}</b>
            <small>goal {targets.adherenceGoalPct}%</small>
          </div>
        ) : null}
        <div>
          <span>Occupancy</span>
          <b>{occ && occ.busy_s + occ.free_s > 0 ? fmtP(occ.occupancy) : summary.isPending ? '…' : 'Not measured'}</b>
          <small>target {targets.occupancyTargetPct}%</small>
        </div>
      </div>
      <Panel title="Today: schedule, duty and calls" right={<span className="ab-muted ab-small">The red line is now. Point at a block for its times.</span>}>
        {intervals.isPending && summary.isPending ? (
          <SkelBlock rows={3} label="Loading today…" />
        ) : lanes.length ? (
          <>
            <Timeline rows={lanes} nowMin={clock.nowMin} />
            <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
              <SwatchLegend
                items={[
                  { label: 'On duty', color: 'var(--ab-s1)' },
                  { label: 'On break', color: 'var(--brk)' },
                  { label: 'Signed in, off the queues', color: 'var(--ink-4)' },
                  { label: 'On a call', color: 'var(--live)' },
                  { label: 'Missed or not answered', color: 'var(--crit)' },
                ]}
              />
            </div>
          </>
        ) : (
          <p className="ab-muted" style={{ margin: 0 }}>
            Nothing yet today.
          </p>
        )}
        {intervals.isError ? (
          <p className="ab-small ab-muted" style={{ margin: '8px 0 0' }}>
            The duty history by half hour could not be read; breaks are drawn from the breaks list.
          </p>
        ) : null}
        {!calls.on && calls.ready ? (
          <div style={{ marginTop: 8 }}>
            <NeedsNote>The calls lane needs the exact call list (report/calls/list with user_uuids), which this server does not have yet.</NeedsNote>
          </div>
        ) : null}
      </Panel>
      <div className="ab-cols3">
        <Panel title="Events today" right={<span className="ab-muted ab-small">Newest first · pick a call for its details</span>}>
          {events.length ? (
            <>
              <ul className="pp-ev" data-testid="person-events">
                {shown.map((e, i) => (
                  <li key={`${e.at}-${i}`}>
                    <time>{clockOnDay(e.at, tz, today)}</time>
                    <span className="d" style={{ background: e.color }} />
                    {e.call ? (
                      <button type="button" onClick={() => openCall(e.call!)}>
                        {e.text}
                      </button>
                    ) : (
                      <span>{e.text}</span>
                    )}
                  </li>
                ))}
              </ul>
              {events.length > 15 ? (
                <button type="button" className="ab-btn sm" style={{ marginTop: 8 }} onClick={() => setAll((v) => !v)}>
                  {all ? 'Show the latest 15' : `Show all ${events.length} events`}
                </button>
              ) : null}
              {calls.total > calls.rows.length ? <SampleNote shown={calls.rows.length} total={calls.total} /> : null}
            </>
          ) : (
            <p className="ab-muted" style={{ margin: 0 }}>
              Nothing yet today.
            </p>
          )}
        </Panel>
        <Panel title="Doing now" right={<span className="ab-live"><i aria-hidden="true" />Live</span>}>
          <dl className="pp-dl" data-testid="person-doing-now">
            <div>
              <dt>Status</dt>
              <dd>
                <Pill tone={STATE_TONE[now.key]} dot>
                  {STATE_LABEL[now.key]}
                </Pill>
                {now.sinceKind === 'call' && now.since ? (
                  <span className="ab-muted ab-small">
                    for <Timer since={now.since} />
                  </span>
                ) : null}
              </dd>
            </div>
            {wfOn && rta ? (
              <div>
                <dt>Scheduled now</dt>
                <dd>
                  <ActPill code={rta.code} codes={codes} />
                  {rta.judged ? <ExpPill bucket={rta.expected} /> : null}
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Duty now</dt>
              <dd>
                <DutyNow duty={duty} onCall={Boolean(now.call)} />
                {dutySince ? <span className="ab-muted ab-small">since {sinceText(dutySince, tz)}</span> : null}
              </dd>
            </div>
            {wfOn && rta ? (
              <div>
                <dt>Adherence now</dt>
                <dd>
                  {!rta.judged ? (
                    <Pill tone="mute">Not judged</Pill>
                  ) : rta.ok ? (
                    <Pill tone="good" dot>
                      In adherence
                    </Pill>
                  ) : (
                    <Pill tone={rta.outSince && (Date.now() - rta.outSince) / 60000 >= targets.outOfAdherenceMinutes ? 'crit' : 'warn'} dot>
                      Out · {rta.outSince ? <Timer since={rta.outSince} /> : null}
                    </Pill>
                  )}
                  {rta.judged && !rta.ok ? <span className="ab-muted ab-small">{BUCKET_LABEL[rta.actual]}</span> : null}
                </dd>
              </div>
            ) : null}
            {wfOn && rta ? (
              <div>
                <dt>Next</dt>
                <dd>{rta.next ? (rta.next.code ? `${codes.nameOf(rta.next.code)} at ${hm(rta.next.at)}` : `Shift ends ${hm(rta.next.at)}`) : <span className="ab-muted">Nothing more today</span>}</dd>
              </div>
            ) : null}
            <div>
              <dt>Current call</dt>
              <dd>
                {callParty ? (
                  <>
                    <span>{callParty}</span>
                    {own ? null : <MonitorButtons call={now.call} monitor={monitor} name={name} />}
                  </>
                ) : (
                  <span className="ab-muted">No call</span>
                )}
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
      {!own && ctx.reach !== 'self' ? <MonitoredBy ctx={ctx} compact /> : null}
      <Sources>
        From presence and the live call board, the queue duty list, the agent-day summary, half-hour intervals and breaks for today
        {wfOn ? ', today’s published schedule' : ''}, calls by person (report/calls/users) and the call records for this person (report/calls/list with
        user_uuids).
      </Sources>
      {openId ? <CallDetails id={openId} seed={null} showCost={ctx.reach === 'company' || ctx.reach === 'location'} onClose={closeCall} /> : null}
    </>
  );
};

/* ======================================================================== Calls */

const usageBody = (range: PersonCtx['range']) => ({ ...range.body, interval: range.interval });

export const CallsTab = ({ ctx }: { ctx: PersonCtx }) => {
  const usage = useCallsUsers(usageBody(ctx.range));
  const u: Usage | null = usage.on ? usage.byUser.get(ctx.uuid) || null : null;
  const v = (n: number | undefined) => (usage.isPending ? 'Loading' : fmtN(n ?? 0));
  return (
    <>
      {usage.on ? (
        <Kpis
          items={[
            { label: 'Answered', icon: 'arrow-in', value: v(u?.in), sub: 'incoming calls they took' },
            { label: 'Outgoing', icon: 'arrow-out', value: v(u?.out), sub: 'to outside numbers' },
            { label: 'Internal', icon: 'merge', value: v(u?.internal), sub: 'extension to extension' },
            { label: 'Missed', icon: 'miss', value: v(u?.missed), tone: u?.missed ? 'warn' : '' },
            { label: 'Voicemail', icon: 'vm', value: v(u?.voicemail) },
            { label: 'Talk time', icon: 'clock', value: usage.isPending ? 'Loading' : fmtTalk(u?.talk ?? 0) },
          ]}
        />
      ) : usage.ready ? (
        <NeedsNote>Answered, missed and talk time per person come from the calls by person report (report/calls/users), which this server does not have yet.</NeedsNote>
      ) : null}
      <MissedToReturn ctx={ctx} />
      <CallsTable
        userUuids={[ctx.uuid]}
        defaultRange="7d"
        title={ctx.own ? 'My calls' : `${ctx.first}’s calls`}
        exportName={ctx.own ? 'my-calls' : 'person-calls'}
        /* The list's totals carry no missed or voicemail figure; the calls by person report does, for the same dates. */
        chipCounts={usage.on && !usage.isPending && !usage.isError ? { missed: u?.missed ?? 0, voicemail: u?.voicemail ?? 0 } : undefined}
      />
      <Sources>
        The same list as Calls &amp; numbers › All calls, asked for this person only (report/calls/list with user_uuids); the figures above are calls by person
        (report/calls/users) for the same dates. Missed calls to return are their unanswered incoming calls in the same list, marked returned when a
        later call went out to the number or a later call from it was answered.
      </Sources>
    </>
  );
};

/* ======================================================================== Performance */

const avg = (values: (number | null | undefined)[]) => {
  const list = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
};

const dayLabel = (d: string) => {
  const [y, m, dd] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
};

/* mineFmt: the person's own figure when it is a count (whole calls), while the team average keeps its decimal. */
const CmpRow = ({ label, mine, team, fmt, mineFmt = fmt, better = 'up' }: { label: string; mine: number | null; team: number | null; fmt: (v: number) => string; mineFmt?: (v: number) => string; better?: 'up' | 'down' }) => {
  const d = mine != null && team != null ? mine - team : null;
  const good = d == null ? null : better === 'up' ? d >= 0 : d <= 0;
  return (
    <tr>
      <td>{label}</td>
      <td className="n">
        <b>{mine == null ? 'None' : mineFmt(mine)}</b>
      </td>
      <td className="n">{team == null ? <span className="ab-muted">None</span> : fmt(team)}</td>
      <td className="n">
        {d == null ? null : Math.abs(d) < 1e-9 ? (
          <span className="ab-muted">same</span>
        ) : (
          <span className={good ? 'ab-up' : 'ab-dn'}>
            {d > 0 ? '▲' : '▼'} {fmt(Math.abs(d))}
          </span>
        )}
      </td>
    </tr>
  );
};

export const PerformanceTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, user, first, own, reach, clock, range, groupList } = ctx;
  const { targets } = useAnalyticsTargets();
  const from = range.value.from.slice(0, 10);
  const to = range.value.to.slice(0, 10);
  const usage = useCallsUsers(usageBody(range));
  const summary = useWfSummary(from, to, clock.tz);
  const roster = useScopedPeople();
  const teamOnly = reach !== 'self' && roster.reach.level !== 'own';

  /* The team: everyone in the person's groups the viewer can see; with no group, everyone in scope. */
  const team = useMemo(() => {
    const people = (roster.data?.rows || []) as any[];
    const mine = groupList.filter((g) => isMemberOf(g, user));
    const list = mine.length ? people.filter((p) => mine.some((g) => isMemberOf(g, p))) : people;
    const ids = new Set(list.map((p) => String(p?.uuid)).filter(Boolean));
    ids.add(uuid);
    return { ids, label: mine.length ? `${mine.map((g) => g.name).join(', ')} ${mine.length > 1 ? 'groups' : 'group'}` : 'everyone in your scope' };
  }, [roster.data, groupList, user, uuid]);

  const rowsBy = useMemo(() => {
    const map = new Map<string, SummaryRowLike[]>();
    (summary.rows as SummaryRowLike[]).forEach((r) => {
      const k = String(r.user_uuid);
      map.set(k, [...(map.get(k) || []), r]);
    });
    return map;
  }, [summary.rows]);

  const figures = useCallback(
    (id: string) => {
      /* Once the report has answered, a teammate it has no row for made no calls: zero, as the People list counts it. */
      const loaded = usage.on && !usage.isPending && !usage.isError;
      const u = usage.byUser.get(id) || (loaded ? usageOf({}) : null);
      const rows = rowsBy.get(id) || [];
      const o = rows.length ? occupancyTotals(rows) : null;
      return {
        answered: u ? u.in : null,
        made: u ? u.out : null,
        missed: u ? u.missed : null,
        talk: u ? u.talk : null,
        aht: ahtOf(rows),
        occ: o && o.busy_s + o.free_s > 0 ? o.occupancy : null,
        prod: o && o.signed_in_s > 0 ? o.productive : null,
        o,
      };
    },
    [usage.on, usage.isPending, usage.isError, usage.byUser, rowsBy],
  );

  const me = figures(uuid);
  const members = [...team.ids].filter((id) => usage.byUser.has(id) || rowsBy.has(id));
  const teamAvg = (k: 'answered' | 'made' | 'missed' | 'talk' | 'aht' | 'occ' | 'prod') => (teamOnly && members.length > 1 ? avg(members.map((id) => figures(id)[k])) : null);
  const T = {
    answered: teamAvg('answered'),
    made: teamAvg('made'),
    missed: teamAvg('missed'),
    talk: teamAvg('talk'),
    aht: teamAvg('aht'),
    occ: teamAvg('occ'),
    prod: teamAvg('prod'),
  };

  /* Every day of the range up to today: a day with no duty history is a day with no connected calls. */
  const days = useMemo(() => datesBetween(from, to < clock.today ? to : clock.today), [from, to, clock.today]);
  const series = useMemo(
    () =>
      days.map((d) => {
        const mineRows = (rowsBy.get(uuid) || []).filter((r) => r.date === d);
        const teamCalls = members.map((id) => (rowsBy.get(id) || []).filter((r) => r.date === d).reduce((s, r) => s + (Number(r.connected_calls) || 0), 0));
        const teamOcc = members.map((id) => {
          const rows = (rowsBy.get(id) || []).filter((r) => r.date === d);
          const o = rows.length ? occupancyTotals(rows) : null;
          return o && o.busy_s + o.free_s > 0 ? o.occupancy : null;
        });
        const o = mineRows.length ? occupancyTotals(mineRows) : null;
        return {
          label: dayLabel(d),
          me: mineRows.reduce((s, r) => s + (Number(r.connected_calls) || 0), 0),
          team: teamOnly && members.length > 1 ? avg(teamCalls) : null,
          occ: o && o.busy_s + o.free_s > 0 ? o.occupancy : null,
          tocc: teamOnly && members.length > 1 ? avg(teamOcc) : null,
        };
      }),
    [days, rowsBy, uuid, members, teamOnly],
  );
  const maxCalls = Math.max(4, ...series.map((x) => Math.max(x.me, x.team || 0)));

  useExportRows(
    own ? 'my-performance' : 'person-performance',
    ['Measure', first, 'Team average'],
    usage.isPending || summary.isPending
      ? null
      : [
          ['Calls answered', me.answered ?? '', T.answered == null ? '' : T.answered.toFixed(1)],
          ['Calls made', me.made ?? '', T.made == null ? '' : T.made.toFixed(1)],
          ['Average handle time (s)', me.aht == null ? '' : Math.round(me.aht), T.aht == null ? '' : Math.round(T.aht)],
          ['Talk time (s)', me.talk == null ? '' : Math.round(me.talk), T.talk == null ? '' : Math.round(T.talk)],
          ['Occupancy %', me.occ == null ? '' : me.occ.toFixed(1), T.occ == null ? '' : T.occ.toFixed(1)],
          ['Productive %', me.prod == null ? '' : me.prod.toFixed(1), T.prod == null ? '' : T.prod.toFixed(1)],
          ['Missed calls', me.missed ?? '', T.missed == null ? '' : T.missed.toFixed(1)],
        ],
  );

  const teamSub = (v: number | null, fmt: (x: number) => string) => (v == null ? (teamOnly ? 'no team figure' : '') : `team avg ${fmt(v)}`);
  const n1 = (x: number) => (x < 10 ? x.toFixed(1) : fmtN(x));
  const o = me.o;
  const parts = o
    ? [
        { label: 'On calls', value: o.on_call_s / 60, color: SERIES[0] },
        { label: 'Wrap-up', value: o.wrapup_s / 60, color: SERIES[2] },
        { label: 'Free on duty', value: o.free_s / 60, color: 'var(--surface-3)' },
        { label: 'On break', value: o.break_s / 60, color: 'var(--brk)' },
      ].filter((p) => p.value > 0)
    : [];

  const signedInPanel = (
    <Panel title="Where signed-in time went">
      {parts.length ? (
        <div className="ab-donut-row">
          <Donut parts={parts} centre={hhmm(o!.signed_in_s)} sub="signed in" />
          <Legend items={parts.map((p) => ({ label: `${p.label} ${hhmm(p.value * 60)}`, color: p.color }))} />
        </div>
      ) : (
        <p className="ab-muted" style={{ margin: 0 }}>
          Not signed in on the queues in these dates.
        </p>
      )}
    </Panel>
  );

  return (
    <>
      <Kpis
        items={[
          { label: 'Calls answered', value: usage.on ? (usage.isPending ? 'Loading' : fmtN(me.answered ?? 0)) : 'Not counted', sub: teamSub(T.answered, n1) },
          { label: 'Calls made', value: usage.on ? (usage.isPending ? 'Loading' : fmtN(me.made ?? 0)) : 'Not counted', sub: teamSub(T.made, n1) },
          { label: 'Avg handle time', value: summary.isPending ? 'Loading' : me.aht == null ? 'No calls' : mmss(me.aht), sub: teamSub(T.aht, mmss) },
          { label: 'Occupancy', value: summary.isPending ? 'Loading' : fmtP(me.occ, 0, 'Not on duty'), sub: `target ${targets.occupancyTargetPct}%${T.occ == null ? '' : ` · team ${fmtP(T.occ)}`}` },
          { label: 'Productive', value: summary.isPending ? 'Loading' : fmtP(me.prod, 0, 'Not signed in'), sub: T.prod == null ? 'calls + wrap-up ÷ signed in' : `team avg ${fmtP(T.prod)}` },
          { label: 'Missed', value: usage.on ? (usage.isPending ? 'Loading' : fmtN(me.missed ?? 0)) : 'Not counted', sub: teamSub(T.missed, n1) || 'calls they did not take', tone: me.missed ? 'warn' : '' },
        ]}
      />
      <div className={series.length > 1 ? 'ab-cols2' : ''}>
        {series.length > 1 ? (
          <Panel title="Connected calls by day, against the team">
            <LineGoal data={series} yKey="me" label={first} max={maxCalls} format={(v) => String(Math.round(v))} more={series.some((x) => x.team != null) ? [{ key: 'team', label: 'Team average' }] : []} />
          </Panel>
        ) : null}
        {series.length > 1 ? (
          <Panel title="Occupancy by day, against the team">
            <LineGoal data={series} yKey="occ" label="Occupancy" goal={targets.occupancyTargetPct} more={series.some((x) => x.tocc != null) ? [{ key: 'tocc', label: 'Team average' }] : []} />
          </Panel>
        ) : (
          signedInPanel
        )}
      </div>
      {/* Several days: the split of signed-in time over the whole range, under the daily lines. */}
      {series.length > 1 ? signedInPanel : null}
      <Panel title="Compared with the team" flush>
        <div className="ab-tw">
          <table className="ab-table pp-cmp" data-testid="person-compare">
            <thead>
              <tr>
                <th>Measure</th>
                <th className="n">{first}</th>
                <th className="n">Team average</th>
                <th className="n">Difference</th>
              </tr>
            </thead>
            <tbody>
              <CmpRow label="Calls answered" mine={me.answered} team={T.answered} fmt={n1} mineFmt={fmtN} />
              <CmpRow label="Calls made" mine={me.made} team={T.made} fmt={n1} mineFmt={fmtN} />
              <CmpRow label="Average handle time" mine={me.aht} team={T.aht} fmt={mmss} better="down" />
              <CmpRow label="Talk time" mine={me.talk} team={T.talk} fmt={hhmm} />
              <CmpRow label="Occupancy" mine={me.occ} team={T.occ} fmt={(v) => `${v.toFixed(0)}%`} />
              <CmpRow label="Productive" mine={me.prod} team={T.prod} fmt={(v) => `${v.toFixed(0)}%`} />
              <CmpRow label="Missed calls" mine={me.missed} team={T.missed} fmt={n1} mineFmt={fmtN} better="down" />
            </tbody>
          </table>
        </div>
        <p className="pp-foot" style={{ padding: '8px 14px 12px' }}>
          {teamOnly
            ? `Team average = ${team.label}, each person counted once (${members.length} ${members.length === 1 ? 'person' : 'people'} with figures).`
            : 'Your role sees only your own figures, so there is no team average here.'}
        </p>
      </Panel>
      <Sources>
        From calls by person (report/calls/users: answered, made, missed, talk) and the agent-day summary (handle time, occupancy, productive, connected
        calls by day). Handle time is talk plus wrap-up per connected call while on queue duty.
        {usage.on ? null : ' The calls by person report is not on this server yet.'}
      </Sources>
    </>
  );
};

/* ======================================================================== Queues */

export const QueuesTab = ({ ctx }: { ctx: PersonCtx }) => {
  const { uuid, ext, queues, range, first } = ctx;
  const caps = useAnalyticsCapabilities();
  const calls = usePersonCallRows(uuid, range.body, { pages: 5 });
  const queueUuids = useMemo(() => queues.map(queueIdOf).filter(Boolean), [queues]);
  const series = useQueueSeries(range.value, { granularity: 'day', queueUuids, enabled: caps.has('queue-series') && queueUuids.length > 0 });
  /* Rings offered to them and not answered, per queue (report/calls/rings), once the server has it. */
  const rings = useCallsRings({ ...range.body, user_uuids: [uuid] });
  const ringRows: RingRow[] = useMemo(() => (rings.data?.rows || []).filter((r) => !r.user_uuid || String(r.user_uuid) === uuid), [rings.data, uuid]);
  const ringBy = useMemo(() => {
    const map = new Map<string, RingRow>();
    ringRows.forEach((r) => {
      const k = String(r.queue_uuid || '');
      const had = map.get(k);
      map.set(
        k,
        had
          ? { ...had, offered: had.offered + (Number(r.offered) || 0), answered: had.answered + (Number(r.answered) || 0), not_answered: had.not_answered + (Number(r.not_answered) || 0) }
          : { ...r, offered: Number(r.offered) || 0, answered: Number(r.answered) || 0, not_answered: Number(r.not_answered) || 0 },
      );
    });
    return map;
  }, [ringRows]);
  const ringT = ringRows.reduce((t, r) => ({ offered: t.offered + (Number(r.offered) || 0), answered: t.answered + (Number(r.answered) || 0), not: t.not + (Number(r.not_answered) || 0) }), { offered: 0, answered: 0, not: 0 });
  const ringAvg = (() => {
    const w = ringRows.filter((r) => r.avg_ring_seconds != null && Number(r.offered) > 0);
    const n = w.reduce((a, r) => a + Number(r.offered), 0);
    return n ? w.reduce((a, r) => a + Number(r.avg_ring_seconds) * Number(r.offered), 0) / n : null;
  })();

  const rows = useMemo(() => {
    /* live: still in the company's queue list (a removed queue keeps its calls but is no longer a page). */
    const byQueue = new Map<string, { id: string; name: string; target: number | null; live: boolean; answered: number; talk: number; waits: number[]; within: number; measured: number }>();
    const ensure = (id: string, name: string, target: number | null, live = false) => {
      const k = id || name;
      if (!byQueue.has(k)) byQueue.set(k, { id, name, target, live, answered: 0, talk: 0, waits: [], within: 0, measured: 0 });
      return byQueue.get(k)!;
    };
    queues.forEach((q) => ensure(queueIdOf(q), String(q?.name || 'Queue'), serviceLevelTargetOf(q).seconds || null, true));
    calls.rows.forEach((r: any) => {
      if (String(r?.route?.type || '').toUpperCase() !== 'QUEUE') return;
      /* The exact list says the outcome; talk time alone counted calls the
         switch logged as missed (is_missed = 1) as answered. */
      const done = r?.outcome ? String(r.outcome).toLowerCase() === 'answered' : answered(r);
      if (String(r?.direction || '').toLowerCase() !== 'in' || !done) return;
      /* Theirs only when the call names them as the agent who answered. */
      const agentExt = String(r?.agent?.extension || '');
      if (ext && agentExt !== ext) return;
      const id = String(r?.route?.id || '');
      const q = queues.find((x) => queueIdOf(x) === id);
      const e = ensure(id, String(r?.route?.name || q?.name || 'Queue'), q ? serviceLevelTargetOf(q).seconds || null : null);
      e.answered += 1;
      e.talk += Number(r?.talk_seconds) || 0;
      if (r?.wait_seconds !== null && r?.wait_seconds !== undefined) {
        const w = Number(r.wait_seconds) || 0;
        e.waits.push(w);
        /* "Within goal" is judged only against a queue that has a goal. */
        if (e.target != null) {
          e.measured += 1;
          if (w <= e.target) e.within += 1;
        }
      }
    });
    const totals = new Map<string, number>();
    (series.data?.queues || []).forEach((q) => totals.set(q.queue_uuid, Number(q.totals?.answered) || 0));
    return [...byQueue.values()]
      .map((e) => ({
        ...e,
        aht: e.answered ? e.talk / e.answered : null,
        wait: e.waits.length ? e.waits.reduce((a, b) => a + b, 0) / e.waits.length : null,
        withinPct: e.measured && e.target != null ? pct(e.within, e.measured) : null,
        queueAnswered: totals.has(e.id) ? totals.get(e.id)! : null,
      }))
      .sort((a, b) => b.answered - a.answered || a.name.localeCompare(b.name));
  }, [queues, calls.rows, ext, series.data]);

  /* With the ring report installed, "answered" is its count (report/calls/rings), so this tab and the rings agree. */
  const ringsKnown = rings.on && !rings.isPending && !rings.isError;
  const answeredOf = (r: { id: string; answered: number }) => (ringsKnown ? ringBy.get(r.id)?.answered ?? 0 : r.answered);
  const total = ringsKnown ? rows.reduce((s, r) => s + answeredOf(r), 0) : rows.reduce((s, r) => s + r.answered, 0);
  const queueTotal = rows.reduce((s, r) => s + (r.queueAnswered || 0), 0);
  const measured = rows.reduce((s, r) => s + r.measured, 0);
  const within = rows.reduce((s, r) => s + r.within, 0);
  const sampled = calls.total > calls.rows.length;

  useExportRows(
    ctx.own ? 'my-queues' : 'person-queues',
    ['Queue', 'Answered', 'Share of the queue %', 'Avg handle (s)', 'Avg wait (s)', 'Answered within goal %', 'Rings offered', 'Rings not answered'],
    calls.isPending
      ? null
      : rows.map((r) => {
          const g = rings.on ? ringBy.get(r.id) : undefined;
          return [r.name, answeredOf(r), r.queueAnswered ? ((answeredOf(r) / r.queueAnswered) * 100).toFixed(1) : '', r.aht == null ? '' : Math.round(r.aht), r.wait == null ? '' : Math.round(r.wait), r.withinPct == null ? '' : r.withinPct.toFixed(1), g ? g.offered : '', g ? g.not_answered : ''];
        }),
  );

  if (!calls.on && calls.ready)
    return (
      <>
        <NeedsNote>Queue calls per person are counted from the exact call list (report/calls/list with user_uuids), which this server does not have yet.</NeedsNote>
      </>
    );

  return (
    <>
      <Kpis
        items={[
          { label: 'Queues', icon: 'list', value: fmtN(queues.length), sub: queues.map((q) => q?.name).filter(Boolean).join(', ') || 'Not a member of a queue' },
          { label: 'Queue calls answered', value: calls.isPending ? 'Loading' : fmtN(total), sub: range.label.toLowerCase() },
          {
            label: 'Share of queue calls',
            /* Calls answered in a queue that has no totals (e.g. a removed queue) are not "no queue calls". */
            value: queueTotal ? fmtP(pct(total, queueTotal)) : total > 0 || !caps.has('queue-series') ? 'Not counted' : 'No queue calls',
            sub: 'of everything answered in these queues',
          },
          {
            label: 'Answered within goal',
            value: measured ? fmtP(pct(within, measured)) : total > 0 ? 'No goal set' : 'No calls',
            sub: 'their calls that waited less than the queue’s goal',
          },
          ...(rings.on
            ? [
                { label: 'Rings offered', icon: 'phone' as const, value: rings.isPending ? 'Loading' : fmtN(ringT.offered), sub: `${fmtN(ringT.answered)} answered` },
                {
                  label: 'Rings not answered',
                  icon: 'miss' as const,
                  value: rings.isPending ? 'Loading' : fmtN(ringT.not),
                  sub: ringT.offered ? `${fmtP(pct(ringT.not, ringT.offered))} of rings · avg ring ${ringAvg == null ? 'not measured' : mmss(ringAvg)}` : 'no rings',
                  tone: ringT.not ? ('warn' as const) : ('' as const),
                },
              ]
            : []),
        ]}
      />
      {sampled ? <SampleNote shown={calls.rows.length} total={calls.total} /> : null}
      <Panel title="By queue" flush right={<span className="ab-muted ab-small">Pick a queue for its own report</span>}>
        {calls.isPending ? (
          <SkelBlock table rows={3} label="Loading queue calls…" />
        ) : rows.length ? (
          <div className="ab-tw">
            <table className="ab-table" data-testid="person-queues">
              <thead>
                <tr>
                  <th>Queue</th>
                  <th className="n">Answered</th>
                  <th className="n">Share of the queue</th>
                  <th className="n">Avg handle</th>
                  <th className="n">Avg wait</th>
                  <th>Answered within goal</th>
                  <th>Rang them, not answered</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id || r.name}>
                    <td>
                      {r.id && r.live ? (
                        <Link to={`/analytics/contact-centre/queues/${encodeURIComponent(r.id)}`}>
                          <b>{r.name}</b>
                        </Link>
                      ) : (
                        <b>
                          {r.name}
                          {r.live ? null : <small className="ab-muted" style={{ fontWeight: 400 }}> (removed)</small>}
                        </b>
                      )}
                      {r.target != null ? <small className="ab-muted" style={{ display: 'block' }}>goal: answered in {r.target} s</small> : null}
                    </td>
                    <td className="n">{fmtN(answeredOf(r))}</td>
                    <td className="n">{r.queueAnswered ? fmtP(pct(answeredOf(r), r.queueAnswered)) : <span className="ab-muted ab-small">{answeredOf(r) > 0 || !caps.has('queue-series') ? 'Not counted' : 'No calls'}</span>}</td>
                    <td className="n">{r.aht == null ? <span className="ab-muted ab-small">No calls</span> : mmss(r.aht)}</td>
                    <td className="n">{r.wait == null ? <span className="ab-muted ab-small">Not measured</span> : mmss(r.wait)}</td>
                    <td>{r.withinPct == null ? <span className="ab-muted ab-small">{r.target == null ? 'No goal set' : 'No calls'}</span> : <Meter value={r.withinPct} />}</td>
                    <td>
                      {rings.on ? (
                        rings.isPending ? (
                          <span className="ab-muted ab-small">…</span>
                        ) : ringBy.get(r.id) ? (
                          <span className="ab-tnum">
                            {ringBy.get(r.id)!.not_answered ? <b className="ab-dn">{fmtN(ringBy.get(r.id)!.not_answered)}</b> : '0'}
                            <small className="ab-muted"> of {fmtN(ringBy.get(r.id)!.offered)} rings</small>
                          </span>
                        ) : (
                          <span className="ab-muted ab-small">No rings</span>
                        )
                      ) : (
                        <NeedsBackend why="695 logs a ring nobody answered as a leg of the call, but no report counts them per person and queue. It needs a per-agent ring report (offered to them, answered, not answered)." />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={`${first} is not in a queue and took no queue calls in these dates`} icon="list" />
        )}
      </Panel>
      {rows.some((r) => answeredOf(r)) ? (
        <Panel title="Queue calls answered, by queue">
          <HBars items={rows.filter((r) => answeredOf(r)).map((r) => ({ label: r.name, value: answeredOf(r) }))} />
        </Panel>
      ) : null}
      {rings.on && ringBy.has('') ? (
        <p className="ab-small ab-muted" style={{ margin: 0 }} data-testid="person-rings-direct">
          Outside a queue (direct calls and other routes): {fmtN(ringBy.get('')!.offered)} rings offered, {fmtN(ringBy.get('')!.not_answered)} not answered.
        </p>
      ) : null}
      <Sources>
        From the call records for this person (report/calls/list with user_uuids, the queue on each call, at most {fmtN(500)} calls read; a call counts
        as theirs when its outcome is answered and it names them as the agent) and the queue series report for each queue’s total answered.
        {ringsKnown ? ' Answered per queue is the ring report’s count, so it agrees with the rings beside it.' : ''}
        {rings.on
          ? ' Rings offered and not answered come from the ring report (report/calls/rings). For a queue it counts only the calls that ended on them (the caller hung up while it rang them): the other agents a queue tried are not stored per call. Ring groups and direct calls are complete.'
          : ''}
      </Sources>
    </>
  );
};

