import { useMemo } from 'react';
import { datesBetween, occupancyTotals, type SummaryRowLike } from '@/lib/workforce-analytics';
import { Donut, HBars, LineGoal } from '../kit/charts';
import { hhmm } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { Delta, EmptyState, FilterBar, Kpis, PageHead, Panel, SkelBlock, Who } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { PersonLink, usePersonHref } from '../people/person-link';
import { useAnalyticsTargets } from '../data/targets';
import { useAdherenceRange } from './adherence';
import { useWfClock, useWfNames, useWfSummary } from './data';
import { Note, OccMeter, SwatchLegend, clockIn, dayText, pct0, WfTag } from './parts';

/* Workforce › Performance › Occupancy & productive time (agents: My
   occupancy). The agent-day summary already works both figures out per
   person-day (occupancy_pct, productive_pct); the totals here are worked out
   again from the seconds the same way, so they are never an average of
   percentages. */

const OccupancyPage = () => {
  const personHref = usePersonHref();
  const { isAgent } = useAnalyticsAccess();
  const { targets } = useAnalyticsTargets();
  const target = targets.occupancyTargetPct;
  const clock = useWfClock();
  const nameOf = useWfNames();
  const { range, from, to, prevFrom, prevTo } = useAdherenceRange('today');
  const summary = useWfSummary(from, to, clock.tz);
  const prev = useWfSummary(prevFrom, prevTo, clock.tz, { enabled: range.compare });
  const rows = summary.rows as SummaryRowLike[];
  const t = useMemo(() => occupancyTotals(rows), [rows]);
  const before = useMemo(() => (range.compare && !prev.isPending ? occupancyTotals(prev.rows as SummaryRowLike[]) : null), [range.compare, prev.isPending, prev.rows]);
  const days = useMemo(() => datesBetween(from, to).filter((d) => d <= clock.today), [from, to, clock.today]);
  const byDay = useMemo(
    () =>
      days.map((d) => {
        const x = occupancyTotals(rows.filter((r) => r.date === d));
        return { date: d, label: dayText(d), occ: x.occupancy, prod: x.productive, x };
      }),
    [days, rows],
  );
  const people = useMemo(() => {
    const by = new Map<string, SummaryRowLike[]>();
    rows.forEach((r) => by.set(r.user_uuid, [...(by.get(r.user_uuid) || []), r]));
    return [...by.entries()].map(([uuid, list]) => ({ uuid, name: nameOf(uuid, list[0]?.name), x: occupancyTotals(list) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, nameOf]);

  const parts = [
    { label: 'On calls', value: t.on_call_s, color: 'var(--ab-s1)' },
    { label: 'Wrap-up', value: t.wrapup_s, color: 'var(--ab-s3)' },
    { label: 'Free on duty', value: t.free_s, color: 'var(--surface-3)' },
    { label: 'On break', value: t.break_s, color: 'var(--brk)' },
    { label: 'Missed too many', value: t.missed_s, color: 'var(--ab-s2)' },
  ].filter((p) => p.value > 0);

  useExportRows(
    isAgent ? 'my-occupancy' : 'occupancy',
    ['Person', 'Signed in (min)', 'On duty (min)', 'Calls + wrap-up (min)', 'Free (min)', 'On break (min)', 'Calls', 'Occupancy %', 'Productive %'],
    summary.isPending
      ? null
      : people.map((p) => [p.name, Math.round(p.x.signed_in_s / 60), Math.round(p.x.on_duty_s / 60), Math.round(p.x.busy_s / 60), Math.round(p.x.free_s / 60), Math.round(p.x.break_s / 60), p.x.calls, p.x.occupancy?.toFixed(1) ?? '', p.x.productive?.toFixed(1) ?? '']),
  );

  const firstLast = (first: number | null, last: number | null) =>
    first ? `${clockIn(first, clock.tz)}–${to === clock.today && last && Date.now() - last < 120000 ? 'now' : clockIn(last, clock.tz)}` : '';

  const chart =
    days.length > 1 ? (
      <Panel title={isAgent ? 'My occupancy and productive time by day' : 'Occupancy and productive time by day'}>
        <LineGoal data={byDay} yKey="occ" label="Occupancy" more={[{ key: 'prod', label: 'Productive' }]} goal={target} min={0} max={100} />
      </Panel>
    ) : isAgent ? null : (
      <Panel title="Occupancy by person">
        {people.some((p) => p.x.occupancy != null) ? (
          <HBars
            items={people
              .filter((p) => p.x.occupancy != null)
              .sort((a, b) => (b.x.occupancy || 0) - (a.x.occupancy || 0))
              .map((p) => ({ label: p.name, value: Math.round(p.x.occupancy || 0), tip: `${p.name}: ${pct0(p.x.occupancy)} occupancy` }))}
            format={(v) => `${v}%`}
          />
        ) : (
          <p className="ab-muted">Nobody was on duty in this range.</p>
        )}
      </Panel>
    );

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title={isAgent ? 'My occupancy' : 'Occupancy & productive time'}
        saveView
        sub={
          isAgent
            ? 'How busy you were while on duty, and how much of your signed-in time went on calls. Only you see this.'
            : 'How busy people were while on duty (occupancy), and how much of their signed-in time went on calls and wrap-up (productive).'
        }
      />
      <FilterBar interval={false} compare note={`Days and ${clock.zoneLabel || `times in ${clock.tz}`}`} />
      <Kpis
        items={[
          {
            label: isAgent ? 'My occupancy' : 'Occupancy',
            icon: 'gauge',
            value: pct0(t.occupancy, 'Not on duty'),
            sub: (
              <>
                target {target}% {before ? <Delta cur={t.occupancy} prev={before.occupancy} better="up" format={(v) => v.toFixed(1)} unit=" pts" /> : null}
              </>
            ),
            tone: t.occupancy != null && t.occupancy > 92 ? 'crit' : t.occupancy != null && t.occupancy > target + 5 ? 'warn' : '',
            spark: byDay.length > 1 ? byDay.map((d) => d.occ) : undefined,
            tip: '(On calls + wrap-up) ÷ (on calls + wrap-up + free on duty): occupancy_pct of the agent-day summary.',
          },
          { label: 'Productive', icon: 'clock', value: pct0(t.productive, 'Not signed in'), sub: 'calls + wrap-up ÷ signed in', tip: '(On calls + wrap-up) ÷ signed-in time, breaks included: productive_pct.' },
          { label: 'On duty', icon: 'headset', value: hhmm(t.on_duty_s), sub: `of ${hhmm(t.signed_in_s)} signed in` },
          { label: 'On calls & wrap-up', icon: 'phone', value: hhmm(t.busy_s), sub: `${t.calls} connected ${t.calls === 1 ? 'call' : 'calls'}` },
          { label: 'Free on duty', icon: 'pause', value: hhmm(t.free_s), sub: 'on duty, no call' },
        ]}
      />
      <div className="ab-cols2">
        {chart}
        <Panel title={isAgent ? 'Where my signed-in time went' : 'Where signed-in time went'}>
          {parts.length ? (
            <div className="ab-donut-row">
              <Donut parts={parts.map((p) => ({ ...p, value: Math.round(p.value / 60) }))} centre={hhmm(t.signed_in_s)} sub="signed in" />
              <SwatchLegend items={parts.map((p) => ({ label: `${p.label} ${hhmm(p.value)}`, color: p.color }))} />
            </div>
          ) : (
            <p className="ab-muted">Nobody was signed in to the queues in this range.</p>
          )}
        </Panel>
      </div>
      {isAgent ? (
        <Panel title="My days" flush>
          {byDay.filter((d) => d.x.signed_in_s > 0).length ? (
            <div className="ab-tw">
              <table className="ab-table wf-tbl">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th className="n">Signed in</th>
                    <th className="n">On duty</th>
                    <th className="n">Calls + wrap-up</th>
                    <th className="n">On break</th>
                    <th>Occupancy</th>
                    <th className="n">Productive</th>
                    <th>First – last</th>
                  </tr>
                </thead>
                <tbody>
                  {byDay
                    .filter((d) => d.x.signed_in_s > 0)
                    .map((d) => (
                      <tr key={d.date}>
                        <td>
                          <b>{dayText(d.date, clock.today)}</b>
                        </td>
                        <td className="n">{hhmm(d.x.signed_in_s)}</td>
                        <td className="n">{hhmm(d.x.on_duty_s)}</td>
                        <td className="n">{hhmm(d.x.busy_s)}</td>
                        <td className="n">{hhmm(d.x.break_s)}</td>
                        <td>
                          <OccMeter value={d.x.occupancy} target={target} />
                        </td>
                        <td className="n">{pct0(d.x.productive, '')}</td>
                        <td className="ab-tnum ab-small">{firstLast(d.x.first, d.x.last)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ab-panel-b ab-muted">You were not signed in to the queues in this range.</div>
          )}
        </Panel>
      ) : (
        <Panel title="Agents" right={<span className="ab-muted ab-small">Over 92% for long stretches is a burn-out risk; far below the target means more people than calls</span>} flush>
          {summary.isPending ? (
            <SkelBlock table rows={4} />
          ) : !people.length ? (
            <EmptyState title="Nobody was signed in to the queues in this range" icon="users" />
          ) : (
            <div className="ab-tw">
              <table className="ab-table wf-tbl">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th className="n">Signed in</th>
                    <th className="n">On duty</th>
                    <th className="n">Calls + wrap-up</th>
                    <th className="n">Free</th>
                    <th className="n">On break</th>
                    <th className="n">Calls</th>
                    <th>Occupancy</th>
                    <th className="n">Productive</th>
                    <th>First – last</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.uuid}>
                      <td>
                        <PersonLink to={personHref({ uuid: p.uuid })} label={p.name}>
                          <Who name={p.name} sub={p.x.missed_s ? `Missed too many: ${Math.round(p.x.missed_s / 60)} min` : undefined} />
                        </PersonLink>
                      </td>
                      <td className="n">{hhmm(p.x.signed_in_s)}</td>
                      <td className="n">{hhmm(p.x.on_duty_s)}</td>
                      <td className="n">{hhmm(p.x.busy_s)}</td>
                      <td className="n">{hhmm(p.x.free_s)}</td>
                      <td className="n">{hhmm(p.x.break_s)}</td>
                      <td className="n">{p.x.calls}</td>
                      <td>
                        <OccMeter value={p.x.occupancy} target={target} />
                      </td>
                      <td className="n">{p.x.productive == null ? <span className="ab-muted ab-small">Not signed in</span> : pct0(p.x.productive)}</td>
                      <td className="ab-tnum ab-small">{p.x.first ? firstLast(p.x.first, p.x.last) : <span className="ab-muted">Not signed in</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
      <Note>Source: the agent-day summary (signed_in_s, on_duty_s, on_call_s, wrapup_s, free_s, break_s, missed_s, connected_calls, first_start, last_end). Target {target}% from Definitions & targets; the coverage need uses the same target.</Note>
    </div>
  );
};

export default OccupancyPage;
