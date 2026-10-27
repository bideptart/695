import { useMemo } from 'react';
import { useTimeOff } from '@/hooks/use-workforce';
import { breakFigures, breakInWindow, covers, datesBetween, occupancyTotals, rangeWindow, type BreakRowLike, type SummaryRowLike, type TimeOffRowLike } from '@/lib/workforce-analytics';
import { Donut, HBars } from '../kit/charts';
import { hhmm } from '../kit/format';
import { useExportRows } from '../kit/head-actions';
import { useTab } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill, SkelBlock, TabBar, Who } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { clockOnDay } from '../people/parts';
import { PersonLink, usePersonHref } from '../people/person-link';
import { useAdherenceRange } from './adherence';
import { useWfBreaks, useWfClock, useWfCodes, useWfNames, useWfSummary } from './data';
import { Note, SwatchLegend, actColour, clockIn, dateIn, dayText, hrs, pct0, WfTag } from './parts';

/* Workforce › Performance › Breaks & time away (agents: My breaks). Every
   break from the agent-day breaks list with its reason's allowance
   (limit_minutes in Company › Activity codes), time on break from the
   agent-day summary, and approved time off. It is not shrinkage: 695 does not
   add up paid time or planned against actual. */

const BreaksPage = () => {
  const personHref = usePersonHref();
  const { isAgent } = useAnalyticsAccess();
  const clock = useWfClock();
  const codes = useWfCodes();
  const nameOf = useWfNames();
  const { range, from, to, prevFrom, prevTo } = useAdherenceRange('today');
  const [tab, setTab] = useTab(isAgent ? ['breaks', 'timeoff'] : ['people', 'breaks', 'timeoff'], isAgent ? 'breaks' : 'people');
  const breaks = useWfBreaks(from, to, clock.tz);
  const prev = useWfBreaks(prevFrom, prevTo, clock.tz, { enabled: range.compare });
  const summary = useWfSummary(from, to, clock.tz);
  const timeOff = useTimeOff({});
  const rows = breaks.rows as BreakRowLike[];
  /* The agent-day summary's rule, so this page and Time on break agree: a break
     counts (and is judged against its allowance) on the day it began; one
     carried over from before the range adds only its minutes inside it. */
  const win = useMemo(() => rangeWindow(from, to, clock.tz), [from, to, clock.tz]);
  const f = useMemo(() => breakFigures(rows, win), [rows, win]);
  const prevCount = useMemo(() => breakFigures(prev.rows as BreakRowLike[], rangeWindow(prevFrom, prevTo, clock.tz)).count, [prev.rows, prevFrom, prevTo, clock.tz]);
  const occ = useMemo(() => occupancyTotals(summary.rows as SummaryRowLike[]), [summary.rows]);
  const days = useMemo(() => datesBetween(from, to), [from, to]);
  const approved = useMemo(
    () => ((timeOff.data?.rows || []) as TimeOffRowLike[]).filter((r) => r.status === 'approved' && days.some((d) => covers(r, d))),
    [timeOff.data, days],
  );
  const approvedDays = approved.reduce((s, r) => s + days.filter((d) => covers(r, d)).length, 0);

  const byReason = f.byReason.map((r) => ({ ...r, label: codes.nameOf(r.key) !== r.key ? codes.nameOf(r.key) : r.reason, color: actColour(r.key, codes.categories) }));
  const limited = byReason.filter((r) => r.limit && r.limit > 0 && r.count > 0);

  const people = useMemo(() => {
    const ids = new Set<string>([...rows.map((b) => b.user_uuid), ...(summary.rows as SummaryRowLike[]).filter((r) => Number(r.signed_in_s) > 0).map((r) => r.user_uuid)]);
    return [...ids]
      .map((uuid) => {
        const list = rows.filter((b) => b.user_uuid === uuid);
        const sum = occupancyTotals((summary.rows as SummaryRowLike[]).filter((r) => r.user_uuid === uuid));
        const own = breakFigures(list, win);
        const counted = list.filter((b) => breakInWindow(b, win).began);
        const over = counted.filter((b) => b.over_by_s > 0);
        const longest = list.reduce<BreakRowLike | null>((m, b) => (!m || b.seconds > m.seconds ? b : m), null);
        return { uuid, name: nameOf(uuid, list[0]?.name || (summary.rows as SummaryRowLike[]).find((r) => r.user_uuid === uuid)?.name), list, count: own.count, carried: own.carried, seconds: own.seconds, sum, over, longest };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, summary.rows, nameOf, win]);

  const sorted = useMemo(() => [...rows].sort((a, b) => b.over_by_s - a.over_by_s || b.seconds - a.seconds), [rows]);
  const longestOver = f.longestOver;

  useExportRows(
    isAgent ? 'my-breaks' : 'breaks',
    ['Person', 'Reason', 'Category', 'Started', 'Ended', 'Minutes', 'Allowance (min)', 'Over (min)', 'Set by'],
    breaks.isPending
      ? null
      : sorted.map((b) => [
          nameOf(b.user_uuid, b.name),
          b.reason || '',
          codes.categoryLabel(b.reason_id) || '',
          new Date(b.started).toISOString(),
          b.ended ? new Date(b.ended).toISOString() : 'still on break',
          Math.round(b.seconds / 60),
          b.allowance_minutes ?? '',
          b.over_by_s ? Math.round(b.over_by_s / 60) : '',
          b.source || '',
        ]),
  );

  /* One day shown: "12:52", or "23 Oct, 12:52" for a break that began on an earlier day. */
  const when = (ms: number) => (days.length > 1 ? `${dayText(dateIn(ms, clock.tz))} ${clockIn(ms, clock.tz)}` : clockOnDay(ms, clock.tz, from));
  const breakTable = (
    <Panel
      title={`${rows.length} ${rows.length === 1 ? 'break' : 'breaks'}`}
      right={
        <span className="ab-muted ab-small">
          {rows.length > 80 ? '80 with the most time over the allowance shown. ' : ''}
          {f.carried ? `${f.carried} began before ${days.length > 1 ? 'these dates' : 'this day'}: listed with its date, counted on the day it began. ` : ''}A reason with no limit has no allowance.
        </span>
      }
      flush
    >
      {rows.length ? (
        <div className="ab-tw">
          <table className="ab-table wf-tbl">
            <thead>
              <tr>
                {isAgent ? null : <th>Person</th>}
                <th>Reason</th>
                <th>Category</th>
                <th>Started</th>
                <th>Ended</th>
                <th className="n">Length</th>
                <th className="n">Allowance</th>
                <th>Over</th>
                <th>Set by</th>
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, 80).map((b, i) => (
                <tr key={`${b.user_uuid}-${b.started}-${i}`}>
                  {isAgent ? null : (
                    <td>
                      <PersonLink to={personHref({ uuid: b.user_uuid })} label={nameOf(b.user_uuid, b.name)}>
                        <Who name={nameOf(b.user_uuid, b.name)} />
                      </PersonLink>
                    </td>
                  )}
                  <td>
                    <Pill tone="warn" dot>
                      {b.reason || 'Break'}
                    </Pill>
                  </td>
                  <td className="ab-small">{codes.categoryLabel(b.reason_id) || ''}</td>
                  <td className="ab-tnum">{when(b.started)}</td>
                  <td className="ab-tnum">{b.ended ? clockIn(b.ended, clock.tz) : <Pill tone="live">On it now</Pill>}</td>
                  <td className="n">{Math.round(b.seconds / 60)} min</td>
                  <td className="n">{b.allowance_minutes ? `${b.allowance_minutes} min` : <span className="ab-muted">None</span>}</td>
                  <td>{b.over_by_s > 0 ? <Pill tone={b.over_by_s >= 300 ? 'crit' : 'warn'}>+{Math.round(b.over_by_s / 60)} min</Pill> : null}</td>
                  <td className="ab-small">{b.source ? b.source.charAt(0).toUpperCase() + b.source.slice(1) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ab-panel-b ab-muted">{breaks.isPending ? 'Loading breaks' : 'No breaks in this range.'}</div>
      )}
    </Panel>
  );

  const peopleTable = (
    <Panel title="By person" right={<span className="ab-muted ab-small">Allowance = limit_minutes of the reason in Company › Activity codes</span>} flush>
      {people.length ? (
        <div className="ab-tw">
          <table className="ab-table wf-tbl">
            <thead>
              <tr>
                <th>Person</th>
                <th className="n">Breaks</th>
                <th className="n">Time on break</th>
                <th className="n">Share of signed in</th>
                <th className="n">Over allowance</th>
                <th className="n">Over by</th>
                <th>Longest</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.uuid}>
                  <td>
                    <PersonLink to={personHref({ uuid: p.uuid })} label={p.name}>
                      <Who name={p.name} />
                    </PersonLink>
                  </td>
                  <td className="n">
                    {p.count}
                    {p.carried ? <span className="ab-muted ab-small">{` + ${p.carried} from an earlier day`}</span> : null}
                  </td>
                  <td className="n">{hhmm(p.seconds)}</td>
                  <td className="n">{p.sum.signed_in_s ? pct0((p.sum.break_s / p.sum.signed_in_s) * 100) : <span className="ab-muted ab-small">Not signed in</span>}</td>
                  <td className="n">{p.over.length ? <Pill tone={p.over.length > 2 ? 'crit' : 'warn'}>{p.over.length}</Pill> : '0'}</td>
                  <td className="n">{p.over.length ? `${Math.round(p.over.reduce((s, b) => s + b.over_by_s, 0) / 60)} min` : ''}</td>
                  <td className="ab-small">{p.longest ? `${p.longest.reason || 'Break'} · ${Math.round(p.longest.seconds / 60)} min` : <span className="ab-muted">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        breaks.isPending ? (
          <SkelBlock table rows={3} />
        ) : (
          <div className="ab-panel-b ab-muted">Nobody took a break in this range.</div>
        )
      )}
    </Panel>
  );

  const timeOffTable = (
    <Panel
      title={isAgent ? 'My approved time off' : 'Approved time off in this range'}
      right={<span className="ab-muted ab-small">Whole days. The approval wrote them into the schedule, so adherence expects Off duty</span>}
      flush
    >
      {approved.length ? (
        <div className="ab-tw">
          <table className="ab-table wf-tbl">
            <thead>
              <tr>
                {isAgent ? null : <th>Person</th>}
                <th>Code</th>
                <th>Dates</th>
                <th className="n">Days in range</th>
                <th>Decided</th>
              </tr>
            </thead>
            <tbody>
              {approved.map((r, i) => (
                <tr key={r.id || i}>
                  {isAgent ? null : (
                    <td>
                      <PersonLink to={personHref({ uuid: r.user_uuid })} label={nameOf(r.user_uuid)}>
                        <Who name={nameOf(r.user_uuid)} />
                      </PersonLink>
                    </td>
                  )}
                  <td>
                    <Pill tone="wfm">{codes.nameOf(r.code)}</Pill>
                  </td>
                  <td className="ab-tnum ab-small">
                    {dayText(r.date_from)}
                    {r.date_to !== r.date_from ? ` to ${dayText(r.date_to)}` : ''}
                  </td>
                  <td className="n">{days.filter((d) => covers(r, d)).length}</td>
                  <td className="ab-small ab-muted">{r.decided_by ? nameOf(String(r.decided_by)) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ab-panel-b ab-muted">No approved time off in this range.</div>
      )}
    </Panel>
  );

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title={isAgent ? 'My breaks' : 'Breaks & time away'}
        saveView
        sub={
          isAgent
            ? 'Your breaks against their allowance, and your approved time off. Only you see this.'
            : 'Time on break by reason, breaks that went over the allowance of their reason, and approved time off. Not shrinkage: 695 has no planned against actual split yet.'
        }
      />
      <FilterBar interval={false} compare note={`Days and ${clock.zoneLabel || `times in ${clock.tz}`}`} />
      <Kpis
        items={[
          { label: 'Time on break', icon: 'pause', value: hhmm(occ.break_s), sub: occ.signed_in_s ? `${((occ.break_s / occ.signed_in_s) * 100).toFixed(1)}% of signed-in time` : 'nobody signed in', tip: 'break_s in the agent-day summary: every On break stretch, whatever the reason.' },
          {
            label: 'Breaks taken',
            icon: 'trend',
            value: String(f.count),
            sub:
              [range.compare && !prev.isPending ? `${prevCount} the period before` : '', f.carried ? `${f.carried} carried over from an earlier day` : '']
                .filter(Boolean)
                .join(' · ') || ' ',
          },
          {
            label: 'Over allowance',
            icon: 'alert',
            value: String(f.over),
            sub: f.over ? `${Math.round(f.overSeconds / 60)} min over in total` : 'every break within its limit',
            tone: f.over > 5 ? 'crit' : f.over ? 'warn' : '',
            tip: 'Breaks longer than limit_minutes of their reason (over_by_s).',
          },
          {
            label: 'Longest over',
            icon: 'clock',
            value: longestOver ? `+${Math.round(longestOver.over_by_s / 60)} min` : 'None',
            sub: longestOver ? `${isAgent ? '' : `${nameOf(longestOver.user_uuid, longestOver.name).split(' ')[0]} · `}${longestOver.reason || 'Break'}` : ' ',
          },
          {
            label: 'Approved time off',
            icon: 'sun',
            value: `${approvedDays} ${approvedDays === 1 ? 'day' : 'days'}`,
            sub: isAgent ? 'in this range' : ((n) => `${n} ${n === 1 ? 'person' : 'people'} in this range`)(new Set(approved.map((r) => r.user_uuid)).size),
          },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="Time on break by reason">
          {byReason.length ? (
            <div className="ab-donut-row">
              <Donut parts={byReason.map((r) => ({ label: r.label, value: Math.round(r.seconds / 60), color: r.color }))} centre={hhmm(f.seconds)} sub="on break" />
              <SwatchLegend items={byReason.map((r) => ({ label: `${r.label} ${hrs(r.seconds)} · ${r.count}`, color: r.color }))} />
            </div>
          ) : (
            <p className="ab-muted">No breaks in this range.</p>
          )}
        </Panel>
        <Panel title="Over the allowance, by reason">
          {limited.length ? (
            <>
              <HBars
                items={limited.map((r) => ({ label: `${r.label} (${r.limit} min)`, value: Math.round((r.over / r.count) * 100), tip: `${r.label}: ${r.over} of ${r.count} breaks over ${r.limit} min` }))}
                format={(v) => `${v}%`}
                color="var(--warn)"
              />
              <Note>Share of breaks of that reason that went over its limit.</Note>
            </>
          ) : (
            <p className="ab-muted">No breaks with a limit in this range.</p>
          )}
        </Panel>
      </div>
      <TabBar
        tabs={
          (isAgent
            ? [
                { key: 'breaks', label: 'My breaks', count: rows.length },
                { key: 'timeoff', label: 'My time off', count: approved.length },
              ]
            : [
                { key: 'people', label: 'By person' },
                { key: 'breaks', label: 'Every break', count: rows.length },
                { key: 'timeoff', label: 'Time off', count: approved.length },
              ]) as any
        }
        value={tab}
        onChange={setTab}
      />
      {tab === 'timeoff' ? timeOffTable : tab === 'breaks' ? breakTable : peopleTable}
      {breaks.isError ? <EmptyState title="The breaks could not be loaded" icon="alert" /> : null}
      <Note>
        Sources: the agent-day breaks list (reason, start, end, allowance, set by), the agent-day summary for time on break, and approved time-off requests. Busy, meetings and
        training travel as On break with their reason, so they appear here; they have no allowance unless one is set.
      </Note>
    </div>
  );
};

export default BreaksPage;
