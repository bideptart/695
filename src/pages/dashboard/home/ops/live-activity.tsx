import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import type { McmIconName } from '@/components/mcm/icons';
import { meetingListQuiet, smsLogGraphQuiet } from '@/services/api';
import { clockText } from '@/lib/platform-clock';
import { usePlatformClock } from '@/hooks/use-platform-clock';
import { KPI_REFRESH_MS } from '@/hooks/use-live-contact-centre';
import { handleDate } from '@/components/custom/date-dropdown/constant';

/**
 * Live Activity — what is happening right now, and what just happened.
 *
 * The four counters are live readings, each from the service that owns it:
 * calls and waiting callers from the live call feed, meetings from the ongoing
 * meeting listing, AI agents from the receptionist list. The list below them is
 * the page's live feed: differences in those same feeds since Home was opened,
 * never a back-filled history.
 */

type FeedEvent = { id: string; at: number; tone: string; title: string; detail: string };

/**
 * The state each event left things in, from the event itself — "Call ended
 * before it was answered" is Missed, a call that is still up is In progress.
 * Nothing is inferred beyond what the live feed already said.
 */
const statusOf = (event: FeedEvent): { text: string; tone: string } => {
  const title = event.title.toLowerCase();
  if (event.tone === 'missed') return { text: 'Missed', tone: 'bad' };
  if (event.tone === 'people') {
    return title.includes('offline')
      ? { text: 'Offline', tone: 'muted' }
      : { text: 'Online', tone: 'ok' };
  }
  if (title.includes('ended')) return { text: 'Ended', tone: 'muted' };
  if (title.includes('answered')) return { text: 'In progress', tone: 'warn' };
  return { text: 'Ringing', tone: 'info' };
};

const ICON_OF: Record<string, McmIconName> = {
  missed: 'miss',
  people: 'user',
  calls: 'phone',
};

const Counter = ({
  icon,
  tone,
  value,
  label,
  to,
}: {
  icon: McmIconName;
  tone: string;
  value: number | null;
  label: string;
  to?: string;
}) => {
  const navigate = useNavigate();
  const body = (
    <>
      <span className="ops-count-icon" aria-hidden="true">
        <Ic n={icon} size={15} />
      </span>
      <span className="ops-count-main">
        <span className="ops-count-value">{value === null ? '—' : value}</span>
        <span className="ops-count-label">{label}</span>
      </span>
    </>
  );
  return to ? (
    <button type="button" className={`ops-count tone-${tone} is-link`} onClick={() => navigate(to)}>
      {body}
    </button>
  ) : (
    <div className={`ops-count tone-${tone}`}>{body}</div>
  );
};

/** Today's messages, from the SMS graph. Shapes vary, so both known ones are
    read and anything else counts as no figure rather than as zero. */
const messagesFrom = (payload: any): number | null => {
  const datasets = payload?.datasets || payload?.graph_data?.datasets;
  if (Array.isArray(datasets)) {
    return datasets.reduce(
      (total: number, set: any) =>
        total +
        (Array.isArray(set?.data)
          ? set.data.reduce((sum: number, value: unknown) => sum + (Number(value) || 0), 0)
          : 0),
      0,
    );
  }
  const rows = Array.isArray(payload) ? payload : payload?.rows || payload?.result?.rows;
  if (Array.isArray(rows)) {
    return rows.reduce(
      (total: number, row: any) =>
        total + (Number(row?.count ?? row?.total ?? row?.value ?? 1) || 0),
      0,
    );
  }
  const total = payload?.total ?? payload?.total_sms ?? payload?.totalItems;
  return Number.isFinite(Number(total)) ? Number(total) : null;
};

const LiveActivity = ({
  events,
  activeCalls,
  aiAgentsActive,
  canSeeMonitoring,
}: {
  events: FeedEvent[];
  activeCalls: number;
  aiAgentsActive: number | null;
  canSeeMonitoring: boolean;
}) => {
  const navigate = useNavigate();
  const { timeZone } = usePlatformClock(30000);

  const { data: ongoingMeetings = null } = useQuery({
    queryKey: ['homeOngoingMeetings'],
    queryFn: () => meetingListQuiet({ listType: 'ongoing', page: 1, limit: 25 }),
    select: (res: any) => (res?.data?.data?.result?.rows || []).length as number,
    refetchInterval: KPI_REFRESH_MS * 30,
    retry: false,
  });

  const today = useMemo(() => handleDate('Today'), []);
  const { data: messagesToday = null } = useQuery({
    queryKey: ['homeMessagesToday', today?.from, today?.to],
    queryFn: () => smsLogGraphQuiet({ filter_date: { from: today?.from, to: today?.to } }),
    select: (res: any) => messagesFrom(res?.data?.data?.result ?? res?.data?.data ?? null),
    refetchInterval: KPI_REFRESH_MS * 30,
    retry: false,
  });

  const latest = events.slice(0, 5);

  return (
    <section className="ops-card ops-activity-card h3-rise" aria-label="Live activity">
      <div className="ops-card-head">
        <div>
          <h3 className="ops-with-dot">
            Live Activity
            <span className="ops-live">
              <i aria-hidden="true" />
              LIVE
            </span>
          </h3>
          <p>Real-time communication events</p>
        </div>
      </div>

      <div className="ops-counts">
        <Counter
          icon="phone"
          tone="calls"
          value={activeCalls}
          label={activeCalls === 1 ? 'Active call' : 'Active calls'}
          to={canSeeMonitoring ? '/monitoring' : undefined}
        />
        <Counter
          icon="chat"
          tone="messages"
          value={messagesToday}
          label={messagesToday === 1 ? 'Message' : 'Messages'}
          to="/inbox"
        />
        <Counter
          icon="video"
          tone="meetings"
          value={ongoingMeetings}
          label={ongoingMeetings === 1 ? 'Meeting' : 'Meetings'}
          to="/video/ongoing-meetings"
        />
        <Counter
          icon="brain"
          tone="ai"
          value={aiAgentsActive}
          label={aiAgentsActive === 1 ? 'AI agent' : 'AI agents'}
          to="/admin-settings/knowledge/ai-receptionist"
        />
      </div>

      {latest.length ? (
        <ol className="ops-events" aria-live="polite">
          {latest.map((event, index) => {
            const status = statusOf(event);
            return (
              <li key={event.id} className={`tone-${event.tone}${index === 0 ? ' is-new' : ''}`}>
                <span className="ops-event-icon" aria-hidden="true">
                  <Ic n={ICON_OF[event.tone] || 'bolt'} size={13} />
                </span>
                <span className="ops-event-main">
                  <span className="t">{event.title}</span>
                  <span className="d">{event.detail}</span>
                </span>
                <span className="ops-event-side">
                  <span className="ops-mono ops-event-at">{clockText(event.at, timeZone, false)}</span>
                  <span className={`ops-event-chip is-${status.tone}`}>{status.text}</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="ops-empty">
          Nothing yet this session. Calls starting and ending, and people signing in, appear here as
          they happen.
        </p>
      )}

      <button type="button" className="ops-link ops-events-foot" onClick={() => navigate('/reports/call-history')}>
        All activity
        <Ic n="chev" size={12} />
      </button>
    </section>
  );
};

export default LiveActivity;
