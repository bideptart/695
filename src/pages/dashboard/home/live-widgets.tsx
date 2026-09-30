import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { fetchPhone } from '@/services/api';
import { Ic, type McmIconName } from '@/components/mcm/icons';
import { useAnimatedNumber } from '@/pages/performance/use-animated-number';
import { clockText, dayTimeText } from '@/lib/platform-clock';
import { KPI_REFRESH_MS } from '@/hooks/use-live-contact-centre';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import {
  getMonitoringCallTimestamp,
  getMonitoringContactValue,
} from '@/pages/monitoring/live-call-helpers';

/**
 * Home's moving parts. Everything here moves because something real changed —
 * a call started, a number went up, a person signed in — or because time
 * passed ("12 s ago" becomes "13 s ago", the live chart scrolls). Nothing is
 * animated with made-up values.
 *
 * All motion stops when the tab is hidden and when the viewer has asked their
 * system for reduced motion.
 */

export type Tone = 'calls' | 'messages' | 'meetings' | 'ai' | 'missed' | 'voicemail' | 'people';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ── a number that rolls to its new value and bumps when it changes ──── */
export const StatCard = ({
  tone,
  icon,
  label,
  value,
  sub,
  onClick,
  visual,
  delay = 0,
}: {
  tone: Tone;
  icon: McmIconName;
  label: string;
  value: number | null;
  sub: ReactNode;
  onClick?: () => void;
  visual?: ReactNode;
  delay?: number;
}) => {
  const shown = useAnimatedNumber(value, 900);
  const [bump, setBump] = useState(0);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current !== null && value !== null && value !== previous.current) {
      setBump((n) => n + 1);
    }
    previous.current = value;
  }, [value]);

  return (
    <button
      type="button"
      className={`h3-stat tone-${tone} h3-rise`}
      style={{ animationDelay: `${delay}ms` }}
      onClick={onClick}
      disabled={!onClick}
    >
      <span className="h3-stat-top">
        <span className="h3-chip" aria-hidden="true">
          <Ic n={icon} size={16} />
        </span>
        {visual}
      </span>
      <span className="h3-stat-label">{label}</span>
      <span key={bump} className={`h3-stat-value${bump ? ' is-bump' : ''}`}>
        {value === null ? '—' : Math.round(shown)}
      </span>
      <span className="h3-stat-sub">{sub}</span>
    </button>
  );
};

/* ── a ring that fills to a share, and refills when the share changes ── */
export const Ring = ({ value, max }: { value: number; max: number }) => {
  const r = 15;
  const c = 2 * Math.PI * r;
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const [drawn, setDrawn] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(share));
    return () => cancelAnimationFrame(id);
  }, [share]);
  return (
    <svg className="h3-ring" width="38" height="38" viewBox="0 0 38 38" role="img" aria-label={`${value} of ${max}`}>
      <circle cx="19" cy="19" r={r} className="track" />
      <circle
        cx="19"
        cy="19"
        r={r}
        className="fill"
        strokeDasharray={c.toFixed(1)}
        strokeDashoffset={(c * (1 - drawn)).toFixed(1)}
        transform="rotate(-90 19 19)"
      />
    </svg>
  );
};

/* Pauses a loop while the tab is not visible. */
const useTabVisible = () => {
  const [visible, setVisible] = useState(
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  );
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
};

/* ── live calls, sampled every few seconds, scrolling continuously ───── */
const SAMPLE_MS = 5000;
const WINDOW_MS = 10 * 60 * 1000;
const CHART_W = 600;
const CHART_H = 150;

export const LiveCallsChart = ({ liveCount, waitingCount }: { liveCount: number; waitingCount: number }) => {
  const visible = useTabVisible();
  const reduce = prefersReducedMotion();
  const samples = useRef<{ t: number; live: number; waiting: number }[]>([]);
  const latest = useRef({ live: liveCount, waiting: waitingCount });
  latest.current = { live: liveCount, waiting: waitingCount };
  const liveRef = useRef<SVGPathElement>(null);
  const areaRef = useRef<SVGPathElement>(null);
  const waitRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const [peak, setPeak] = useState(0);
  const [openedAt] = useState(() => Date.now());

  /* Take a reading now and every SAMPLE_MS: the number of calls on the wire
     at that moment, from the same live feed as the Live calls card. The line
     starts when Home was opened — it is not back-filled with guesses. */
  useEffect(() => {
    const take = () => {
      const now = Date.now();
      samples.current = [
        ...samples.current.filter((s) => now - s.t <= WINDOW_MS + SAMPLE_MS),
        { t: now, ...latest.current },
      ];
      setPeak(Math.max(0, ...samples.current.map((s) => Math.max(s.live, s.waiting))));
    };
    take();
    const id = window.setInterval(take, SAMPLE_MS);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!visible) return;
    let raf = 0;
    const draw = () => {
      const now = Date.now();
      const top = Math.max(4, peak + 1);
      const xOf = (t: number) => CHART_W - ((now - t) / WINDOW_MS) * CHART_W;
      const yOf = (v: number) => CHART_H - 12 - (v / top) * (CHART_H - 28);
      const pts = [...samples.current, { t: now, ...latest.current }];
      const path = (key: 'live' | 'waiting') =>
        pts
          .map((s, i) => `${i ? 'L' : 'M'}${xOf(s.t).toFixed(1)},${yOf(s[key]).toFixed(1)}`)
          .join(' ');
      const livePath = path('live');
      liveRef.current?.setAttribute('d', livePath);
      areaRef.current?.setAttribute(
        'd',
        `${livePath} L${CHART_W},${CHART_H} L${xOf(pts[0].t).toFixed(1)},${CHART_H} Z`,
      );
      waitRef.current?.setAttribute('d', path('waiting'));
      dotRef.current?.setAttribute('cx', String(CHART_W));
      dotRef.current?.setAttribute('cy', yOf(latest.current.live).toFixed(1));
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    draw();
    const slow = reduce ? window.setInterval(draw, SAMPLE_MS) : 0;
    return () => {
      cancelAnimationFrame(raf);
      if (slow) window.clearInterval(slow);
    };
  }, [visible, peak, reduce]);

  const minutesOpen = Math.min(10, Math.floor((Date.now() - openedAt) / 60000));
  return (
    <div className="h3-chart">
      <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} aria-hidden="true">
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={CHART_W} y1={CHART_H * f} y2={CHART_H * f} className="grid" />
        ))}
        {/* The zero line, always drawn and gently moving, so a quiet line
            still reads as a live chart rather than a broken one. */}
        <line x1="0" x2={CHART_W} y1={CHART_H - 12} y2={CHART_H - 12} className="base" />
        <path ref={areaRef} className="area" />
        <path ref={waitRef} className="wait" />
        <path ref={liveRef} className="line" />
        <circle ref={dotRef} r="4" className="dot" />
      </svg>
      {peak === 0 && liveCount === 0 && waitingCount === 0 ? (
        <div className="h3-chart-quiet">
          <span className="h3-live-dot" aria-hidden="true" />
          No calls on the line right now
        </div>
      ) : null}
      <div className="h3-chart-axis">
        <span>{minutesOpen >= 10 ? '10 min ago' : 'opened'}</span>
        <span>now</span>
      </div>
      <p className="sr-only">
        {liveCount} calls in progress and {waitingCount} waiting right now.
      </p>
    </div>
  );
};

/* ── what just happened, built from changes in the live feeds ─────────── */
type FeedEvent = {
  id: string;
  at: number;
  tone: Tone;
  icon: McmIconName;
  title: string;
  detail: string;
};

const callKey = (call: any) =>
  String(call?.uuid || call?.call_uuid || call?.sipcall_id || getMonitoringCallTimestamp(call) || '');

const isInbound = (call: any) => String(call?.direction || '').toLowerCase() !== 'outbound';

export const useLiveFeed = ({
  liveCalls,
  usersOnlineStatus,
  nameOfExtension,
}: {
  liveCalls: any[];
  usersOnlineStatus: any[];
  nameOfExtension: (extension: string) => string;
}) => {
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const seenCalls = useRef<Map<string, { status: string; call: any; startedAt: number }> | null>(null);
  const seenOnline = useRef<Map<string, boolean> | null>(null);

  /* The first reading is the baseline, not news: calls already in progress
     when Home opened are not announced as "started". Only differences after
     that become events. */
  useEffect(() => {
    const now = Date.now();
    const next = new Map<string, { status: string; call: any; startedAt: number }>();
    liveCalls.forEach((call) => {
      const key = callKey(call);
      if (key) {
        next.set(key, {
          status: String(call?.status || ''),
          call,
          startedAt: getMonitoringCallTimestamp(call) || now,
        });
      }
    });
    const before = seenCalls.current;
    seenCalls.current = next;
    if (!before) return;

    const fresh: FeedEvent[] = [];
    next.forEach((entry, key) => {
      const was = before.get(key);
      const who = getMonitoringContactValue(entry.call);
      if (!was) {
        fresh.push({
          id: `start-${key}-${now}`,
          at: now,
          tone: 'calls',
          icon: isInbound(entry.call) ? 'arrow-in' : 'arrow-out',
          title: isInbound(entry.call) ? 'Incoming call' : 'Outgoing call',
          detail: who,
        });
      } else if (was.status !== 'answered' && entry.status === 'answered') {
        fresh.push({
          id: `answer-${key}-${now}`,
          at: now,
          tone: 'calls',
          icon: 'phone',
          title: 'Call answered',
          detail: who,
        });
      }
    });
    before.forEach((entry, key) => {
      if (next.has(key)) return;
      const answered = entry.status === 'answered' || entry.status === 'bridged' || entry.status === 'on_hold';
      const secs = Math.max(0, Math.round((now - entry.startedAt) / 1000));
      fresh.push({
        id: `end-${key}-${now}`,
        at: now,
        tone: answered ? 'calls' : 'missed',
        icon: answered ? 'check' : 'miss',
        title: answered ? 'Call ended' : 'Call ended before it was answered',
        detail: `${getMonitoringContactValue(entry.call)} · ${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`,
      });
    });
    if (fresh.length) setEvents((current) => [...fresh, ...current].slice(0, 20));
  }, [liveCalls]);

  useEffect(() => {
    const now = Date.now();
    const next = new Map<string, boolean>();
    usersOnlineStatus.forEach((user: any) => {
      if (user?.userId !== undefined && user?.userId !== null) {
        next.set(String(user.userId), !!user?.online);
      }
    });
    const before = seenOnline.current;
    seenOnline.current = next;
    if (!before) return;
    const fresh: FeedEvent[] = [];
    next.forEach((online, extension) => {
      const was = before.get(extension);
      if (was === undefined || was === online) return;
      fresh.push({
        id: `presence-${extension}-${now}`,
        at: now,
        tone: 'people',
        icon: 'user',
        title: online ? `${nameOfExtension(extension)} is online` : `${nameOfExtension(extension)} went offline`,
        detail: `ext ${extension}`,
      });
    });
    if (fresh.length) setEvents((current) => [...fresh, ...current].slice(0, 20));
    // nameOfExtension is read at the moment of change only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usersOnlineStatus]);

  return events;
};

const agoText = (at: number, now: number) => {
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 5) return 'now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
};

export const LiveFeed = ({ events }: { events: FeedEvent[] }) => {
  const [now, setNow] = useState(Date.now());
  const visible = useTabVisible();
  useEffect(() => {
    if (!visible) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [visible]);

  if (!events.length) {
    return (
      <div className="h3-feed-empty">
        <span className="h3-live-dot" aria-hidden="true" />
        <p>Nothing yet. Calls starting and ending, and people signing in, show up here as they happen.</p>
      </div>
    );
  }
  return (
    <ol className="h3-feed" aria-live="polite">
      {events.map((event) => (
        <li key={event.id} className={`h3-feed-item tone-${event.tone}`}>
          <span className="h3-chip sm" aria-hidden="true">
            <Ic n={event.icon} size={13} />
          </span>
          <span className="h3-feed-text">
            <span className="t">{event.title}</span>
            <span className="d">{event.detail}</span>
          </span>
          <span className="h3-feed-ago">{agoText(event.at, now)}</span>
        </li>
      ))}
    </ol>
  );
};

/* ── the last few calls from the call log ─────────────────────────────── */
type CallRow = {
  id?: string | number;
  start_stamp?: string;
  direction?: string;
  status?: string;
  billsec?: string;
  is_voicemail?: boolean | number | string;
  contact_name?: string;
  caller_id_number?: string;
  display_caller_number?: string;
  destination_number?: string;
};

const DIRECTION_META: Record<string, { tone: Tone; icon: McmIconName; label: string }> = {
  inbound: { tone: 'calls', icon: 'arrow-in', label: 'Incoming' },
  outbound: { tone: 'messages', icon: 'arrow-out', label: 'Outgoing' },
  missed: { tone: 'missed', icon: 'miss', label: 'Missed' },
  voicemail: { tone: 'voicemail', icon: 'vm', label: 'Voicemail' },
};

export const RecentCalls = ({
  from,
  to,
  timeZone,
  dial,
  isRegistered,
}: {
  from?: string;
  to?: string;
  timeZone: string;
  dial: (target: string) => unknown;
  isRegistered: boolean;
}) => {
  const navigate = useNavigate();
  const { data: rows = [], isLoading, isError } = useQuery({
    queryKey: ['homeRecentCalls', from, to],
    queryFn: () =>
      fetchPhone({
        page: 1,
        limit: 6,
        filter: [],
        filter_date: { from, to },
        sort: { key: 'start_stamp', desc: true },
      }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as CallRow[],
    refetchInterval: KPI_REFRESH_MS * 15,
  });

  const items = useMemo(
    () =>
      rows.map((row) => {
        const direction = String(row.direction || '').toLowerCase();
        const kind = Number(row.is_voicemail) || row.is_voicemail === true ? 'voicemail' : direction;
        const meta = DIRECTION_META[kind] || DIRECTION_META.inbound;
        /* On an outgoing call the log's contact_name is the person who
           placed it - it showed your own name on every row. The number you
           dialled is who the call was with. */
        const outgoing = direction === 'outbound';
        const number = outgoing
          ? String(row.destination_number || '')
          : String(row.display_caller_number || row.caller_id_number || '');
        const name = outgoing ? number || 'Unknown number' : row.contact_name || number || 'Number withheld';
        return { row, meta, number, name };
      }),
    [rows],
  );

  if (isLoading) {
    return (
      <div className="h3-rows">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h3-skel-row">
            <span className="h3-skel circle" />
            <span className="h3-skel line" />
            <span className="h3-skel short" />
          </div>
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="h3-feed-empty">
        <p>Could not load recent calls.</p>
      </div>
    );
  }
  if (!items.length) {
    return (
      <div className="h3-feed-empty">
        <p>No calls in the last 7 days.</p>
        <button type="button" className="h3-link" onClick={() => navigate('/phone')}>
          Make a call
        </button>
      </div>
    );
  }
  return (
    <div className="h3-rows">
      {items.map(({ row, meta, number, name }, index) => (
        <div
          key={`${row.id}-${row.start_stamp}`}
          className={`h3-row tone-${meta.tone} h3-rise`}
          style={{ animationDelay: `${index * 50}ms` }}
        >
          <span className="h3-chip sm" aria-hidden="true">
            <Ic n={meta.icon} size={13} />
          </span>
          <span className="h3-row-main">
            <span className="t">{name}</span>
            <span className="d">
              {name !== number && number ? `${number} · ` : ''}
              {row.start_stamp ? dayTimeText(row.start_stamp, timeZone) : '—'}
            </span>
          </span>
          <span className={`h3-pill tone-${meta.tone}`}>{meta.label}</span>
          <span className="h3-row-dur">{row.billsec && row.billsec !== '00:00:00' ? row.billsec : '—'}</span>
          <button
            type="button"
            className="h3-iconbtn"
            disabled={!number || !isRegistered}
            aria-label={number ? `Call ${name}` : 'No number to call'}
            title={
              !number ? 'No number to call back' : !isRegistered ? "Your phone isn't connected yet" : `Call ${number}`
            }
            onClick={() => number && isRegistered && dial(number)}
          >
            <Ic n="phone" size={13} />
          </button>
        </div>
      ))}
    </div>
  );
};

/* The time, ticking, in the company's zone. Its own component, so only this
   span re-renders every second, not the whole of Home. */
export const LiveClock = () => {
  const { now, timeZone } = usePlatformClock(1000);
  return <span className="h4-clock">{clockText(now, timeZone, true)}</span>;
};
