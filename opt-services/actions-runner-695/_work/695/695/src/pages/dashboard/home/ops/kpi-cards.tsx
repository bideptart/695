import { useMemo } from 'react';
import type { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { useCallStats, callTalkSeconds, isMissedCall, CDR_LIMIT } from '@/hooks/use-call-stats';
import { useAnimatedNumber } from '@/pages/performance/use-animated-number';
import { formatSecsToClock } from '@/pages/performance/format';
import Spark from './spark';
import { bucketOf, bucketsFor, previousOf, PREVIOUS_WORD, rangeOf, RANGE_WORD, useOpsAccess } from './range';
import type { Range } from './range';

/**
 * KPI cards for the range picked in the page header. Headline numbers come
 * from the call list's own totals; each trend line buckets the same call rows
 * by hour (today) or day. Every card compares with the same length of time
 * just before, and opens the report behind it.
 */

type Tone = 'blue' | 'green' | 'violet' | 'amber';
type Delta = { text: string; dir: 'up' | 'down' | 'flat'; tone: 'good' | 'bad' | 'neutral' };

const deltaOf = (
  cur: number | null,
  prev: number | null,
  unit: (n: number) => string,
  better: 'higher' | 'lower' | 'none' = 'higher',
): Delta | null => {
  if (cur === null || prev === null) return null;
  const diff = Math.round(cur - prev);
  if (!diff) return { text: 'No change', dir: 'flat', tone: 'neutral' };
  const up = diff > 0;
  const tone = better === 'none' ? 'neutral' : (better === 'higher') === up ? 'good' : 'bad';
  return { text: unit(Math.abs(diff)), dir: up ? 'up' : 'down', tone };
};

const Count = ({ value, format }: { value: number; format?: (n: number) => string }) => {
  const shown = useAnimatedNumber(value, 900);
  return <>{format ? format(shown) : Math.round(shown).toLocaleString()}</>;
};

const minutesText = (secs: number) => {
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}`;
  const h = Math.floor(mins / 60);
  return `${h}h ${String(mins % 60).padStart(2, '0')}m`;
};

type Card = {
  key: string;
  label: string;
  icon: McmIconName;
  tone: Tone;
  value: number | null;
  pending: boolean;
  format?: (n: number) => string;
  unit?: string;
  delta: Delta | null;
  previous: string | null;
  to?: string;
  hint: string;
  spark?: { values: number[]; format: (n: number) => string };
};

const KpiCards = ({ range, timeZone }: { range: Range; timeZone: string }) => {
  const navigate = useNavigate();
  const access = useOpsAccess();
  const current = useMemo(() => rangeOf(range), [range]);
  const previous = useMemo(() => previousOf(current), [current]);
  const now = useCallStats(current);
  const before = useCallStats(previous);

  const buckets = useMemo(() => bucketsFor(range, current, timeZone), [range, current, timeZone]);

  const trend = useMemo(() => {
    const index = new Map(buckets.map((b, i) => [b.key, i]));
    const handled = buckets.map(() => 0);
    const talk = buckets.map(() => 0);
    const handleSum = buckets.map(() => 0);
    const handleCount = buckets.map(() => 0);
    now.rows.forEach((row: any) => {
      const i = index.get(bucketOf(range, row?.start_stamp, timeZone));
      if (i === undefined) return;
      const secs = callTalkSeconds(row);
      if (!isMissedCall(row)) handled[i] += 1;
      talk[i] += secs;
      if (secs > 0) {
        handleSum[i] += secs;
        handleCount[i] += 1;
      }
    });
    return {
      handled,
      talkMin: talk.map((s) => Math.round(s / 60)),
      aht: handleSum.map((s, i) => (handleCount[i] ? Math.round(s / handleCount[i]) : 0)),
    };
  }, [buckets, now.rows, range, timeZone]);

  const labels = buckets.map((b) => b.label);
  const sampled = now.totalCount > now.rows.length;
  const note = sampled ? `Trend from the latest ${CDR_LIMIT.toLocaleString()} calls` : undefined;

  const talkSecs = (rows: any[]) => rows.reduce((sum, row) => sum + callTalkSeconds(row), 0);
  const curTalk = now.isPending ? null : talkSecs(now.rows);
  const prevTalk = before.isPending ? null : talkSecs(before.rows);
  const prevWord = PREVIOUS_WORD[range];
  const reportsTo = access.reports ? '/analytics/phone/history' : undefined;

  const cards: Card[] = [
    {
      key: 'handled',
      label: 'Calls handled',
      icon: 'check',
      tone: 'blue',
      value: now.isPending ? null : now.answeredCalls,
      pending: now.isPending,
      unit: RANGE_WORD[range],
      delta: deltaOf(
        now.isPending ? null : now.answeredCalls,
        before.isPending ? null : before.answeredCalls,
        (n) => n.toLocaleString(),
      ),
      previous: before.isPending ? null : `${before.answeredCalls.toLocaleString()} ${prevWord}`,
      to: reportsTo,
      hint: 'Calls somebody picked up. Missed calls are not counted.',
      spark: { values: trend.handled, format: (n) => `${n} handled` },
    },
    {
      key: 'aht',
      label: 'Avg handle time',
      icon: 'clock',
      tone: 'green',
      value: now.isPending ? null : now.avgHandleSec,
      pending: now.isPending,
      format: (n) => formatSecsToClock(Math.round(n)),
      delta: deltaOf(now.isPending ? null : now.avgHandleSec, before.isPending ? null : before.avgHandleSec, (n) => `${n}s`, 'lower'),
      previous: before.isPending
        ? null
        : before.avgHandleSec === null
          ? `no answered calls ${prevWord}`
          : `${formatSecsToClock(Math.round(before.avgHandleSec))} ${prevWord}`,
      to: '/analytics/contact-centre/agents',
      hint: 'Average talk time of answered calls. Lower usually means faster help.',
      spark: { values: trend.aht, format: (n) => (n ? formatSecsToClock(n) : 'No answered calls') },
    },
    {
      key: 'talk',
      label: 'Talk time',
      icon: 'headset',
      tone: 'violet',
      value: curTalk,
      pending: now.isPending,
      format: (n) => minutesText(n),
      unit: curTalk !== null && curTalk >= 3600 ? undefined : 'min',
      delta: deltaOf(
        curTalk === null ? null : Math.round(curTalk / 60),
        prevTalk === null ? null : Math.round(prevTalk / 60),
        (n) => `${n}m`,
      ),
      previous: prevTalk === null ? null : `${minutesText(prevTalk)}${prevTalk >= 3600 ? '' : ' min'} ${prevWord}`,
      to: reportsTo,
      hint: 'Total minutes spent talking on calls.',
      spark: { values: trend.talkMin, format: (n) => `${n} min` },
    },
  ];

  const totalNow = now.inboundCalls + now.outboundCalls;
  const inboundPct = totalNow ? Math.round((now.inboundCalls / totalNow) * 100) : 0;
  const volumeDelta = deltaOf(
    now.isPending ? null : totalNow,
    before.isPending ? null : before.inboundCalls + before.outboundCalls,
    (n) => n.toLocaleString(),
    'none',
  );

  const open = (to?: string) => (to ? () => navigate(to) : undefined);
  const onKey = (to?: string) =>
    to
      ? (event: KeyboardEvent<HTMLElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            navigate(to);
          }
        }
      : undefined;
  const linkProps = (to: string | undefined, label: string) =>
    to
      ? { role: 'link', tabIndex: 0, onClick: open(to), onKeyDown: onKey(to), 'aria-label': `${label}, open report` }
      : {};

  const deltaChip = (delta: Delta | null) =>
    delta ? (
      <span className={`ops-kdelta ${delta.tone}`}>
        {delta.dir === 'up' ? <span aria-hidden="true">↑</span> : delta.dir === 'down' ? <span aria-hidden="true">↓</span> : null}
        {delta.text}
      </span>
    ) : null;

  return (
    <section className="ops-kpi-row h4-span-12" aria-label="Key numbers">
      {cards.map((card) => (
        <article key={card.key} className={`ops-kpi tone-${card.tone}${card.to ? ' is-link' : ''}`} {...linkProps(card.to, card.label)}>
          <header className="ops-kpi-head">
            <span className="ops-kpi-icon" aria-hidden="true">
              <Ic n={card.icon} size={16} />
            </span>
            <span className="ops-kpi-label" title={card.hint}>
              {card.label}
            </span>
            {card.to ? (
              <span className="ops-kpi-go" aria-hidden="true">
                <Ic n="chev" size={12} />
              </span>
            ) : null}
          </header>
          <div className="ops-kpi-body">
            {card.pending ? (
              <span className="ops-skel" aria-label="Loading" />
            ) : card.value === null ? (
              <span className="ops-kpi-value is-empty">—</span>
            ) : (
              <span className="ops-kpi-value">
                <Count value={card.value} format={card.format} />
                {card.unit ? <small>{card.unit}</small> : null}
              </span>
            )}
            {deltaChip(card.delta)}
          </div>
          <p className="ops-kpi-sub">
            {card.previous
              ? card.previous.startsWith('no ')
                ? /* "No answered calls yesterday" - the old line led with
                     "Nothing to compare:" and then ran out of card. */
                  card.previous.charAt(0).toUpperCase() + card.previous.slice(1)
                : `vs ${card.previous}`
              : ' '}
          </p>
          {card.spark ? (
            <Spark values={card.spark.values} labels={labels} format={card.spark.format} tone={card.tone} note={note} />
          ) : null}
        </article>
      ))}

      <article
        className={`ops-kpi tone-amber${access.reports ? ' is-link' : ''}`}
        {...linkProps(access.reports ? '/analytics/phone/calls?tab=volume' : undefined, 'Inbound and outbound')}
      >
        <header className="ops-kpi-head">
          <span className="ops-kpi-icon" aria-hidden="true">
            <Ic n="merge" size={16} />
          </span>
          <span className="ops-kpi-label" title="Every call in the range, split by who dialled.">
            Inbound / outbound
          </span>
          {access.reports ? (
            <span className="ops-kpi-go" aria-hidden="true">
              <Ic n="chev" size={12} />
            </span>
          ) : null}
        </header>
        <div className="ops-kpi-body">
          {now.isPending ? (
            <span className="ops-skel" aria-label="Loading" />
          ) : (
            <span className="ops-kpi-value">
              <Count value={now.inboundCalls} />
              <span className="ops-kpi-slash">/</span>
              <Count value={now.outboundCalls} />
            </span>
          )}
          {deltaChip(volumeDelta)}
        </div>
        <p className="ops-kpi-sub">
          {before.isPending
            ? ' '
            : `vs ${(before.inboundCalls + before.outboundCalls).toLocaleString()} calls ${prevWord}`}
        </p>
        <div className="ops-split" aria-hidden={now.isPending}>
          <div className="bar" title={totalNow ? `${inboundPct}% inbound, ${100 - inboundPct}% outbound` : 'No calls yet'}>
            <span className="in" style={{ width: totalNow ? `${inboundPct}%` : '0%' }} />
            <span className="out" style={{ width: totalNow ? `${100 - inboundPct}%` : '0%' }} />
          </div>
          <div className="legend">
            <span>
              <i className="in" />
              Inbound <b>{totalNow ? `${inboundPct}%` : '—'}</b>
            </span>
            <span>
              <i className="out" />
              Outbound <b>{totalNow ? `${100 - inboundPct}%` : '—'}</b>
            </span>
          </div>
        </div>
      </article>
    </section>
  );
};

export default KpiCards;
