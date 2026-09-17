import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Right column (sheet 3): Needs attention, Team, Activity. Every line comes
 * from the page's live data — the queue rows, the roster with socket presence,
 * and changes in the live call feed. Presence and activity update the moment
 * the live connection reports a change.
 */

type TeamMember = {
  name: string;
  extension?: string;
  isOnCall: boolean;
  isOnline: boolean;
};

type FeedEvent = { id: string; at: number; tone: string; title: string; detail: string };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '—';

const agoText = (at: number, now: number) => {
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 10) return 'now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
};

export const NeedsAttention = ({
  hasQueues,
  waiting,
  belowGoal,
  goalText,
}: {
  hasQueues: boolean;
  waiting: { name: string; count: number } | null;
  belowGoal: { name: string; sla: number } | null;
  goalText: string;
}) => {
  const badge = !hasQueues
    ? null
    : waiting
      ? { text: 'Callers waiting', tone: 'warn' }
      : belowGoal
        ? { text: 'Below goal', tone: 'warn' }
        : { text: 'All clear', tone: 'ok' };
  const body = !hasQueues
    ? 'No queues to watch yet. Anything that needs you — callers waiting, a queue under its goal — shows up here.'
    : waiting
      ? `${waiting.count} ${waiting.count === 1 ? 'caller' : 'callers'} waiting in ${waiting.name}${
          belowGoal ? `, and ${belowGoal.name} is at ${Math.round(belowGoal.sla)}% service level` : ''
        }.`
      : belowGoal
        ? `${belowGoal.name} is at ${Math.round(belowGoal.sla)}% service level, under the ${goalText} goal.`
        : 'Every queue is meeting its goal and nobody is waiting.';
  return (
    <section className="ops-card h3-rise" aria-label="Needs attention">
      <div className="ops-card-head">
        <h3>Needs attention</h3>
        {badge ? <span className={`ops-badge ${badge.tone}`}>{badge.text}</span> : null}
      </div>
      <p className="ops-body">{body}</p>
    </section>
  );
};

export const Team = ({ members }: { members: TeamMember[] }) => {
  const navigate = useNavigate();
  const sorted = [...members].sort(
    (a, b) =>
      Number(b.isOnCall) - Number(a.isOnCall) ||
      Number(b.isOnline) - Number(a.isOnline) ||
      a.name.localeCompare(b.name),
  );
  return (
    <section className="ops-card h3-rise" aria-label="Team">
      <div className="ops-card-head">
        <h3>Team</h3>
        <button type="button" className="ops-link" onClick={() => navigate('/directory?view=people')}>
          All {members.length}
        </button>
      </div>
      {sorted.length ? (
        <ul className="ops-team">
          {sorted.slice(0, 5).map((member) => {
            const state = member.isOnCall ? 'call' : member.isOnline ? 'available' : 'offline';
            return (
              <li key={`${member.extension}-${member.name}`}>
                <span className="ops-avatar" aria-hidden="true">
                  {initials(member.name)}
                  <i className={state} />
                </span>
                <span className="ops-team-main">
                  <span className="t">{member.name}</span>
                  {member.extension ? <span className="d ops-mono">ext {member.extension}</span> : null}
                </span>
                <span className={`ops-presence ${state}`}>
                  {state === 'call' ? 'On a call' : state === 'available' ? 'Available' : 'Offline'}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="ops-body">Nobody on the roster yet.</p>
      )}
    </section>
  );
};

export const Activity = ({ events }: { events: FeedEvent[] }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);
  const latest = events.slice(0, 4);
  return (
    <section className="ops-card h3-rise" aria-label="Activity">
      <div className="ops-card-head">
        <h3 className="ops-with-dot">
          Activity
          <span className="ops-dot is-on" aria-hidden="true" />
        </h3>
      </div>
      {latest.length ? (
        <ol className="ops-activity" aria-live="polite">
          {latest.map((event, index) => (
            <li key={event.id}>
              <span className="ops-mono ago">{agoText(event.at, now)}</span>
              <span className="rail">
                <i className={`${event.tone}${index === 0 ? ' is-new' : ''}`} aria-hidden="true" />
                <span className="t">{event.title}</span>
                <span className="d">{event.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="ops-body">Nothing yet this session. Calls starting and ending, and people signing in, appear here as they happen.</p>
      )}
    </section>
  );
};
