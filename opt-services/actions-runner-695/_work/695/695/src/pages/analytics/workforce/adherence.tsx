import { useMemo } from 'react';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import {
  BUCKET_LABEL,
  EXCEPTION_TYPES,
  addDays,
  adherenceTotals,
  datesBetween,
  exceptionType,
  expectedBucket,
  hourlyAdherence,
  judgedDuty,
  hm,
  shiftOf,
  type ExceptionLike,
  type SummaryRowLike,
} from '@/lib/workforce-analytics';
import { Donut, LineGoal } from '../kit/charts';
import { useExportRows } from '../kit/head-actions';
import { useAnalyticsRange, useTab } from '../kit/range';
import { Delta, EmptyState, FilterBar, Kpis, PageHead, Panel, Pill, TabBar, Who } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { PersonLink, usePersonHref } from '../people/person-link';
import { useAnalyticsTargets } from '../data/targets';
import { useViewerReach } from '../reach';
import { scheduleIndex, timeOffTest, useWfClock, useWfCodes, useWfLive, useWfNames, useWfSchedules, useWfSummary } from './data';
import { ActPill, AdhMeter, BUCKET_COLOUR, Note, SwatchLegend, Timeline, actColour, blockSegs, dayText, hrs, pct1, WfTag } from './parts';

/* Workforce › Performance › Adherence & conformance (agents: My adherence).
   The agent-day summary with the campaign analytics kit: each published
   person-day carries adherence, scheduled_s, in_adherence_s,
   scheduled_on_queue_s, worked_on_queue_s and exceptions[]. Totals are worked
   out from those minutes, never an average of percentages, and time-off days
   are left out. */

const TYPE_COLOUR: Record<string, string> = {
  'Late start': 'var(--crit)',
  'Left early': 'var(--ab-s2)',
  'Off duty in on-queue time': 'var(--ink-3)',
  'On break in on-queue time': 'var(--warn)',
  'Worked through a break': 'var(--ab-s1)',
  'On queue in a meeting or training': 'var(--ai)',
  'Off duty in a scheduled activity': 'var(--live)',
  'On duty in time off': 'var(--wfm)',
};

const TABS = ['agents', 'trend', 'exceptions'] as const;
const OWN_TABS = ['agents', 'exceptions'] as const;

export const useAdherenceRange = (defaultKey = '7d') => {
  const range = useAnalyticsRange(defaultKey);
  const from = range.value.from.slice(0, 10);
  const to = range.value.to.slice(0, 10);
  const len = datesBetween(from, to).length || 1;
  return { range, from, to, len, prevFrom: addDays(from, -len), prevTo: addDays(from, -1) };
};

const AdherencePage = () => {
  const personHref = usePersonHref();
  const { isAgent } = useAnalyticsAccess();
  const { targets } = useAnalyticsTargets();
  const goal = targets.adherenceGoalPct;
  const clock = useWfClock();
  const codes = useWfCodes();
  const nameOf = useWfNames();
  const { range, from, to, len, prevFrom, prevTo } = useAdherenceRange();
  const [tab, setTab] = useTab(isAgent ? (OWN_TABS as unknown as readonly string[]) : (TABS as unknown as readonly string[]), 'agents');
  const summary = useWfSummary(from, to, clock.tz);
  const prev = useWfSummary(prevFrom, prevTo, clock.tz, { enabled: range.compare });
  const schedules = useWfSchedules(from, to);
  const prevSchedules = useWfSchedules(prevFrom, prevTo, { enabled: range.compare });
  const isToday = from === clock.today && to === clock.today;
  const live = useWfLive({ enabled: isToday && !isAgent });

  const index = useMemo(() => scheduleIndex(schedules.data), [schedules.data]);
  const isTimeOff = useMemo(() => timeOffTest(index, codes.categories), [index, codes.categories]);
  const prevIsTimeOff = useMemo(() => timeOffTest(scheduleIndex(prevSchedules.data), codes.categories), [prevSchedules.data, codes.categories]);
  const rows = summary.rows as SummaryRowLike[];
  const all = useMemo(() => adherenceTotals(rows, isTimeOff), [rows, isTimeOff]);
  const before = useMemo(() => (range.compare && !prev.isPending ? adherenceTotals(prev.rows as SummaryRowLike[], prevIsTimeOff) : null), [range.compare, prev.isPending, prev.rows, prevIsTimeOff]);

  /* Everyone on the company's queues in reach is listed, as Real-time adherence lists them:
     a person with no schedule and no duty history in these days has no summary row. */
  const viewer = useViewerReach();
  const duty = useAgentDuty();
  const people = useMemo(() => {
    const by = new Map<string, SummaryRowLike[]>();
    rows.forEach((r) => by.set(r.user_uuid, [...(by.get(r.user_uuid) || []), r]));
    if (!isAgent && viewer.level !== 'own' && !summary.isPending) Object.keys(duty.byUser || {}).forEach((k) => viewer.has(k) && !by.has(k) && by.set(k, []));
    return [...by.entries()]
      .map(([uuid, list]) => ({
        uuid,
        name: nameOf(uuid, list[0]?.name || (duty.byUser || {})[uuid]?.name),
        t: adherenceTotals(list, isTimeOff),
        noShow: list.some((r) => r.no_activity),
        noHistory: !list.length,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, isTimeOff, nameOf, isAgent, viewer, duty.byUser, summary.isPending]);

  const days = useMemo(() => datesBetween(from, to).filter((d) => d <= clock.today), [from, to, clock.today]);
  const byDay = useMemo(
    () =>
      days.map((d) => {
        const t = adherenceTotals(rows.filter((r) => r.date === d), isTimeOff);
        return { label: dayText(d), date: d, adh: t.adherence, conf: t.conformance, t };
      }),
    [days, rows, isTimeOff],
  );
  const byHour = useMemo(() => {
    if (len !== 1) return [];
    const list = rows
      .filter((r) => typeof r.adherence === 'number' && !isTimeOff(r))
      .map((r) => ({ blocks: index.get(`${r.user_uuid}|${r.date}`)?.blocks || [], exceptions: r.exceptions || [] }));
    return hourlyAdherence(list, codes.categories, from === clock.today ? clock.nowMin : null).map((h) => ({ label: h.label, adh: h.adherence, t: h }));
  }, [len, rows, isTimeOff, index, codes.categories, from, clock.today, clock.nowMin]);

  const exceptions = useMemo(() => {
    const out: { uuid: string; name: string; date: string; x: ExceptionLike; type: string }[] = [];
    rows.forEach((r) => {
      if (isTimeOff(r)) return;
      const sched = index.get(`${r.user_uuid}|${r.date}`);
      const shift = sched ? shiftOf(sched.blocks, codes.categories) : null;
      (r.exceptions || []).forEach((x) => out.push({ uuid: r.user_uuid, name: nameOf(r.user_uuid, r.name), date: r.date, x, type: exceptionType(x, shift, codes.categories) }));
    });
    return out.sort((a, b) => b.x.seconds - a.x.seconds);
  }, [rows, isTimeOff, index, codes.categories, nameOf]);
  const types = useMemo(
    () =>
      EXCEPTION_TYPES.map((t) => ({ label: t, value: Math.round(exceptions.filter((e) => e.type === t).reduce((s, e) => s + e.x.seconds, 0) / 60), color: TYPE_COLOUR[t] })).filter(
        (t) => t.value > 0,
      ),
    [exceptions],
  );

  useExportRows(
    isAgent ? 'my-adherence' : 'adherence',
    tab === 'exceptions'
      ? ['Person', 'Date', 'From', 'To', 'Scheduled', 'Expected', 'Actual', 'Minutes', 'Type']
      : ['Person', 'Scheduled (min)', 'In adherence (min)', 'Adherence %', 'Out of adherence (min)', 'Conformance %', 'Exceptions'],
    summary.isPending
      ? null
      : tab === 'exceptions'
        ? exceptions.map((e) => [e.name, e.date, e.x.start, e.x.end, codes.nameOf(e.x.expected), BUCKET_LABEL[expectedBucket(e.x.expected, codes.categories)], e.x.actual, Math.round(e.x.seconds / 60), e.type])
        : people.map((p) => [p.name, Math.round(p.t.scheduled_s / 60), Math.round(p.t.in_adherence_s / 60), p.t.adherence?.toFixed(1) ?? '', Math.round(p.t.out_s / 60), p.t.conformance?.toFixed(1) ?? '', p.t.exceptions]),
  );

  const series = len === 1 ? byHour : byDay;
  const trend = (
    <Panel title={isAgent ? 'My adherence and conformance' : 'Adherence and conformance'} right={<span className="ab-muted ab-small">{len === 1 ? 'by hour' : 'by day'}</span>}>
      {series.some((s) => s.adh != null) ? (
        <>
          <LineGoal data={series} yKey="adh" label="Adherence" goal={goal} min={0} max={100} more={len === 1 ? [] : [{ key: 'conf', label: 'Conformance' }]} />
          {len === 1 ? <Note>By hour: scheduled minutes less the minutes of the exceptions in that hour. Conformance has no per-hour figure, so it is shown for the day only.</Note> : null}
        </>
      ) : (
        <p className="ab-muted">No published schedule was measured in this range.</p>
      )}
    </Panel>
  );
  const why = (
    <Panel title="Where the time out of adherence went">
      {types.length ? (
        <div className="ab-donut-row">
          <Donut parts={types} centre={hrs(exceptions.reduce((s, e) => s + e.x.seconds, 0))} sub="out of adherence" />
          <SwatchLegend items={types.map((t) => ({ label: `${t.label} ${hrs(t.value * 60)}`, color: t.color }))} />
        </div>
      ) : (
        <p className="ab-muted">No exceptions in this range.</p>
      )}
    </Panel>
  );

  const exTable = (
    <Panel
      title={`${exceptions.length} ${exceptions.length === 1 ? 'exception' : 'exceptions'}`}
      right={<span className="ab-muted ab-small">Each stretch of a minute or more where the duty state was not the one the schedule expects{exceptions.length > 100 ? '. Longest 100 shown.' : ''}</span>}
      flush
    >
      {exceptions.length ? (
        <div className="ab-tw">
          <table className="ab-table wf-tbl">
            <thead>
              <tr>
                {isAgent ? null : <th>Person</th>}
                <th>When</th>
                <th>Scheduled</th>
                <th>Expected</th>
                <th>Actual</th>
                <th className="n">Minutes</th>
                <th>Type</th>
              </tr>
            </thead>
            <tbody>
              {exceptions.slice(0, 100).map((e, i) => (
                <tr key={i}>
                  {isAgent ? null : (
                    <td>
                      <PersonLink to={personHref({ uuid: e.uuid })} label={e.name}>
                        <Who name={e.name} />
                      </PersonLink>
                    </td>
                  )}
                  <td className="ab-tnum">
                    {dayText(e.date, clock.today)} {e.x.start}–{e.x.end}
                  </td>
                  <td>
                    <ActPill code={e.x.expected} codes={codes} />
                  </td>
                  <td>{BUCKET_LABEL[expectedBucket(e.x.expected, codes.categories)]}</td>
                  <td>{BUCKET_LABEL[e.x.actual as keyof typeof BUCKET_LABEL] || e.x.actual}</td>
                  <td className="n">{Math.round(e.x.seconds / 60)}</td>
                  <td>{e.type}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ab-panel-b ab-muted">No exceptions in this range.</div>
      )}
    </Panel>
  );

  const nowOf = (uuid: string) => live.rows.find((r) => r.user_uuid === uuid);
  const agentsTable = (
    <Panel title="Agents" right={<span className="ab-muted ab-small">Totals from scheduled_s and in_adherence_s, never an average of percentages</span>} flush>
      {summary.isPending ? (
        <EmptyState title="Loading adherence" icon="clock" />
      ) : !people.length ? (
        <EmptyState title="No duty history or published schedules in these days" icon="cal" />
      ) : (
        <div className="ab-tw">
          <table className="ab-table wf-tbl">
            <thead>
              <tr>
                <th>Person</th>
                <th className="n">Scheduled</th>
                <th className="n">In adherence</th>
                <th>Adherence</th>
                <th className="n">Out of adherence</th>
                <th className="n">Conformance</th>
                <th className="n">Exceptions</th>
                {isToday ? <th>Now</th> : null}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const now = isToday ? nowOf(p.uuid) : undefined;
                const measured = p.t.measured > 0;
                const reason = rows.find((r) => r.user_uuid === p.uuid && typeof r.adherence !== 'number')?.adherence_reason;
                return (
                  <tr key={p.uuid}>
                    <td>
                      <PersonLink to={personHref({ uuid: p.uuid })} label={p.name}>
                        <Who name={p.name} />
                      </PersonLink>
                      {p.noShow ? (
                        <>
                          {' '}
                          <Pill tone="crit">not signed in</Pill>
                        </>
                      ) : p.noHistory ? (
                        <>
                          {' '}
                          <Pill tone="mute">no duty in these days</Pill>
                        </>
                      ) : null}
                    </td>
                    <td className="n">{measured ? hrs(p.t.scheduled_s) : <span className="ab-muted ab-small">{p.t.timeOffDays ? 'Time off' : reason && reason !== 'needs schedules' ? reason.charAt(0).toUpperCase() + reason.slice(1) : 'Needs schedules'}</span>}</td>
                    <td className="n">{measured ? hrs(p.t.in_adherence_s) : ''}</td>
                    <td>{measured ? <AdhMeter value={p.t.adherence} goal={goal} /> : null}</td>
                    <td className="n">{measured ? hrs(p.t.out_s) : ''}</td>
                    <td className="n">{p.t.conformance == null ? '' : `${p.t.conformance.toFixed(1)}%`}</td>
                    <td className="n">{measured ? p.t.exceptions : ''}</td>
                    {isToday ? (
                      <td>
                        {!now ? null : now.timeOff ? (
                          <Pill tone="wfm">Time off</Pill>
                        ) : !now.judged ? (
                          <Pill tone="mute">Not scheduled</Pill>
                        ) : now.ok ? (
                          <Pill tone="good">On schedule</Pill>
                        ) : (
                          <Pill tone="warn">Off schedule</Pill>
                        )}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="n">{hrs(all.scheduled_s)}</td>
                <td className="n">{hrs(all.in_adherence_s)}</td>
                <td>
                  <AdhMeter value={all.adherence} goal={goal} />
                </td>
                <td className="n">{hrs(all.out_s)}</td>
                <td className="n">{all.conformance == null ? '' : `${all.conformance.toFixed(1)}%`}</td>
                <td className="n">{all.exceptions}</td>
                {isToday ? <td /> : null}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Panel>
  );

  const trendTable = (
    <Panel title={len === 1 ? 'By hour' : 'By day'} flush>
      <div className="ab-tw">
        <table className="ab-table wf-tbl">
          <thead>
            <tr>
              <th>{len === 1 ? 'Hour' : 'Day'}</th>
              <th className="n">Scheduled</th>
              <th>Adherence</th>
              {len === 1 ? null : <th className="n">Conformance</th>}
              <th className="n">Out of adherence</th>
            </tr>
          </thead>
          <tbody>
            {len === 1
              ? byHour.map((h) => (
                  <tr key={h.label}>
                    <td>
                      <b>{h.label}</b>
                    </td>
                    <td className="n">{hrs(h.t.scheduled)}</td>
                    <td>
                      <AdhMeter value={h.adh} goal={goal} empty="Nobody scheduled" />
                    </td>
                    <td className="n">{hrs(h.t.scheduled - h.t.inAdherence)}</td>
                  </tr>
                ))
              : byDay.map((d) => (
                  <tr key={d.date}>
                    <td>
                      <b>{dayText(d.date, clock.today)}</b>
                    </td>
                    <td className="n">{hrs(d.t.scheduled_s)}</td>
                    <td>
                      <AdhMeter value={d.adh} goal={goal} empty="Nobody scheduled" />
                    </td>
                    <td className="n">{d.conf == null ? '' : `${d.conf.toFixed(1)}%`}</td>
                    <td className="n">{hrs(d.t.out_s)}</td>
                  </tr>
                ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );

  /* An agent's one day: the published schedule above, the duty the server judged below. */
  const myDay = (() => {
    if (!isAgent || len !== 1) return null;
    const r = rows.find((x) => x.date === from);
    const sched = r ? index.get(`${r.user_uuid}|${r.date}`) : schedules.data?.find((s) => s.date === from);
    if (!sched?.published || !sched.blocks?.length) return null;
    const segs = judgedDuty(sched.blocks, r?.exceptions || [], codes.categories, from === clock.today ? clock.nowMin : null);
    return (
      <Panel title={`${dayText(from, clock.today)}: schedule and duty`}>
        <Timeline
          nowMin={from === clock.today ? clock.nowMin : null}
          rows={[
            { key: 's', label: 'Scheduled', lines: [{ segs: blockSegs(sched.blocks, codes), name: 'Scheduled' }] },
            { key: 'd', label: 'Duty', sub: 'in scheduled time', lines: [{ name: 'Duty', segs: segs.map((g) => ({ start: g.start, end: g.end, color: BUCKET_COLOUR[g.bucket], tip: `${BUCKET_LABEL[g.bucket]}\n${hm(g.start)}–${hm(g.end)}` })) }] },
          ]}
        />
        <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
          <SwatchLegend items={[...new Set(sched.blocks.map((b) => b.code))].map((c) => ({ label: codes.nameOf(c), color: actColour(c, codes.categories) }))} />
          <SwatchLegend items={(['on_duty', 'on_break', 'off_duty'] as const).map((b) => ({ label: BUCKET_LABEL[b], color: BUCKET_COLOUR[b] }))} />
        </div>
      </Panel>
    );
  })();

  const tabs = isAgent
    ? [
        { key: 'agents', label: 'My adherence' },
        { key: 'exceptions', label: 'My exceptions', count: exceptions.length },
      ]
    : [
        { key: 'agents', label: 'Agents' },
        { key: 'trend', label: len === 1 ? 'By hour' : 'By day' },
        { key: 'exceptions', label: 'Exceptions', count: exceptions.length },
      ];

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title={isAgent ? 'My adherence' : 'Adherence & conformance'}
        saveView
        sub={
          isAgent
            ? 'How closely you followed your published schedule. Only you see this.'
            : 'Did people hold the duty state their published schedule expects (adherence), did they work the on-queue time scheduled (conformance), and every stretch out of adherence (exceptions).'
        }
      />
      <FilterBar interval={false} compare note={`Days and ${clock.zoneLabel || `times in ${clock.tz}`}`} />
      <Kpis
        items={[
          {
            label: isAgent ? 'My adherence' : 'Adherence',
            icon: 'target',
            value: pct1(all.adherence),
            sub: (
              <>
                goal {goal}% {before ? <Delta cur={all.adherence} prev={before.adherence} format={(v) => v.toFixed(1)} unit=" pts" /> : null}
              </>
            ),
            tone: all.adherence != null && all.adherence < goal ? (all.adherence < 75 ? 'crit' : 'warn') : '',
            spark: byDay.length > 1 ? byDay.map((d) => d.adh) : byHour.map((h) => h.adh),
            tip: 'In-adherence minutes ÷ scheduled minutes, on published days. Time-off days are left out.',
          },
          {
            label: 'Conformance',
            icon: 'clock',
            value: pct1(all.conformance),
            sub: before ? <Delta cur={all.conformance} prev={before.conformance} format={(v) => v.toFixed(1)} unit=" pts" /> : 'on duty ÷ scheduled on queue',
            spark: byDay.length > 1 ? byDay.map((d) => d.conf) : undefined,
            tip: 'Minutes on duty (calls and wrap-up included), up to the scheduled on-queue minutes, ÷ minutes scheduled On queue - as the server works out conformance_pct.',
          },
          { label: 'Out of adherence', icon: 'alert', value: hrs(all.out_s), sub: `of ${hrs(all.scheduled_s)} scheduled` },
          { label: 'Exceptions', icon: 'trend', value: String(all.exceptions), sub: `a minute or longer · ${hrs(all.exception_s)}` },
          {
            label: 'Measured days',
            icon: 'cal',
            value: String(all.measured),
            sub: `${all.needs} need a published schedule · ${all.noActivity} not signed in${all.timeOffDays ? ` · ${all.timeOffDays} time off` : ''}`,
            tone: all.noActivity ? 'warn' : '',
          },
        ]}
      />
      <TabBar tabs={tabs as any} value={tab} onChange={setTab} />
      {tab === 'exceptions' ? (
        exTable
      ) : tab === 'trend' ? (
        <>
          {trend}
          {trendTable}
        </>
      ) : (
        <>
          <div className="ab-cols3">
            {trend}
            {why}
          </div>
          {isAgent ? myDay : agentsTable}
        </>
      )}
      <Note>
        Source: {summary.sources?.adherence || 'the agent-day summary'}
        {/needs schedules/i.test(String(summary.sources?.adherence || '')) ? '' : '. A day without a published schedule says “Needs schedules”'}; drafts never count. Write and publish schedules under{' '}
        {isAgent ? 'your supervisor’s schedule editor' : 'Edit schedules & time off'}.
      </Note>
      {summary.isError ? <Note>The adherence figures could not be loaded{summary.error?.message ? `: ${summary.error.message}` : ''}.</Note> : null}
      {summary.truncated ? <Note>The server cut this answer at {summary.maxRows} rows; choose a shorter range for every person-day.</Note> : null}
    </div>
  );
};

export default AdherencePage;
