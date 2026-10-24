import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { getCoverage } from '@/services/api';
import { addDays, coverageFigures, toMin, type CoverageBucketLike } from '@/lib/workforce-analytics';
import { StackBars } from '../kit/charts';
import { mmss } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, PageHead, Panel, Pill } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsTargets } from '../data/targets';
import { useWfClock } from './data';
import { Note, dayText, WfTag } from './parts';

/* Workforce › Planning › Coverage & staffing. POST /workforce/coverage per
   day: people scheduled on queue in PUBLISHED days against people needed,
   every half hour. Need = ceil(average calls in that half hour on the last
   four same weekdays × handle time ÷ 1800 s ÷ occupancy target). The calls are
   campaign calls for the whole company, so the figures are company-wide for
   every role that sees them; agents do not see this page. */

const unwrap = (reply: any) => reply?.data?.data ?? reply?.data ?? reply;

type When = 'today' | 'tomorrow' | 'next7';

export const useCoverageDays = (dates: string[], tz: string, opts: { handle?: number; occupancy?: number; enabled?: boolean } = {}) =>
  useQueries({
    queries: dates.map((date) => {
      const params = {
        date,
        timezone: tz,
        ...(opts.handle && opts.handle >= 30 ? { handle_seconds: Math.round(opts.handle) } : {}),
        ...(opts.occupancy && opts.occupancy >= 50 && opts.occupancy <= 100 ? { occupancy: opts.occupancy / 100 } : {}),
      };
      return {
        queryKey: ['workforce', 'coverage', params],
        queryFn: async () => unwrap(await getCoverage(params)),
        enabled: opts.enabled !== false && Boolean(tz),
        staleTime: 60 * 1000,
      };
    }),
  });

const gapPill = (b: CoverageBucketLike) =>
  b.need === 0 && b.scheduled === 0 ? (
    <span className="ab-muted ab-small">No calls, nobody on</span>
  ) : b.gap < 0 ? (
    <Pill tone="crit">{-b.gap} short</Pill>
  ) : b.gap > 0 && b.need > 0 ? (
    <Pill tone="info">{b.gap} spare</Pill>
  ) : b.need === 0 ? (
    <Pill tone="mute">No calls expected</Pill>
  ) : (
    <Pill tone="good">Covered</Pill>
  );

const CoveragePage = () => {
  const { reach } = useAnalyticsAccess();
  const { targets } = useAnalyticsTargets();
  const clock = useWfClock();
  const [params, setParams] = useSearchParams();
  const when = (['today', 'tomorrow', 'next7'].includes(params.get('when') || '') ? params.get('when') : 'today') as When;
  const [handle, setHandle] = useState('');
  const [occupancy, setOccupancy] = useState(String(targets.occupancyTargetPct));
  const dates = useMemo(
    () => (when === 'today' ? [clock.today] : when === 'tomorrow' ? [addDays(clock.today, 1)] : Array.from({ length: 7 }, (_, i) => addDays(clock.today, i + 1))),
    [when, clock.today],
  );
  const answers = useCoverageDays(dates, clock.tz, { handle: Number(handle), occupancy: Number(occupancy) });
  const days = answers.map((a, i) => ({ date: dates[i], data: a.data as any, pending: a.isPending, failed: a.isError }));
  const first = days[0]?.data || {};
  const buckets: CoverageBucketLike[] = Array.isArray(first.buckets) ? first.buckets : [];
  const f = coverageFigures(buckets);
  /* The server averages over the same weekdays that had calls (up to 4), so the label says how many. */
  const weeksUsed = Number(first.weeks_used) || 0;
  const callsHead = weeksUsed > 0 ? `Calls (average of ${weeksUsed} ${weeksUsed === 1 ? 'week' : 'weeks'})` : 'Calls (no history yet)';
  const setWhen = (v: When) => {
    const p = new URLSearchParams(params);
    if (v === 'today') p.delete('when');
    else p.set('when', v);
    setParams(p, { replace: true });
  };

  /* The working hours: half hours where anyone is scheduled or needed, with an hour either side. */
  const shown = useMemo(() => {
    const active = buckets.map((b, i) => (b.scheduled > 0 || b.need > 0 ? i : -1)).filter((i) => i >= 0);
    if (!active.length) return buckets.slice(16, 36);
    return buckets.slice(Math.max(0, active[0] - 2), Math.min(buckets.length, active[active.length - 1] + 3));
  }, [buckets]);
  const nowIdx = when === 'today' ? Math.floor(clock.nowMin / 30) : -1;

  const week = days.map((d) => {
    const b: CoverageBucketLike[] = Array.isArray(d.data?.buckets) ? d.data.buckets : [];
    const x = coverageFigures(b);
    return { ...d, label: dayText(d.date), x, scheduledPeople: Number(d.data?.scheduled_people) || 0, weeks: Number(d.data?.weeks_used) || 0 };
  });

  useExportRows(
    'coverage',
    when === 'next7' ? ['Day', 'Needed (h)', 'Scheduled (h)', 'Short half hours', 'History weeks'] : ['Half hour', callsHead, 'Needed', 'Scheduled', 'Gap'],
    days.some((d) => d.pending)
      ? null
      : when === 'next7'
        ? week.map((w) => [w.date, w.x.neededHours, w.x.scheduledHours, w.x.short, w.weeks])
        : buckets.map((b) => [b.start, b.calls, b.need, b.scheduled, b.gap]),
  );

  const bar = (
    <div className="ab-fbar">
      <div className="ab-fbar-box">
        <label className="ab-fld">
          <span>When</span>
          <select value={when} onChange={(e) => setWhen(e.target.value as When)}>
            <option value="today">Today</option>
            <option value="tomorrow">Tomorrow</option>
            <option value="next7">Next 7 days</option>
          </select>
        </label>
        <label className="ab-fld">
          <span>Handle time (s)</span>
          <input className="wf-in" type="number" min={30} placeholder={first.handle_seconds ? String(first.handle_seconds) : 'auto'} value={handle} onChange={(e) => setHandle(e.target.value)} />
        </label>
        <label className="ab-fld">
          <span>Occupancy %</span>
          <input className="wf-in" type="number" min={50} max={100} value={occupancy} onChange={(e) => setOccupancy(e.target.value)} />
        </label>
        <span className="ab-fnote">Need = calls × handle time ÷ 30 min ÷ occupancy, rounded up</span>
      </div>
    </div>
  );

  const head = (
    <PageHead
        tag={<WfTag />}
      title="Coverage & staffing"
      sub={
        <>
          People scheduled on queue against people needed, every half hour, so a gap can be fixed before the day starts.{' '}
          {reach === 'company' ? null : <b>Company-wide: the server cannot cut coverage by office or group yet.</b>}
        </>
      }
    />
  );

  if (when === 'next7') {
    const worst = [...week].sort((a, b) => b.x.short - a.x.short)[0];
    return (
      <div className="ab-page">
        {head}
        {bar}
        <Kpis
          items={[
            { label: 'Short half hours', icon: 'alert', value: String(week.reduce((s, w) => s + w.x.short, 0)), sub: 'over the next 7 days', tone: week.some((w) => w.x.short > 2) ? 'warn' : '' },
            { label: 'Needed', icon: 'users', value: `${Math.round(week.reduce((s, w) => s + w.x.neededHours, 0))} h`, sub: 'on-queue hours' },
            { label: 'Scheduled', icon: 'cal', value: `${Math.round(week.reduce((s, w) => s + w.x.scheduledHours, 0))} h`, sub: 'on-queue hours, published' },
            { label: 'Worst day', icon: 'target', value: worst?.x.short ? worst.label : 'None', sub: worst?.x.short ? `${worst.x.short} short half hours` : 'every day covered' },
          ]}
        />
        <Panel title="On-queue hours: scheduled and needed">
          {week.some((w) => w.pending) ? (
            <p className="ab-muted">Loading the next seven days</p>
          ) : (
            <StackBars grouped data={week.map((w) => ({ label: w.label, sch: w.x.scheduledHours, need: w.x.neededHours }))} keys={[{ key: 'sch', label: 'Scheduled' }, { key: 'need', label: 'Needed' }]} format={(v) => `${Math.round(v)} h`} />
          )}
        </Panel>
        <Panel title="Days" flush>
          <div className="ab-tw">
            <table className="ab-table wf-tbl">
              <thead>
                <tr>
                  <th>Day</th>
                  <th className="n">Needed</th>
                  <th className="n">Scheduled</th>
                  <th className="n">Short half hours</th>
                  <th>Biggest gap</th>
                  <th className="n">History</th>
                </tr>
              </thead>
              <tbody>
                {week.map((w) => (
                  <tr key={w.date}>
                    <td>
                      <b>{w.label}</b>
                    </td>
                    <td className="n">{w.pending ? '' : `${w.x.neededHours.toFixed(1)} h`}</td>
                    <td className="n">{w.pending ? '' : `${w.x.scheduledHours.toFixed(1)} h`}</td>
                    <td className="n">{w.pending ? '' : w.x.short}</td>
                    <td>{w.pending ? <span className="ab-muted ab-small">Loading</span> : w.failed ? <span className="ab-muted ab-small">Could not load</span> : w.x.worst ? <Pill tone="crit">{-w.x.worst.gap} short at {w.x.worst.start}</Pill> : <Pill tone="good">Covered</Pill>}</td>
                    <td className="n">{w.pending ? '' : `${w.weeks} of 4`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Note>{first.note || 'Need = average calls of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target.'} Calls are campaign calls; inbound queue calls are not counted yet.</Note>
      </div>
    );
  }

  return (
    <div className="ab-page">
      {head}
      {bar}
      <Kpis
        items={[
          {
            label: 'Scheduled people',
            icon: 'users',
            value: String(Number(first.scheduled_people) || 0),
            sub: `on queue in a published day${first.published_days != null ? ` · ${first.published_days} published ${Number(first.published_days) === 1 ? 'day' : 'days'}` : ''}`,
          },
          { label: 'Peak need', icon: 'target', value: String(f.peakNeed), sub: 'people at the busiest half hour' },
          { label: 'Short half hours', icon: 'alert', value: String(f.short), sub: f.worst ? `worst ${f.worst.start}` : 'need covered all day', tone: f.short > 3 ? 'crit' : f.short ? 'warn' : '' },
          { label: 'Spare half hours', icon: 'check', value: String(f.spare), sub: 'more scheduled than needed' },
          { label: 'History used', icon: 'clock', value: `${Number(first.weeks_used) || 0} of 4`, sub: `same weekdays · handle ${mmss(Number(first.handle_seconds) || 0)}` },
        ]}
      />
      <Panel title={`Scheduled against needed, ${when === 'today' ? 'today' : 'tomorrow'}`} right={<span className="ab-muted ab-small">Half hours in {first.bucket_timezone || clock.tz}</span>}>
        {days[0]?.pending ? (
          <p className="ab-muted">Loading coverage</p>
        ) : days[0]?.failed ? (
          <EmptyState title="Coverage could not be loaded" icon="alert" />
        ) : (
          <StackBars grouped data={shown.map((b) => ({ label: b.start, sch: b.scheduled, need: b.need }))} keys={[{ key: 'sch', label: 'Scheduled' }, { key: 'need', label: 'Needed' }]} />
        )}
      </Panel>
      <Panel title="Every half hour" right={<span className="ab-muted ab-small">{shown.length < buckets.length ? `${shown[0]?.start}–${shown[shown.length - 1]?.start} shown; the server returns all ${buckets.length}` : ''}</span>} flush>
        <div className="ab-tw">
          <table className="ab-table wf-tbl">
            <thead>
              <tr>
                <th>Half hour</th>
                <th className="n">{callsHead}</th>
                <th className="n">Needed</th>
                <th className="n">Scheduled</th>
                <th>Gap</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => {
                const isNow = Math.floor((toMin(b.start) || 0) / 30) === nowIdx;
                return (
                  <tr key={b.start} style={isNow ? { background: 'var(--accent-wash)' } : undefined}>
                    <td className="ab-tnum">
                      <b>{b.start}</b> {isNow ? <Pill tone="live">Now</Pill> : null}
                    </td>
                    <td className="n">{Number(b.calls).toFixed(1)}</td>
                    <td className="n">{b.need}</td>
                    <td className="n">{b.scheduled}</td>
                    <td>{gapPill(b)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <Note>{first.note || 'Need = average calls of the last four same weekdays × handle time ÷ 30 min ÷ occupancy target.'} Only published days count; drafts are left out.</Note>
    </div>
  );
};

export default CoveragePage;
