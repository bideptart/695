import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { darkenColor, lightenColorWithAlpha, stringToColour } from '@/lib/utils';
import { useOpsAccess } from './range';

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

/* The tint each person's initials sit on. `stringToColour` is the same
   name-to-colour the rest of the product uses for avatars, so somebody is the
   same colour here as in the messenger and the directory rather than a second
   scheme that happens to look similar. */
export const avatarTint = (name: string): React.CSSProperties => {
  const base = stringToColour(name) || '#8aa0c8';
  return {
    '--av-bg': lightenColorWithAlpha(base, 26, 0.22),
    '--av-ink': darkenColor(base, 34),
  } as React.CSSProperties;
};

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
  const navigate = useNavigate();
  const access = useOpsAccess();
  const action = !hasQueues
    ? { text: 'Create a queue', to: '/admin-settings/phone/queues' }
    : waiting
      ? access.monitoring
        ? { text: 'Watch live', to: '/monitoring' }
        : { text: 'Open Performance', to: '/performance' }
      : belowGoal
        ? { text: 'Open Performance', to: '/performance' }
        : null;
  const body = !hasQueues
    ? 'No queues to watch yet. Anything that needs you — callers waiting, a queue under its goal — shows up here.'
    : waiting
      ? `${waiting.count} ${waiting.count === 1 ? 'caller' : 'callers'} waiting in ${waiting.name}${
          belowGoal
            ? `, and ${belowGoal.name} is at ${Math.round(belowGoal.sla)}% service level`
            : ''
        }.`
      : belowGoal
        ? `${belowGoal.name} is at ${Math.round(belowGoal.sla)}% service level, under the ${goalText} goal.`
        : 'Every queue is meeting its goal and nobody is waiting.';
  return (
    <section
      className={`ops-card ops-attention h3-rise${badge ? ` is-${badge.tone}` : ''}`}
      aria-label="Needs attention"
    >
      <div className="ops-card-head">
        <h3 className="ops-with-icon">
          <span className="ops-card-icon" aria-hidden="true">
            <Ic n={badge?.tone === 'ok' ? 'check' : 'alert'} size={15} />
          </span>
          Needs attention
        </h3>
        {badge ? <span className={`ops-badge ${badge.tone}`}>{badge.text}</span> : null}
      </div>
      <p className="ops-body">{body}</p>
      {action ? (
        <button type="button" className="ops-card-action" onClick={() => navigate(action.to)}>
          {action.text}
          <Ic n="chev" size={12} />
        </button>
      ) : null}
    </section>
  );
};

type TeamFilter = 'all' | 'online' | 'call';

export const Team = ({
  members,
  myExtension,
  isRegistered,
  dial,
}: {
  members: TeamMember[];
  myExtension?: string;
  isRegistered: boolean;
  dial: (target: string) => unknown;
}) => {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<TeamFilter>('all');
  const counts = {
    all: members.length,
    online: members.filter((m) => m.isOnline || m.isOnCall).length,
    call: members.filter((m) => m.isOnCall).length,
  };
  const sorted = [...members].sort(
    (a, b) =>
      Number(b.isOnCall) - Number(a.isOnCall) ||
      Number(b.isOnline) - Number(a.isOnline) ||
      a.name.localeCompare(b.name),
  );
  return (
    <section className="ops-card ops-team-card h3-rise" aria-label="Team">
      <div className="ops-card-head">
        <h3 className="ops-with-icon">
          <span className="ops-card-icon" aria-hidden="true">
            <Ic n="users" size={15} />
          </span>
          Team
        </h3>
        <button
          type="button"
          className="ops-link"
          onClick={() => navigate('/directory?view=people')}
        >
          All {members.length}
        </button>
      </div>
      <div className="ops-tabs ops-team-tabs" role="tablist" aria-label="Filter team">
        {(
          [
            ['all', 'All'],
            ['online', 'Online'],
            ['call', 'On a call'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={filter === key ? 'is-on' : ''}
            onClick={() => setFilter(key)}
          >
            {label}
            <span className="ops-mono">{counts[key]}</span>
          </button>
        ))}
      </div>
      {sorted.length ? (
        <ul className="ops-team">
          {sorted
            .filter((m) =>
              filter === 'all' ? true : filter === 'call' ? m.isOnCall : m.isOnline || m.isOnCall,
            )
            .slice(0, 6)
            .map((member) => {
              const state = member.isOnCall ? 'call' : member.isOnline ? 'available' : 'offline';
              const isMe = Boolean(myExtension && member.extension === myExtension);
              const canCall = Boolean(member.extension) && isRegistered && !isMe;
              return (
                <li key={`${member.extension}-${member.name}`}>
                  <span className="ops-avatar" style={avatarTint(member.name)} aria-hidden="true">
                    {initials(member.name)}
                    <i className={state} />
                  </span>
                  <span className="ops-team-main">
                    <span className="t">{member.name}</span>
                    {member.extension ? (
                      <span className="d ops-mono">ext {member.extension}</span>
                    ) : null}
                  </span>
                  <span className={`ops-presence ops-presence-pill ${isMe ? 'me' : state}`}>
                    {isMe
                      ? 'You'
                      : state === 'call'
                        ? 'On a call'
                        : state === 'available'
                          ? 'Available'
                          : 'Offline'}
                  </span>
                  {member.extension && !isMe ? (
                    <button
                      type="button"
                      className="ops-callbtn ops-team-call"
                      disabled={!canCall}
                      aria-label={`Call ${member.name}`}
                      title={
                        !isRegistered
                          ? "Your phone isn't connected yet"
                          : `Call ext ${member.extension}`
                      }
                      onClick={() => canCall && member.extension && dial(member.extension)}
                    >
                      <Ic n="phone" size={13} />
                    </button>
                  ) : (
                    <span className="ops-team-call-slot" aria-hidden="true" />
                  )}
                </li>
              );
            })}
        </ul>
      ) : (
        <p className="ops-body">Nobody on the roster yet.</p>
      )}
      {sorted.length && filter !== 'all' && !counts[filter] ? (
        <p className="ops-body ops-team-empty">
          {filter === 'call' ? 'Nobody is on a call right now.' : 'Nobody is online right now.'}
        </p>
      ) : null}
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
        <p className="ops-body">
          Nothing yet this session. Calls starting and ending, and people signing in, appear here as
          they happen.
        </p>
      )}
    </section>
  );
};
