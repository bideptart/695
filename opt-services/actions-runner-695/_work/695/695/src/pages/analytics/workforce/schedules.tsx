import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { shiftDate, weekOf } from '@/lib/workforce';
import { cleanBlocks, hm, isTimeOffCode, isTimeOffDay, shiftOf, toMin, type ScheduleRowLike } from '@/lib/workforce-analytics';
import { Donut } from '../kit/charts';
import { useExportRows } from '../kit/head-actions';
import { useTab } from '../kit/range';
import { EmptyState, Kpis, PageHead, Panel, Pill, TabBar, Who } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { useWfClock, useWfCodes, useWfLive, useWfNames, useWfSchedules } from './data';
import { ActPill, MiniBar, Note, SwatchLegend, Timeline, actColour, blockSegs, dayText, hrs, WfTag } from './parts';

/* Workforce › Planning › Schedules (agents: My schedule). agent_schedules,
   read only: every person-day by day or by week, published or still a draft.
   Writing and publishing stay in the schedule editor; adherence and coverage
   only ever count published days. */

const minutesOf = (row: ScheduleRowLike, pick: (code: string) => boolean) =>
  cleanBlocks(row.blocks).reduce((s, b) => s + (pick(b.code) ? (toMin(b.end) as number) - (toMin(b.start) as number) : 0), 0);

const SchedulesPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const clock = useWfClock();
  const codes = useWfCodes();
  const nameOf = useWfNames();
  const [tab, setTab] = useTab(['day', 'week'], 'day');
  const [params, setParams] = useSearchParams();
  const wk = params.get('week') === '1' ? 1 : 0;
  const week = useMemo(() => weekOf(shiftDate(clock.today, wk * 7)), [clock.today, wk]);
  const todayRows = useWfSchedules(clock.today, clock.today);
  const weekRows = useWfSchedules(week[0], week[6]);
  const live = useWfLive({ enabled: isAgent });

  const today = (todayRows.data || []).filter((r) => r.date === clock.today);
  const weekList = weekRows.data || [];
  const working = today.filter((r) => r.published && shiftOf(r.blocks, codes.categories));
  const offToday = today.filter((r) => r.published && isTimeOffDay(r, codes.categories));
  const cells = weekList.filter((r) => cleanBlocks(r.blocks).length);
  const drafts = cells.filter((r) => !r.published);
  const onQueueMin = cells.filter((r) => r.published).reduce((s, r) => s + minutesOf(r, (c) => c === 'on_queue'), 0);
  const people = useMemo(() => {
    const ids = [...new Set([...weekList.map((r) => r.user_uuid), ...(tab === 'day' ? today.map((r) => r.user_uuid) : [])])];
    return ids.map((uuid) => ({ uuid, name: nameOf(uuid) })).sort((a, b) => a.name.localeCompare(b.name));
  }, [weekList, today, tab, nameOf]);

  const mix = useMemo(() => {
    const m = new Map<string, number>();
    today
      .filter((r) => r.published)
      .forEach((r) =>
        cleanBlocks(r.blocks).forEach((b) => {
          if (isTimeOffCode(b.code, codes.categories)) return;
          m.set(b.code, (m.get(b.code) || 0) + (toMin(b.end) as number) - (toMin(b.start) as number));
        }),
      );
    return [...m.entries()].map(([code, min]) => ({ label: codes.nameOf(code), value: min, color: actColour(code, codes.categories) }));
  }, [today, codes]);

  const cellText = (r: ScheduleRowLike | undefined) => {
    if (!r || !cleanBlocks(r.blocks).length) return 'Off';
    if (isTimeOffDay(r, codes.categories)) return codes.nameOf(cleanBlocks(r.blocks)[0].code);
    const s = shiftOf(r.blocks, codes.categories);
    return s ? `${hm(s.start)}–${hm(s.end)}${r.published ? '' : ' (draft)'}` : 'Off';
  };
  useExportRows(
    'schedules',
    ['Person', ...week.map((d) => d)],
    weekRows.isPending ? null : people.map((p) => [p.name, ...week.map((d) => cellText(weekList.find((r) => r.user_uuid === p.uuid && r.date === d)))]),
  );

  const setWeek = (v: number) => {
    const p = new URLSearchParams(params);
    if (v) p.set('week', String(v));
    else p.delete('week');
    setParams(p, { replace: true });
  };

  const me = isAgent ? live.rows.find((r) => r.user_uuid === live.myUuid) : null;
  const mine = isAgent ? today[0] : undefined;
  const myShift = mine?.published ? shiftOf(mine.blocks, codes.categories) : null;

  const dayRows = today.map((r) => {
    const s = shiftOf(r.blocks, codes.categories);
    const off = isTimeOffDay(r, codes.categories);
    return {
      key: r.user_uuid,
      label: isAgent ? 'My schedule' : nameOf(r.user_uuid),
      sub: off ? `${codes.nameOf(cleanBlocks(r.blocks)[0].code)}, all day` : s ? `${hm(s.start)}–${hm(s.end)}${r.published ? '' : ' · draft'}` : 'Day off',
      lines: [{ segs: blockSegs(r.blocks, codes), name: nameOf(r.user_uuid) }],
    };
  });

  const legendCodes = [...new Set([...today, ...weekList].flatMap((r) => cleanBlocks(r.blocks).map((b) => b.code)))];

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title={isAgent ? 'My schedule' : 'Schedules'}
        sub={
          isAgent
            ? 'Your published schedule. Your supervisor writes and publishes it.'
            : 'Every person-day, by day or week, with its activity codes and whether it is published. Schedules are written and published in the schedule editor; this page reports them.'
        }
        actions={
          isAgent ? (
            <Link className="ab-btn" to="/analytics/workforce/manage?tab=time-off">
              <Ic n="sun" size={13} />
              Request time off
            </Link>
          ) : (
            <Link className="ab-btn" to="/analytics/workforce/manage">
              <Ic n="cal" size={13} />
              Edit schedules
            </Link>
          )
        }
      />
      <Kpis
        items={
          isAgent
            ? [
                { label: 'Today', icon: 'cal', value: myShift ? `${hm(myShift.start)}–${hm(myShift.end)}` : mine && isTimeOffDay(mine, codes.categories) ? 'Time off' : 'Off', sub: mine && !mine.published ? 'today is still a draft' : 'your shift' },
                { label: 'Now', icon: 'clock', value: <ActPill code={me?.code} codes={codes} />, sub: 'scheduled activity' },
                {
                  label: 'Next',
                  icon: 'trend',
                  value: me?.next ? (me.next.code ? codes.nameOf(me.next.code) : 'Shift ends') : 'Nothing more today',
                  sub: me?.next ? `at ${hm(me.next.at)}` : ' ',
                },
                { label: wk ? 'Next week' : 'This week', icon: 'chart', value: hrs(onQueueMin * 60), sub: 'on queue, published days' },
              ]
            : [
                { label: 'Working today', icon: 'users', value: String(working.length), sub: `published shifts${today.some((r) => !r.published) ? ` · ${today.filter((r) => !r.published).length} draft` : ''}` },
                { label: 'Time off today', icon: 'sun', value: String(offToday.length), sub: offToday.length ? offToday.map((r) => nameOf(r.user_uuid)).slice(0, 3).join(', ') : 'nobody' },
                { label: 'On queue', icon: 'headset', value: hrs(onQueueMin * 60), sub: `${wk ? 'next week' : 'this week'}, published days` },
                { label: 'Published', icon: 'check', value: String(cells.length - drafts.length), sub: `person-days ${wk ? 'next week' : 'this week'}` },
                { label: 'Drafts', icon: 'note', value: String(drafts.length), sub: drafts.length ? 'not counted until published' : 'nothing waiting', tone: drafts.length ? 'warn' : '' },
              ]
        }
      />
      <TabBar
        tabs={[
          { key: 'day', label: isAgent ? 'My day' : 'Day' },
          { key: 'week', label: isAgent ? 'My week' : 'Week' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'day' ? (
        <div className={isAgent ? '' : 'ab-cols3'}>
          <Panel title={isAgent ? 'Today' : `Today, ${today.length} ${today.length === 1 ? 'person' : 'people'}`} right={<span className="ab-muted ab-small">Red line = now ({hm(clock.nowMin)}). Hover a block for its times.</span>}>
            {todayRows.isPending ? (
              <p className="ab-muted">Loading today’s schedules</p>
            ) : dayRows.length ? (
              <>
                <Timeline rows={dayRows} nowMin={clock.nowMin} />
                <div style={{ marginTop: 10 }}>
                  <SwatchLegend items={legendCodes.map((c) => ({ label: codes.nameOf(c), color: actColour(c, codes.categories) }))} />
                </div>
              </>
            ) : (
              <EmptyState title="No schedule for today" icon="cal">
                {isAgent ? 'Nothing is scheduled for you today.' : 'Nobody in your scope has a schedule for today.'}
              </EmptyState>
            )}
          </Panel>
          {isAgent ? null : (
            <Panel title="Scheduled time today by activity code">
              {mix.length ? (
                <div className="ab-donut-row">
                  <Donut parts={mix} centre={hrs(mix.reduce((s, m) => s + m.value, 0) * 60)} sub="scheduled" />
                  <SwatchLegend items={mix.map((m) => ({ label: `${m.label} ${hrs(m.value * 60)}`, color: m.color }))} />
                </div>
              ) : (
                <p className="ab-muted">Nothing published for today.</p>
              )}
            </Panel>
          )}
        </div>
      ) : (
        <>
          <div className="ab-fbar">
            <div className="ab-fbar-box">
              <label className="ab-fld">
                <span>Week</span>
                <select value={wk} onChange={(e) => setWeek(Number(e.target.value))}>
                  <option value={0}>This week, {dayText(weekOf(clock.today)[0])}</option>
                  <option value={1}>Next week, {dayText(weekOf(shiftDate(clock.today, 7))[0])}</option>
                </select>
              </label>
              <Pill tone={drafts.length ? 'warn' : 'good'}>{drafts.length ? `${drafts.length} person-day${drafts.length === 1 ? '' : 's'} still draft` : 'All published'}</Pill>
            </div>
          </div>
          <Panel title={isAgent ? 'My week' : 'Week'} flush>
            {weekRows.isPending ? (
              <div className="ab-panel-b ab-muted">Loading the week</div>
            ) : people.length ? (
              <div className="ab-tw">
                <table className="ab-table wf-wk">
                  <thead>
                    <tr>
                      <th>Person</th>
                      {week.map((d) => (
                        <th key={d}>
                          {dayText(d)}
                          {d === clock.today ? ' · today' : ''}
                        </th>
                      ))}
                      <th className="n">On queue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((p) => (
                      <tr key={p.uuid}>
                        <td>{isAgent ? <b>Me</b> : <Who name={p.name} />}</td>
                        {week.map((d) => {
                          const r = weekList.find((x) => x.user_uuid === p.uuid && x.date === d);
                          const has = r && cleanBlocks(r.blocks).length;
                          const off = r && isTimeOffDay(r, codes.categories);
                          const s = r ? shiftOf(r.blocks, codes.categories) : null;
                          return (
                            <td key={d} className={d === clock.today ? 'today' : ''}>
                              {!has ? (
                                <span className="ab-muted ab-small">Off</span>
                              ) : off ? (
                                <Pill tone="wfm">{codes.nameOf(cleanBlocks(r!.blocks)[0].code)}</Pill>
                              ) : s ? (
                                <>
                                  <b className="ab-tnum">
                                    {hm(s.start)}–{hm(s.end)}
                                  </b>
                                  <MiniBar blocks={r!.blocks} codes={codes} />
                                  {r!.published ? null : <Pill tone="warn">Draft</Pill>}
                                </>
                              ) : (
                                <span className="ab-muted ab-small">Off</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="n">{hrs(weekList.filter((r) => r.user_uuid === p.uuid && r.published).reduce((s, r) => s + minutesOf(r, (c) => c === 'on_queue'), 0) * 60)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="ab-panel-b ab-muted">No schedules saved for this week.</div>
            )}
          </Panel>
          <SwatchLegend items={legendCodes.map((c) => ({ label: codes.nameOf(c), color: actColour(c, codes.categories) }))} />
          <Note>Draft = saved in the schedule editor but not published. Adherence and coverage only count published days.</Note>
        </>
      )}
    </div>
  );
};

export default SchedulesPage;
