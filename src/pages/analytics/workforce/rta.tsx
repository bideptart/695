import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { BUCKET_LABEL, exceptionType, expectedBucket, hm, judgedDuty, shiftOf, toMin, type ExceptionLike } from '@/lib/workforce-analytics';
import { Donut } from '../kit/charts';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, PageHead, Panel, Pill, Timer, Who } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { PersonLink, usePersonHref } from '../people/person-link';
import { useAnalyticsTargets } from '../data/targets';
import { useWfLive, type LiveRow } from './data';
import {
  ActPill,
  AdhMeter,
  BUCKET_COLOUR,
  DutyNow,
  ExpPill,
  Note,
  SwatchLegend,
  Timeline,
  actColour,
  blockSegs,
  hrs,
  pct0, WfTag } from './parts';

/* Workforce › Live › Real-time adherence. No server route compares the
   schedule with duty live, so this page joins two reads that exist - today's
   published schedules and the live queue duty list - in the browser, judged
   by campaign-api's own rule (expectedBucket). "Adherence today" and the
   exceptions are the agent-day summary. */

type Filter = 'all' | 'out' | 'in' | 'off' | 'none';

const nextText = (r: LiveRow, nameOf: (c: string | null) => string) =>
  r.next ? (r.next.code ? `${nameOf(r.next.code)} ${hm(r.next.at)}` : `Ends ${hm(r.next.at)}`) : r.timeOff ? 'Time off' : r.working ? 'Shift over' : r.draft ? 'Draft schedule' : 'Not working today';

const RtaPage = () => {
  const { isAgent } = useAnalyticsAccess();
  return isAgent ? <MyAdherenceNow /> : <TeamAdherenceNow />;
};

const TeamAdherenceNow = () => {
  const personHref = usePersonHref();
  const live = useWfLive();
  const { targets } = useAnalyticsTargets();
  const { codes, rows, scheduled, out, offDuty, clock } = live;
  const [filter, setFilter] = useState<Filter>('all');
  const goal = targets.adherenceGoalPct;
  const alertMin = targets.outOfAdherenceMinutes;

  const day = useMemo(() => {
    let sch = 0;
    let inA = 0;
    rows.forEach((r) => {
      if (r.today === null || !r.summary) return;
      sch += Number(r.summary.scheduled_s) || 0;
      inA += Number(r.summary.in_adherence_s) || 0;
    });
    return sch > 0 ? (inA / sch) * 100 : null;
  }, [rows]);

  /* The Off duty chip counts the duty state now, scheduled or not (the tile counts only the scheduled). */
  const isOff = (r: (typeof rows)[number]) => r.actual === 'off_duty';
  const list = rows.filter((r) =>
    filter === 'all' ? true : filter === 'out' ? r.judged && !r.ok : filter === 'in' ? r.judged && r.ok : filter === 'off' ? isOff(r) : !r.judged,
  );
  /* What the schedule expects now, in words where it expects nothing. */
  const expectsText = (r: (typeof rows)[number]) => (r.timeOff ? 'Time off' : 'Not scheduled');

  const mix = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => {
      const k = r.timeOff ? r.code || 'time_off' : r.code || '';
      m.set(k, (m.get(k) || 0) + 1);
    });
    return [...m.entries()].map(([k, v]) => ({ label: k ? codes.nameOf(k) : 'Not scheduled', value: v, color: actColour(k || null, codes.categories) }));
  }, [rows, codes]);

  const longest = useMemo(() => {
    const all: { row: LiveRow; x: ExceptionLike }[] = [];
    rows.forEach((r) => (r.summary?.exceptions || []).forEach((x) => all.push({ row: r, x })));
    return all.sort((a, b) => b.x.seconds - a.x.seconds).slice(0, 5);
  }, [rows]);

  useExportRows(
    'real-time-adherence',
    ['Person', 'Scheduled now', 'Expects', 'Duty now', 'Adherence', 'Out for (min)', 'Next', 'Adherence today'],
    rows.map((r) => [
      r.name,
      r.timeOff ? 'Time off' : r.code ? codes.nameOf(r.code) : 'Not scheduled',
      r.judged && r.expected ? BUCKET_LABEL[r.expected] : expectsText(r),
      r.duty ? BUCKET_LABEL[r.actual] : 'Off duty',
      !r.judged ? 'Not judged' : r.ok ? 'In adherence' : 'Out of adherence',
      r.judged && !r.ok ? Math.round(r.outMin) : '',
      nextText(r, codes.nameOf),
      r.today === null ? '' : `${r.today}%`,
    ]),
  );

  const chips: [Filter, string, number][] = [
    ['all', 'Everyone', rows.length],
    ['out', 'Out of adherence', out.length],
    ['in', 'In adherence', live.inAdherence],
    ['off', 'Off duty', rows.filter(isOff).length],
    ['none', 'Not scheduled now', rows.length - scheduled.length],
  ];

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title="Real-time adherence"
        live="Live · duty updates as it changes"
        sub={`Everyone in your scope: the activity their published schedule has now, the duty state it expects, their duty state now, and how long they have been out of adherence. The pill turns red after ${alertMin} minutes.`}
      />
      <Kpis
        items={[
          { label: 'Scheduled now', icon: 'cal', value: String(scheduled.length), sub: `${rows.length - scheduled.length} not scheduled or on time off` },
          {
            label: 'In adherence now',
            icon: 'check',
            value: scheduled.length ? `${Math.round((live.inAdherence / scheduled.length) * 100)}%` : 'Nobody scheduled',
            sub: `${live.inAdherence} of ${scheduled.length} people`,
            tone: scheduled.length && (live.inAdherence / scheduled.length) * 100 < goal ? 'warn' : '',
          },
          {
            label: 'Out of adherence',
            icon: 'alert',
            value: String(out.length),
            sub: out[0] ? (
              <>
                longest {out[0].name.split(' ')[0]} · <Timer since={out[0].outSince || Date.now()} />
              </>
            ) : (
              'everyone on schedule'
            ),
            tone: live.alerting.length > 2 ? 'crit' : out.length ? 'warn' : '',
          },
          {
            label: 'Adherence today',
            icon: 'target',
            value: pct0(day),
            sub: `goal ${goal}%`,
            tone: day !== null && day < goal ? 'warn' : '',
            to: '/analytics/workforce/adherence?range=today',
            tip: 'In-adherence minutes ÷ scheduled minutes, midnight to now (agent-day summary). Time-off days are left out.',
          },
          {
            label: 'Scheduled, off duty',
            icon: 'users',
            value: String(offDuty.length),
            sub: offDuty.length ? offDuty.slice(0, 3).map((r) => r.name.split(' ')[0]).join(', ') : 'nobody missing',
            tone: offDuty.length ? 'warn' : '',
          },
        ]}
      />
      <div className="ab-chips" role="group" aria-label="Filter people">
        {chips.map(([k, label, c]) => (
          <button key={k} type="button" className="ab-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>
            {label} · {c}
          </button>
        ))}
      </div>
      <div className="ab-cols3 wf-split">
        <Panel
          title={
            <>
              People <span className="ab-muted ab-small">{list.length} shown</span>
            </>
          }
          right={<span className="ab-muted ab-small">Judged on duty state: On duty, On break or Off duty</span>}
          flush
        >
          {live.pending && !rows.length ? (
            <EmptyState title="Loading today’s schedules and duty" icon="clock" />
          ) : !rows.length ? (
            <EmptyState title="Nobody to show" icon="users">
              No published schedule for today and nobody on the queues in your scope.
            </EmptyState>
          ) : (
            <div className="ab-tw">
              <table className="ab-table wf-tbl">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th>Scheduled now</th>
                    <th>Expects</th>
                    <th>Duty now</th>
                    <th>Adherence</th>
                    <th>Next</th>
                    <th>Today</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.user_uuid} data-person={r.name}>
                      <td>
                        <PersonLink to={personHref({ uuid: r.user_uuid })} label={r.name}>
                          <Who name={r.name} sub={r.duty?.extension ? `Ext ${r.duty.extension}` : undefined} />
                        </PersonLink>
                      </td>
                      <td>
                        <ActPill code={r.code} codes={codes} />
                      </td>
                      <td>{r.judged ? <ExpPill bucket={r.expected} /> : <span className="ab-muted ab-small">{expectsText(r)}</span>}</td>
                      <td>
                        <DutyNow duty={r.duty} onCall={r.onCall} />
                      </td>
                      <td>
                        {!r.judged ? (
                          <Pill tone="mute">Not judged</Pill>
                        ) : r.ok ? (
                          <Pill tone="good" dot>
                            In adherence
                          </Pill>
                        ) : (
                          <Pill tone={r.outMin >= alertMin ? 'crit' : 'warn'} dot>
                            Out · <Timer since={r.outSince || Date.now()} />
                          </Pill>
                        )}
                      </td>
                      <td className="ab-small">{nextText(r, codes.nameOf)}</td>
                      <td>{r.timeOff ? <span className="ab-muted ab-small">Time off</span> : <AdhMeter value={r.today} goal={goal} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <div className="wf-side">
          <Panel title="Scheduled activity now">
            {rows.length ? (
              <div className="ab-donut-row">
                <Donut parts={mix} centre={String(scheduled.length)} sub="scheduled" />
                <SwatchLegend items={mix.map((m) => ({ label: `${m.label} ${m.value}`, color: m.color }))} />
              </div>
            ) : (
              <p className="ab-muted">Nobody to show.</p>
            )}
          </Panel>
          <Panel
            title="Longest exceptions today"
            right={
              <Link className="ab-btn sm" to="/analytics/workforce/adherence?range=today&tab=exceptions">
                All <Ic n="chev" size={12} />
              </Link>
            }
          >
            {longest.length ? (
              <div className="wf-att">
                {longest.map(({ row, x }, i) => (
                  <div key={i}>
                    <span className="ic-w">
                      <Ic n="clock" size={14} />
                    </span>
                    <span>
                      <b>
                        {row.name} · {Math.round(x.seconds / 60)} min
                      </b>
                      <span>
                        {x.start}–{x.end}: scheduled {codes.nameOf(x.expected)}, was {BUCKET_LABEL[x.actual as keyof typeof BUCKET_LABEL] || x.actual} (
                        {exceptionType(x, row.shift, codes.categories)})
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="ab-muted">No exceptions today.</p>
            )}
          </Panel>
        </div>
      </div>
      <Note>
        Sources: today’s published schedules (drafts are not judged), the live queue duty list, and the agent-day summary for today’s adherence and exceptions.
        Days and {clock.zoneLabel || `times in ${clock.tz}`}.
      </Note>
    </div>
  );
};

const MyAdherenceNow = () => {
  const live = useWfLive();
  const { targets } = useAnalyticsTargets();
  const { codes, clock } = live;
  const me = live.rows.find((r) => r.user_uuid === live.myUuid) || live.rows[0];
  const schedule = live.scheduleRows.find((s) => s.user_uuid === me?.user_uuid && s.date === clock.today);
  const exceptions = me?.summary?.exceptions || [];
  const goal = targets.adherenceGoalPct;
  const blocks = schedule?.published ? schedule.blocks : [];
  const duty = judgedDuty(blocks, exceptions, codes.categories, clock.nowMin);
  const shift = shiftOf(blocks, codes.categories);

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title="My adherence now"
        live="Live · updates as your duty changes"
        sub="What your published schedule says now, your duty state now, and how closely you have followed the schedule today. Only you see this."
      />
      {!me ? (
        <EmptyState title="Loading your schedule and duty" icon="clock" />
      ) : (
        <>
          <Kpis
            items={[
              {
                label: 'Scheduled now',
                icon: 'cal',
                value: <ActPill code={me.code} codes={codes} />,
                sub: me.next ? (me.next.code ? `then ${codes.nameOf(me.next.code)} at ${hm(me.next.at)}` : `shift ends ${hm(me.next.at)}`) : schedule && !schedule.published ? 'today is still a draft' : ' ',
              },
              {
                label: 'Your duty now',
                icon: 'headset',
                value: <DutyNow duty={me.duty} onCall={me.onCall} />,
                sub: !me.judged ? 'not judged now' : me.ok ? <span className="ab-up">In adherence</span> : <span className="ab-dn">Out of adherence for {Math.round(me.outMin)} min</span>,
                tone: me.judged && !me.ok ? 'warn' : '',
              },
              { label: 'Adherence today', icon: 'target', value: pct0(me.today), sub: `goal ${goal}%`, tone: me.today !== null && me.today < goal ? 'warn' : '' },
              {
                label: 'Exceptions today',
                icon: 'alert',
                value: String(exceptions.length),
                sub: `${hrs(exceptions.reduce((s, x) => s + (Number(x.seconds) || 0), 0))} out of adherence`,
              },
            ]}
          />
          <Panel title="My day: schedule and duty" right={<span className="ab-muted ab-small">Red line = now ({hm(clock.nowMin)})</span>}>
            {blocks.length ? (
              <>
                <Timeline
                  nowMin={clock.nowMin}
                  rows={[
                    { key: 's', label: 'Scheduled', lines: [{ segs: blockSegs(blocks, codes), name: 'Scheduled' }] },
                    {
                      key: 'd',
                      label: 'Duty',
                      sub: 'in scheduled time',
                      lines: [{ name: 'Duty', segs: duty.map((g) => ({ start: g.start, end: g.end, color: BUCKET_COLOUR[g.bucket], tip: `${BUCKET_LABEL[g.bucket]}\n${hm(g.start)}–${hm(g.end)}` })) }],
                    },
                  ]}
                />
                <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
                  <SwatchLegend items={[...new Set(blocks.map((b) => b.code))].map((c) => ({ label: codes.nameOf(c), color: actColour(c, codes.categories) }))} />
                  <SwatchLegend items={(['on_duty', 'on_break', 'off_duty'] as const).map((b) => ({ label: BUCKET_LABEL[b], color: BUCKET_COLOUR[b] }))} />
                  <Note>The duty line is what the server judged inside your scheduled time: the expected state, except where an exception says otherwise.</Note>
                </div>
              </>
            ) : (
              <p className="ab-muted">{schedule && !schedule.published ? 'Your schedule for today is a draft; nothing is judged until it is published.' : 'No published schedule for you today.'}</p>
            )}
          </Panel>
          <Panel title="My exceptions today" flush>
            {exceptions.length ? (
              <div className="ab-tw">
                <table className="ab-table wf-tbl">
                  <thead>
                    <tr>
                      <th>From</th>
                      <th>To</th>
                      <th>Scheduled</th>
                      <th>Expected</th>
                      <th>You were</th>
                      <th className="n">Minutes</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...exceptions]
                      .sort((a, b) => (toMin(a.start) || 0) - (toMin(b.start) || 0))
                      .map((x, i) => (
                        <tr key={i}>
                          <td className="ab-tnum">{x.start}</td>
                          <td className="ab-tnum">{x.end}</td>
                          <td>
                            <ActPill code={x.expected} codes={codes} />
                          </td>
                          <td>
                            <ExpPill bucket={expectedBucket(x.expected, codes.categories)} />
                          </td>
                          <td>{BUCKET_LABEL[x.actual as keyof typeof BUCKET_LABEL] || x.actual}</td>
                          <td className="n">{Math.round(x.seconds / 60)}</td>
                          <td>{exceptionType(x, shift, codes.categories)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="ab-panel-b ab-muted">No stretch of a minute or more out of adherence today.</div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
};

export default RtaPage;
