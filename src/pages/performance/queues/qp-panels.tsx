import { useEffect, useRef, useState } from 'react';
import Timer from '@/components/timer';
import { getMonitoringCallTimestamp, isMonitoringCallForForwardValue } from '@/pages/monitoring/live-call-helpers';
import type { QRow } from './qp-utils';
import { agoText, belowGoal, clock, plural } from './qp-utils';
import InfoTip from '@/pages/performance/info-tip';

/**
 * PANELS (sheet 2): Standouts, Members and Queue events. The first two are
 * straight reads of the queue rows and live presence; the event feed is built
 * by comparing each live reading with the one before, because the platform
 * sends no per-event stream for these. It starts empty when the page opens.
 */

export const Standouts = ({
  rows,
  hasTraffic,
  callbacksWaiting,
  onOpen,
  onCallbacks,
}: {
  rows: QRow[];
  hasTraffic: boolean;
  callbacksWaiting: number;
  onOpen: (uuid: string) => void;
  onCallbacks: () => void;
}) => {
  const busiest = hasTraffic
    ? rows.reduce<QRow | null>((top, r) => ((r.offered ?? 0) > (top?.offered ?? 0) ? r : top), null)
    : null;
  const withSla = rows.filter((r) => r.sla !== null);
  const lowest = withSla.reduce<QRow | null>((low, r) => (low === null || (r.sla as number) < (low.sla as number) ? r : low), null);
  const longest = rows.reduce<QRow | null>(
    (old, r) =>
      r.longestWaitTimestamp !== null && (old === null || r.longestWaitTimestamp < (old.longestWaitTimestamp as number)) ? r : old,
    null,
  );
  const breaches = rows.filter((r) => belowGoal(r.sla, r.goalPct)).length;

  const items = [
    {
      key: 'busiest',
      label: 'Busiest queue',
      value: busiest ? busiest.name : 'No calls yet',
      metric: busiest ? `${(busiest.offered ?? 0).toLocaleString()} offered` : '—',
      tone: '',
      hint: 'The queue that was offered the most calls in the selected range.',
      onClick: busiest ? () => onOpen(busiest.uuid) : undefined,
    },
    {
      key: 'lowest',
      label: 'Lowest service level',
      value: lowest ? lowest.name : 'Nothing measured yet',
      metric: lowest ? `${Math.round(lowest.sla as number)}%` : '—',
      tone: lowest ? (belowGoal(lowest.sla, lowest.goalPct) ? 'bad' : 'ok') : '',
      hint: 'The queue answering the smallest share of calls within its target seconds.',
      onClick: lowest ? () => onOpen(lowest.uuid) : undefined,
    },
    {
      key: 'longest',
      label: 'Longest-waiting queue',
      value: longest ? longest.name : 'Nobody waiting',
      metric: longest?.longestWaitTimestamp ? <Timer startTime={longest.longestWaitTimestamp} /> : '—',
      tone: longest ? 'warn' : '',
      hint: 'The queue whose caller has been holding the longest right now.',
      onClick: longest ? () => onOpen(longest.uuid) : undefined,
    },
    {
      key: 'callbacks',
      label: 'Callbacks waiting',
      value: callbacksWaiting > 0 ? 'Asked to be called back' : 'Nobody asked for a callback',
      metric: String(callbacksWaiting),
      tone: callbacksWaiting > 0 ? 'warn' : '',
      hint: 'Callers keeping their place in a queue to be called back.',
      onClick: onCallbacks,
    },
  ];

  return (
    <section className="qp-card qp-panel" aria-label="Standouts">
      <div className="qp-card-head">
        <h3>Standouts</h3>
        {withSla.length ? (
          <InfoTip tip="Queues answering fewer calls inside their target wait than their goal asks for.">
            <span className={`qp-badge ${breaches ? 'warn' : 'ok'}`}>
              {breaches ? `${plural(breaches, 'queue', 'queues')} below goal` : 'All on goal'}
            </span>
          </InfoTip>
        ) : null}
      </div>
      <ul className="qp-standouts">
        {items.map((it) => (
          <li key={it.key}>
            <InfoTip tip={it.hint}>
              <button type="button" onClick={it.onClick} aria-disabled={!it.onClick}>
                <span className="main">
                  <span className="k">{it.label}</span>
                  <span className="v">{it.value}</span>
                </span>
                <span className={`qp-mono m ${it.tone}`}>{it.metric}</span>
              </button>
            </InfoTip>
          </li>
        ))}
      </ul>
    </section>
  );
};

export type MemberCounts = { seats: number; onCall: number; available: number; away: number; offline: number };

export const Members = ({ counts, onAgents }: { counts: MemberCounts; onAgents: () => void }) => {
  const online = counts.onCall + counts.available + counts.away;
  const w = (n: number) => (counts.seats ? `${(n / counts.seats) * 100}%` : '0%');
  const rows = [
    { key: 'call', label: 'On a call', value: counts.onCall, hint: 'On a call, ringing or holding a caller' },
    { key: 'available', label: 'Available', value: counts.available, hint: 'Online and free to take a call' },
    ...(counts.away
      ? [{ key: 'away', label: 'Busy or do not disturb', value: counts.away, hint: 'Online but not taking calls' }]
      : []),
    { key: 'offline', label: 'Offline', value: counts.offline, hint: 'Not signed in' },
  ];
  return (
    <section className="qp-card qp-panel" aria-label="Members">
      <div className="qp-card-head">
        <h3>Members</h3>
        <button type="button" className="qp-link" onClick={onAgents}>
          Agents ›
        </button>
      </div>
      <InfoTip tip="Queue members on duty now. Someone in several queues counts once.">
        <div className="qp-members-head">
          <b className="qp-mono">{online}</b>
          <span>of {plural(counts.seats, 'member', 'members')} online</span>
        </div>
      </InfoTip>
      <div className="qp-split" role="img" aria-label={`${counts.onCall} on a call, ${counts.available} available, ${counts.away} busy, ${counts.offline} offline`}>
        <i className="call" style={{ width: w(counts.onCall) }} />
        <i className="available" style={{ width: w(counts.available) }} />
        <i className="away" style={{ width: w(counts.away) }} />
      </div>
      <ul className="qp-members-legend">
        {rows.map((r) => (
          <InfoTip key={r.key} tip={r.hint}>
            <li>
              <i className={r.key} aria-hidden="true" />
              <span>{r.label}</span>
              <b className="qp-mono">{r.value}</b>
            </li>
          </InfoTip>
        ))}
      </ul>
    </section>
  );
};

type FeedEvent = { id: string; at: number; tone: 'ok' | 'bad' | 'warn' | 'info'; title: string; meta: string };

const callKey = (call: any) =>
  String(call?.uuid || call?.call_uuid || call?.sipcall_id || getMonitoringCallTimestamp(call) || '');

const INTERACTING = ['answered', 'bridged', 'on_hold'];

/**
 * Differences between live readings, as events. The first reading is the
 * baseline, never news. A waiting call that turns answered is "answered"; one
 * that disappears while still waiting is "left the queue" - the live feed
 * cannot tell a hang-up from a callback or overflow, so it does not claim to.
 */
export const useQueueEvents = ({
  queues,
  activeQueueCalls,
  rows,
  callbacksByQueueUuid,
  members,
}: {
  queues: { uuid: string; name: string }[];
  activeQueueCalls: any[];
  rows: QRow[];
  callbacksByQueueUuid: Record<string, number>;
  members: { key: string; name: string; online: boolean }[];
}) => {
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const seenCalls = useRef<Map<string, { waiting: boolean; since: number; queue: string }> | null>(null);
  const seenSla = useRef<Map<string, boolean> | null>(null);
  const seenCallbacks = useRef<Record<string, number> | null>(null);
  const seenOnline = useRef<Map<string, boolean> | null>(null);

  const push = (list: FeedEvent[]) => {
    if (!list.length) return;
    setEvents((prev) => [...list.reverse(), ...prev].slice(0, 30));
  };

  const queueOf = (call: any) => queues.find((q) => isMonitoringCallForForwardValue(call, q.uuid))?.name || '';

  useEffect(() => {
    const now = Date.now();
    const next = new Map<string, { waiting: boolean; since: number; queue: string }>();
    activeQueueCalls.forEach((call) => {
      const key = callKey(call);
      const queue = queueOf(call);
      if (!key || !queue) return;
      const status = String(call?.status || '');
      next.set(key, {
        waiting: status === 'waiting',
        since: seenCalls.current?.get(key)?.since ?? (getMonitoringCallTimestamp(call) || now),
        queue,
      });
      const before = seenCalls.current?.get(key);
      if (before?.waiting && INTERACTING.includes(status)) {
        push([
          {
            id: `ans-${key}`,
            at: now,
            tone: 'ok',
            title: `Call answered in ${queue}`,
            meta: `waited ${clock((now - before.since) / 1000)}`,
          },
        ]);
      }
    });
    if (seenCalls.current) {
      const gone: FeedEvent[] = [];
      seenCalls.current.forEach((value, key) => {
        if (value.waiting && !next.has(key)) {
          gone.push({
            id: `left-${key}-${now}`,
            at: now,
            tone: 'bad',
            title: `Caller left ${value.queue} before an answer`,
            meta: `after ${clock((now - value.since) / 1000)}`,
          });
        }
      });
      push(gone);
    }
    seenCalls.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQueueCalls, queues]);

  useEffect(() => {
    const now = Date.now();
    const next = new Map<string, boolean>();
    const list: FeedEvent[] = [];
    rows.forEach((r) => {
      if (r.sla === null) return;
      const below = belowGoal(r.sla, r.goalPct);
      next.set(r.uuid, below);
      if (seenSla.current && seenSla.current.get(r.uuid) === false && below) {
        list.push({
          id: `sla-${r.uuid}-${now}`,
          at: now,
          tone: 'warn',
          title: `${r.name} fell below goal`,
          meta: `service level ${Math.round(r.sla)}% · goal ${r.goalPct ?? 80}%`,
        });
      }
    });
    push(list);
    seenSla.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  useEffect(() => {
    const now = Date.now();
    const before = seenCallbacks.current;
    if (before) {
      const list: FeedEvent[] = [];
      Object.entries(callbacksByQueueUuid || {}).forEach(([uuid, count]) => {
        if ((Number(count) || 0) > (Number(before[uuid]) || 0)) {
          const name = queues.find((q) => q.uuid === uuid)?.name || 'a queue';
          list.push({ id: `cb-${uuid}-${now}`, at: now, tone: 'info', title: `Callback requested in ${name}`, meta: 'caller kept their place' });
        }
      });
      push(list);
    }
    seenCallbacks.current = { ...(callbacksByQueueUuid || {}) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callbacksByQueueUuid]);

  useEffect(() => {
    const now = Date.now();
    const next = new Map<string, boolean>();
    const list: FeedEvent[] = [];
    members.forEach((m) => {
      next.set(m.key, m.online);
      if (seenOnline.current && seenOnline.current.get(m.key) === false && m.online) {
        list.push({ id: `on-${m.key}-${now}`, at: now, tone: 'ok', title: `${m.name} came online`, meta: 'queue member' });
      }
    });
    push(list);
    seenOnline.current = next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members]);

  return events;
};

export const QueueEvents = ({ events }: { events: FeedEvent[] }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);
  const latest = events.slice(0, 5);
  return (
    <section className="qp-card qp-panel" aria-label="Queue events">
      <div className="qp-card-head">
        <h3 className="qp-with-dot">
          Queue events
          <span className="qp-dot is-on" aria-hidden="true" />
        </h3>
      </div>
      {latest.length ? (
        <ol className="qp-events" aria-live="polite">
          {latest.map((e, i) => (
            <li key={e.id}>
              <span className="qp-mono ago">{agoText(e.at, now)}</span>
              <span className="rail">
                <i className={`${e.tone}${i === 0 ? ' is-new' : ''}`} aria-hidden="true" />
                <span className="t">{e.title}</span>
                <span className="d">{e.meta}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="qp-muted">
          Nothing yet since you opened this page. Answered and waiting calls, queues slipping under goal, callback
          requests and members coming online appear here as they happen.
        </p>
      )}
    </section>
  );
};
