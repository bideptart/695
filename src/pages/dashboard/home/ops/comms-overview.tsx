import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { Ic } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { useCallStats } from '@/hooks/use-call-stats';
import { getAIReceptionistListQuiet, meetingListQuiet, smsLogGraphQuiet } from '@/services/api';
import { bucketOf, bucketsFor, previousOf, PREVIOUS_WORD, rangeOf } from './range';
import type { Range } from './range';

/**
 * Communication Overview — volume across every channel, for the range picked
 * in this card's own switch.
 *
 * Each channel answers for itself, from the service that owns it:
 *  - Calls: the call log, bucketed the same way the KPI sparklines are, so the
 *    two can never disagree.
 *  - Messages: the SMS graph report.
 *  - Meetings: the meeting listing, bucketed by when each meeting started.
 *  - AI agents: the receptionist list. That service reports totals per agent,
 *    not a day-by-day series, so this tab shows the agents and what they have
 *    handled and says plainly that there is no daily breakdown — rather than
 *    drawing a line out of numbers nobody measured per day.
 *
 * A channel whose service does not answer says so and shows nothing. No
 * channel is ever filled in from another channel's figures.
 */

type Channel = 'calls' | 'messages' | 'meetings' | 'ai';

const CHANNEL_META: { key: Channel; label: string; icon: McmIconName; noun: string }[] = [
  { key: 'calls', label: 'Calls', icon: 'phone', noun: 'calls' },
  { key: 'messages', label: 'Messages', icon: 'chat', noun: 'messages' },
  { key: 'meetings', label: 'Meetings', icon: 'video', noun: 'meetings' },
  { key: 'ai', label: 'AI Agents', icon: 'brain', noun: 'conversations' },
];

type Point = { key: string; label: string; value: number };

type ChannelData = {
  points: Point[];
  total: number | null;
  previousTotal: number | null;
  loading: boolean;
  unavailable: boolean;
};

const EMPTY: ChannelData = {
  points: [],
  total: null,
  previousTotal: null,
  loading: false,
  unavailable: true,
};

/* ── tolerant readers ─────────────────────────────────────────────────────
   These reports are shared with other screens and have been through more than
   one shape. Rather than assume one, each known shape is read and anything
   else counts as "no figures", which the card then says out loud. */

const numberOf = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const dayOf = (value: unknown, timeZone: string) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const parsed = moment(text, moment.ISO_8601, false);
  if (!parsed.isValid()) {
    /* Already a plain day, or a label the report made up. */
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
  }
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed.toDate());
  } catch {
    return parsed.format('YYYY-MM-DD');
  }
};

/** date → count, from a {labels, datasets} chart payload or a list of rows. */
const countsFrom = (payload: any, timeZone: string): Map<string, number> | null => {
  const counts = new Map<string, number>();
  const add = (day: string, value: number) => {
    if (!day) return;
    counts.set(day, (counts.get(day) || 0) + value);
  };

  const labels = payload?.labels || payload?.graph_data?.labels;
  const datasets = payload?.datasets || payload?.graph_data?.datasets;
  if (Array.isArray(labels) && Array.isArray(datasets)) {
    labels.forEach((label: unknown, index: number) => {
      const day = dayOf(label, timeZone);
      const sum = datasets.reduce(
        (total: number, set: any) => total + numberOf(set?.data?.[index]),
        0,
      );
      add(day, sum);
    });
    return counts;
  }

  const rows = Array.isArray(payload)
    ? payload
    : payload?.rows || payload?.result?.rows || payload?.data?.rows;
  if (Array.isArray(rows)) {
    rows.forEach((row: any) => {
      const day = dayOf(
        row?.date ?? row?.day ?? row?.label ?? row?.created_at ?? row?.start_stamp,
        timeZone,
      );
      const value =
        row?.count ?? row?.total ?? row?.value ?? row?.messages ?? row?.sms_count ?? 1;
      add(day, numberOf(value));
    });
    return counts;
  }

  return null;
};

const seriesFrom = (
  counts: Map<string, number> | null,
  buckets: { key: string; label: string }[],
): Point[] =>
  buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    value: counts?.get(bucket.key) ?? 0,
  }));

/* ── the chart ────────────────────────────────────────────────────────────
   Plain SVG, the same approach as the live floor chart: non-scaling strokes
   so a stretched viewBox keeps its line weight, and HTML dots so they stay
   round. */
const W = 700;
const H = 210;
const TOP = 18;
const BASE = 178;

const linePath = (pts: { x: number; y: number }[]) => {
  if (!pts.length) return '';
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = (b.x - a.x) / 3;
    d += ` C${(a.x + dx).toFixed(1)},${a.y.toFixed(1)} ${(b.x - dx).toFixed(1)},${b.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
  }
  return d;
};

const VolumeChart = ({
  points,
  noun,
  showAverage,
}: {
  points: Point[];
  noun: string;
  showAverage: boolean;
}) => {
  const [hover, setHover] = useState<number | null>(null);
  const values = points.map((point) => point.value);
  const max = Math.max(1, ...values);
  const average = values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
  const peakIndex = values.reduce((best, value, index) => (value > values[best] ? index : best), 0);

  const xOf = (index: number) => (points.length <= 1 ? W / 2 : (index / (points.length - 1)) * W);
  const yOf = (value: number) => BASE - (Math.max(0, value) / max) * (BASE - TOP);
  const pts = points.map((point, index) => ({ x: xOf(index), y: yOf(point.value) }));
  const line = linePath(pts);
  const area = pts.length ? `${line} L${W},${BASE} L0,${BASE} Z` : '';

  const marks = points.length
    ? [0, Math.round((points.length - 1) / 3), Math.round(((points.length - 1) * 2) / 3), points.length - 1]
        .filter((value, index, all) => all.indexOf(value) === index)
        .map((index) => points[index]?.label || '')
    : [];

  const shown = hover === null ? peakIndex : hover;
  const shownPoint = points[shown];

  return (
    <div className="ops-vol">
      <div
        className="ops-vol-plot"
        onMouseMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
          setHover(Math.round(ratio * Math.max(0, points.length - 1)));
        }}
        onMouseLeave={() => setHover(null)}
        role="img"
        aria-label={points.map((point) => `${point.label}: ${point.value}`).join(', ')}
      >
        <span className="ops-vol-y" style={{ top: TOP - 8 }}>
          {max}
        </span>
        <span className="ops-vol-y" style={{ top: (TOP + BASE) / 2 - 8 }}>
          {Math.round(max / 2)}
        </span>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="opsVolArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
            </linearGradient>
          </defs>
          {[TOP, (TOP + BASE) / 2].map((y) => (
            <line key={y} x1="0" x2={W} y1={y} y2={y} className="grid" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2={W} y1={BASE} y2={BASE} className="base" vectorEffect="non-scaling-stroke" />
          {area ? <path d={area} fill="url(#opsVolArea)" /> : null}
          {showAverage && average > 0 ? (
            <line
              x1="0"
              x2={W}
              y1={yOf(average)}
              y2={yOf(average)}
              className="avg"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {line ? <path d={line} className="ln" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {showAverage && average > 0 ? (
          <span className="ops-vol-avg" style={{ top: yOf(average) }}>
            Avg {Math.round(average)}
          </span>
        ) : null}
        {shownPoint ? (
          <>
            <span
              className="ops-vol-dot"
              style={{ left: `${(xOf(shown) / W) * 100}%`, top: yOf(shownPoint.value) }}
            />
            <span
              className={`ops-vol-tip${hover === null ? ' is-peak' : ''}`}
              style={{
                left: `${(xOf(shown) / W) * 100}%`,
                top: yOf(shownPoint.value),
                transform:
                  (xOf(shown) / W) * 100 < 12
                    ? 'translate(0, -130%)'
                    : (xOf(shown) / W) * 100 > 88
                      ? 'translate(-100%, -130%)'
                      : 'translate(-50%, -130%)',
              }}
            >
              {hover === null ? 'Peak · ' : `${shownPoint.label} · `}
              {shownPoint.value}
            </span>
          </>
        ) : null}
      </div>
      <div className="ops-vol-x">
        {marks.map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>
      <p className="sr-only">
        {values.reduce((sum, value) => sum + value, 0)} {noun} in total.
      </p>
    </div>
  );
};

/* ── the card ─────────────────────────────────────────────────────────── */

const CommsOverview = ({ timeZone, initialRange }: { timeZone: string; initialRange: Range }) => {
  const [range, setRange] = useState<Range>(initialRange);
  const [channel, setChannel] = useState<Channel>('calls');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [showAverage, setShowAverage] = useState(true);

  const current = useMemo(() => rangeOf(range), [range]);
  const previous = useMemo(() => previousOf(current), [current]);
  const buckets = useMemo(() => bucketsFor(range, current, timeZone), [range, current, timeZone]);

  /* Calls — the same call log the KPI cards read, bucketed identically. */
  const callsNow = useCallStats(current);
  const callsBefore = useCallStats(previous);
  const callsData: ChannelData = useMemo(() => {
    const index = new Map(buckets.map((bucket, i) => [bucket.key, i]));
    const values = buckets.map(() => 0);
    callsNow.rows.forEach((row: any) => {
      const i = index.get(bucketOf(range, row?.start_stamp, timeZone));
      if (i !== undefined) values[i] += 1;
    });
    return {
      points: buckets.map((bucket, i) => ({ ...bucket, value: values[i] })),
      total: callsNow.isPending ? null : values.reduce((sum, value) => sum + value, 0),
      previousTotal: callsBefore.isPending ? null : callsBefore.rows.length,
      loading: callsNow.isPending,
      unavailable: false,
    };
  }, [buckets, callsNow.rows, callsNow.isPending, callsBefore.rows, callsBefore.isPending, range, timeZone]);

  /* Messages — the SMS graph report. */
  const messages = useQuery({
    queryKey: ['homeCommsSms', current.from, current.to],
    queryFn: () => smsLogGraphQuiet({ filter_date: { from: current.from, to: current.to } }),
    select: (res: any) => res?.data?.data?.result ?? res?.data?.data ?? null,
    enabled: channel === 'messages',
    retry: false,
  });
  const messagesData: ChannelData = useMemo(() => {
    if (channel !== 'messages') return EMPTY;
    if (messages.isPending) return { ...EMPTY, loading: true, unavailable: false };
    const counts = messages.isError ? null : countsFrom(messages.data, timeZone);
    if (!counts) return EMPTY;
    const points = seriesFrom(counts, buckets);
    return {
      points,
      total: points.reduce((sum, point) => sum + point.value, 0),
      previousTotal: null,
      loading: false,
      unavailable: false,
    };
  }, [channel, messages.data, messages.isPending, messages.isError, buckets, timeZone]);

  /* Meetings — the meeting listing, bucketed by when each one started. */
  const meetings = useQuery({
    queryKey: ['homeCommsMeetings', current.from, current.to],
    queryFn: () =>
      meetingListQuiet({
        listType: 'past',
        page: 1,
        limit: 200,
        filter_date: { from: current.from, to: current.to },
      }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    enabled: channel === 'meetings',
    retry: false,
  });
  const meetingsData: ChannelData = useMemo(() => {
    if (channel !== 'meetings') return EMPTY;
    if (meetings.isPending) return { ...EMPTY, loading: true, unavailable: false };
    if (meetings.isError || !Array.isArray(meetings.data)) return EMPTY;
    const counts = new Map<string, number>();
    meetings.data.forEach((row: any) => {
      const day = dayOf(
        row?.start_time ?? row?.start_date ?? row?.startTime ?? row?.scheduled_at ?? row?.created_at,
        timeZone,
      );
      if (day) counts.set(day, (counts.get(day) || 0) + 1);
    });
    const points = seriesFrom(counts, buckets);
    return {
      points,
      total: points.reduce((sum, point) => sum + point.value, 0),
      previousTotal: null,
      loading: false,
      unavailable: false,
    };
  }, [channel, meetings.data, meetings.isPending, meetings.isError, buckets, timeZone]);

  /* AI agents — totals per agent, no daily series. */
  const aiAgents = useQuery({
    queryKey: ['homeCommsAiAgents'],
    queryFn: () => getAIReceptionistListQuiet({ page: 1, limit: 50, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    enabled: channel === 'ai',
    retry: false,
  });

  const meta = CHANNEL_META.find((item) => item.key === channel) || CHANNEL_META[0];
  const data =
    channel === 'calls'
      ? callsData
      : channel === 'messages'
        ? messagesData
        : channel === 'meetings'
          ? meetingsData
          : EMPTY;

  const values = data.points.map((point) => point.value);
  const average = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
  const busiest = data.points.reduce<Point | null>(
    (best, point) => (!best || point.value > best.value ? point : best),
    null,
  );
  const quietest = data.points.reduce<Point | null>(
    (worst, point) => (!worst || point.value < worst.value ? point : worst),
    null,
  );
  const unitWord = range === 'today' ? 'hour' : 'day';
  const spanText = `${moment(current.from, 'YYYY-MM-DD').format('D MMM')} – ${moment(current.to, 'YYYY-MM-DD').format('D MMM')}`;

  const statBox = (label: string, value: string, note: string) => (
    <div className="ops-stat" key={label}>
      <span className="ops-stat-label">{label}</span>
      <span className="ops-stat-value">{value}</span>
      <span className="ops-stat-note">{note}</span>
    </div>
  );

  return (
    <section className="ops-card ops-comms h3-rise" aria-label="Communication overview">
      <div className="ops-card-head">
        <div>
          <h3>Communication Overview</h3>
          <p>
            Volume across every channel · {spanText}
          </p>
        </div>
        <div className="ops-range ops-range-sm" role="tablist" aria-label="Overview range">
          {(
            [
              ['today', 'Today'],
              ['7d', '7 days'],
              ['30d', '30 days'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={range === key}
              className={range === key ? 'is-on' : ''}
              onClick={() => setRange(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="ops-chans" role="tablist" aria-label="Channel">
        {CHANNEL_META.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={channel === item.key}
            className={`ops-chan tone-${item.key}${channel === item.key ? ' is-on' : ''}`}
            onClick={() => setChannel(item.key)}
          >
            <i aria-hidden="true" />
            {item.label}
          </button>
        ))}
      </div>

      {channel === 'ai' ? (
        <div className="ops-ai">
          {aiAgents.isPending ? (
            <p className="ops-empty">Loading AI agents…</p>
          ) : aiAgents.isError || !aiAgents.data?.length ? (
            <p className="ops-empty">
              {aiAgents.isError
                ? 'AI agents could not load right now.'
                : 'No AI agents set up yet.'}
            </p>
          ) : (
            <>
              <div className="ops-stats">
                {statBox(
                  'AI agents',
                  String(aiAgents.data.length),
                  `${aiAgents.data.filter((row: any) => String(row?.status || '').toLowerCase() === 'active').length} active`,
                )}
              </div>
              <div className="ops-mini" role="table" aria-label="AI agents">
                <div className="ops-mini-row is-head" role="row">
                  <span role="columnheader">Agent</span>
                  <span role="columnheader">Status</span>
                </div>
                {aiAgents.data.slice(0, 6).map((row: any, index: number) => {
                  const active = String(row?.status || '').toLowerCase() === 'active';
                  return (
                    <div className="ops-mini-row" role="row" key={row?.uuid || row?.id || index}>
                      <span role="cell" title={row?.name}>
                        {row?.name || row?.agent_name || 'Unnamed agent'}
                      </span>
                      <span className={`ops-chip${active ? ' is-ok' : ''}`} role="cell">
                        {active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="ops-note">
                The receptionist service reports totals for each agent, not a day-by-day breakdown,
                so there is no volume chart for this channel.
              </p>
            </>
          )}
        </div>
      ) : data.loading ? (
        <p className="ops-empty">Loading {meta.noun}…</p>
      ) : data.unavailable ? (
        <p className="ops-empty">No {meta.noun} figures available for this range.</p>
      ) : (
        <>
          <div className="ops-stats">
            {statBox(
              'Total',
              (data.total ?? 0).toLocaleString(),
              data.previousTotal === null
                ? `${meta.noun} ${range === 'today' ? 'today' : 'in this range'}`
                : `vs ${data.previousTotal.toLocaleString()} ${PREVIOUS_WORD[range]}`,
            )}
            {statBox(
              `${unitWord === 'hour' ? 'Hourly' : 'Daily'} average`,
              String(Math.round(average)),
              `${meta.noun} / ${unitWord}`,
            )}
            {statBox(
              `Busiest ${unitWord}`,
              busiest ? String(busiest.value) : '—',
              busiest && busiest.value > 0 ? busiest.label : 'Nothing yet',
            )}
            {statBox(
              `Quietest ${unitWord}`,
              quietest ? String(quietest.value) : '—',
              quietest ? quietest.label : 'Nothing yet',
            )}
          </div>

          <div className="ops-vol-bar">
            <div className="ops-seg" role="tablist" aria-label="How to show the volume">
              {(
                [
                  ['chart', 'Chart', 'trend'],
                  ['table', 'Table', 'list'],
                ] as const
              ).map(([key, label, icon]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={view === key}
                  className={view === key ? 'is-on' : ''}
                  onClick={() => setView(key)}
                >
                  <Ic n={icon as McmIconName} size={13} />
                  {label}
                </button>
              ))}
            </div>
            {view === 'chart' ? (
              <label className="ops-switch">
                <input
                  type="checkbox"
                  checked={showAverage}
                  onChange={(event) => setShowAverage(event.target.checked)}
                />
                <span className="ops-switch-track" aria-hidden="true">
                  <i />
                </span>
                Average line
              </label>
            ) : null}
          </div>

          {view === 'chart' ? (
            <div className={`ops-vol-wrap tone-${channel}`}>
              <VolumeChart points={data.points} noun={meta.noun} showAverage={showAverage} />
            </div>
          ) : (
            <div className="ops-mini ops-vol-table" role="table" aria-label={`${meta.label} by ${unitWord}`}>
              <div className="ops-mini-row is-head" role="row">
                <span role="columnheader">{unitWord === 'hour' ? 'Hour' : 'Day'}</span>
                <span role="columnheader">{meta.label}</span>
                <span role="columnheader">Share</span>
              </div>
              {[...data.points]
                .reverse()
                .slice(0, 12)
                .map((point) => {
                  const share = data.total ? Math.round((point.value / data.total) * 100) : 0;
                  return (
                    <div className="ops-mini-row" role="row" key={point.key}>
                      <span role="cell">{point.label}</span>
                      <span className="ops-mono" role="cell">
                        {point.value}
                      </span>
                      <span className="ops-share" role="cell">
                        <span className="track">
                          <span className="fill" style={{ width: `${share}%` }} />
                        </span>
                        <span className="ops-mono v">{share}%</span>
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default CommsOverview;
