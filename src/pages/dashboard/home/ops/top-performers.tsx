import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { useCallStats, isMissedCall } from '@/hooks/use-call-stats';
import { avatarTint } from './right-column';
import { previousOf, rangeOf } from './range';

/**
 * Top performers — the team ranked by the calls they answered this week.
 *
 * Both figures are counted from the call log, which is the one place that
 * records who actually took a call: every row carries the extension that
 * answered it. This week's count and the arrow beside it (the same seven days
 * immediately before) come from the same two reads, so the rank and the trend
 * can never disagree.
 *
 * The ring is that person's share of the busiest person's week. The design
 * sheet called it a quality score; nothing in the platform scores a call, so
 * the ring shows the thing that is measured rather than a number invented to
 * fill the circle.
 */

type Performer = {
  name: string;
  extension?: string;
  role?: string;
  isOnCall: boolean;
  isOnline: boolean;
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '—';

const Ring = ({ percent }: { percent: number }) => {
  const r = 15;
  const c = 2 * Math.PI * r;
  const share = Math.min(1, Math.max(0, percent / 100));
  return (
    <svg className="ops-perf-ring" viewBox="0 0 38 38" aria-hidden="true">
      <circle cx="19" cy="19" r={r} className="track" />
      <circle
        cx="19"
        cy="19"
        r={r}
        className="fill"
        strokeDasharray={c.toFixed(1)}
        strokeDashoffset={(c * (1 - share)).toFixed(1)}
        transform="rotate(-90 19 19)"
      />
    </svg>
  );
};

/** extension → calls that person answered, from the call log. */
const answeredByExtension = (rows: any[]) => {
  const counts = new Map<string, number>();
  rows.forEach((row: any) => {
    if (isMissedCall(row)) return;
    const extension = String(row?.extension ?? '').trim();
    if (!extension) return;
    counts.set(extension, (counts.get(extension) || 0) + 1);
  });
  return counts;
};

const TopPerformers = ({ members, myExtension }: { members: Performer[]; myExtension?: string }) => {
  const navigate = useNavigate();

  const week = useMemo(() => rangeOf('7d'), []);
  const weekBefore = useMemo(() => previousOf(week), [week]);
  const now = useCallStats(week);
  const before = useCallStats(weekBefore);

  const ranked = useMemo(() => {
    const counts = answeredByExtension(now.rows);
    const previousCounts = answeredByExtension(before.rows);
    return members
      .map((member) => {
        const extension = String(member.extension ?? '');
        const calls = counts.get(extension) || 0;
        const previous = previousCounts.get(extension) || 0;
        return {
          ...member,
          calls,
          trend: previous > 0 ? Math.round(((calls - previous) / previous) * 100) : null,
        };
      })
      .filter((member) => member.calls > 0)
      .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name))
      .slice(0, 5);
  }, [members, now.rows, before.rows]);

  const top = ranked[0]?.calls || 0;

  return (
    <section className="ops-card ops-perf h3-rise" aria-label="Top performers">
      <div className="ops-card-head">
        <div>
          <h3>Top Performers</h3>
          <p>Ranked by calls answered</p>
        </div>
        <span className="ops-badge">This week</span>
      </div>

      {now.isPending ? (
        <p className="ops-empty">Loading the week…</p>
      ) : ranked.length ? (
        <ol className="ops-perf-list">
          {ranked.map((member, index) => {
            const share = top ? Math.round((member.calls / top) * 100) : 0;
            const isMe = Boolean(myExtension && member.extension === myExtension);
            return (
              <li key={`${member.extension}-${member.name}`} className={index === 0 ? 'is-first' : ''}>
                <span className="ops-perf-rank" aria-hidden="true">
                  {index === 0 ? <Ic n="star" size={12} /> : index + 1}
                </span>
                <span className="ops-avatar" style={avatarTint(member.name)} aria-hidden="true">
                  {initials(member.name)}
                  <i className={member.isOnCall ? 'call' : member.isOnline ? 'available' : ''} />
                </span>
                <span className="ops-perf-main">
                  <span className="t">
                    {member.name}
                    {isMe ? <em>You</em> : null}
                  </span>
                  <span className="d">
                    {member.role || (member.extension ? `ext ${member.extension}` : '—')}
                  </span>
                  <span className="ops-perf-bar" aria-hidden="true">
                    <span className="fill" style={{ width: `${share}%` }} />
                  </span>
                </span>
                <span className="ops-perf-calls">
                  <span className="n">
                    <b className="ops-mono">{member.calls}</b>
                    <span>calls</span>
                  </span>
                  {member.trend === null ? (
                    <span className="tr is-none">new</span>
                  ) : (
                    <span className={`tr ${member.trend < 0 ? 'is-down' : 'is-up'}`}>
                      {member.trend < 0 ? '↓' : '↑'} {Math.abs(member.trend)}%
                    </span>
                  )}
                </span>
                <span
                  className="ops-perf-share"
                  title={`${share}% of the most calls answered this week`}
                >
                  <Ring percent={share} />
                  <span className="ops-mono v">{share}</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="ops-empty">Nobody has answered a call in the last 7 days.</p>
      )}

      <button type="button" className="ops-link ops-perf-foot" onClick={() => navigate('/performance')}>
        Full leaderboard
        <Ic n="chev" size={12} />
      </button>
    </section>
  );
};

export default TopPerformers;
