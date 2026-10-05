import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useGetQueueList } from '@/hooks/common';
import { listQueueAlertHistory, listQueueAlertRules } from '@/services/api';
import {
  describeQueueAlertRule,
  describeQueueAlertScope,
  describeWhen,
  normaliseQueueAlertRules,
  type QueueAlertEvent,
} from '@/lib/queue-alerts';
import { capabilityById, normaliseRole, type AuthzRole } from '@/lib/contact-center-roles';

/* My Account › Notifications › Alerts (round 2, 5 Oct 2026).
 *
 * The company's queue alert rules and what they recently sent, READ-ONLY, for
 * the people who can see how the queues are doing. The rules are company-wide
 * and edited under Company › Alerts; there is no personal rule, snooze or mute
 * on the server, so none is offered here.
 */

/* The same keys and requests as Company › Alerts (company-alerts.tsx), so the
   two screens share one cache. Repeated rather than imported, so this account
   page does not pull the admin screen into its bundle. */
const QUEUE_ALERT_RULES_QUERY_KEY = ['queueAlertRules'];
const QUEUE_ALERT_HISTORY_QUERY_KEY = ['queueAlertHistory'];
const HISTORY_LIMIT = 50;
const RECENT_SHOWN = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const unwrap = (res: any) => res?.data?.data?.result ?? res?.data?.result ?? res?.data ?? {};

/** Seeing the rules and their history needs `analytics.team` (the alert routes'
    capability in contact-center-roles.ts). */
export const canSeeQueueAlerts = (role: unknown): boolean =>
  !!capabilityById('analytics.team')?.holders.includes(normaliseRole(role) as AuthzRole);

/** Editing them is an administrator's, exactly as Company › Alerts decides. */
export const canEditQueueAlerts = (role: unknown): boolean => normaliseRole(role) === 'ADMIN';

/** The recent history, shared by the tab badge and the tab. Quiet on error. */
export const useQueueAlertHistory = (enabled: boolean) =>
  useQuery({
    queryKey: QUEUE_ALERT_HISTORY_QUERY_KEY,
    queryFn: () => listQueueAlertHistory({ limit: HISTORY_LIMIT }),
    enabled,
    refetchInterval: enabled ? 60 * 1000 : false,
    refetchOnWindowFocus: false,
    retry: false,
  });

export const historyRows = (data: unknown): QueueAlertEvent[] => {
  const rows = unwrap(data)?.rows;
  return Array.isArray(rows) ? rows : [];
};

/** Breaches in the last 24 hours, for the tab's badge. */
export const breachesInLastDay = (rows: QueueAlertEvent[], now: number = Date.now()): number =>
  rows.filter((row) => {
    if (row?.status !== 'breached') return false;
    const at = new Date(row?.evaluated_at || '').getTime();
    return Number.isFinite(at) && now - at >= 0 && now - at <= DAY_MS;
  }).length;

const channelWords = (channel: { email?: boolean; sms?: boolean } | undefined): string => {
  const parts = [channel?.email ? 'Email' : '', channel?.sms ? 'SMS' : ''].filter(Boolean);
  return parts.length ? parts.join(' and ') : 'No channel';
};

export const AlertsTab = ({
  role,
  historyQuery,
}: {
  role: unknown;
  historyQuery: ReturnType<typeof useQueueAlertHistory>;
}) => {
  const canEdit = canEditQueueAlerts(role);

  const rulesQuery = useQuery({
    queryKey: QUEUE_ALERT_RULES_QUERY_KEY,
    queryFn: () => listQueueAlertRules(),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { data: queueRows = [] } = useGetQueueList({ filters: [], search: '' });

  const rules = useMemo(
    () => normaliseQueueAlertRules(unwrap(rulesQuery.data)?.rules),
    [rulesQuery.data],
  );
  const history = useMemo(() => historyRows(historyQuery.data), [historyQuery.data]);
  /* Queues are keyed by `_id`, the id the alert server scopes a rule by - see
     the note in company-alerts.tsx. */
  const queueNames = useMemo(() => {
    const map: Record<string, string> = {};
    (queueRows as any[]).forEach((row) => {
      const id = row?._id ?? row?.uuid;
      if (id) map[String(id)] = String(row?.name || 'Untitled queue');
    });
    return map;
  }, [queueRows]);

  return (
    <div className="acct-nt-alerts">
      <div className="acct-note accent">
        <span className="acct-note-l">Company-wide</span>
        <p>
          These rules are set for the whole company under Company › Alerts. They are shown here so
          you can see what is watched and what was sent; they cannot be changed per person.
        </p>
      </div>

      <div className="acct-card">
        <div className="acct-card-h">
          <div>
            <h3 className="acct-card-title">Queue alert rules</h3>
            <p className="acct-card-sub">Checked by the server every five minutes.</p>
          </div>
          {canEdit ? (
            <Link to="/admin-settings/company/alerts" className="acct-nt-link">
              Edit alert rules
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          ) : null}
        </div>

        {rulesQuery.isLoading ? (
          <p className="acct-nt-quiet" role="status">
            Loading the alert rules…
          </p>
        ) : rulesQuery.isError ? (
          <p className="acct-nt-quiet" role="status">
            The alert rules could not be read just now.{' '}
            <button type="button" className="acct-nt-textbtn" onClick={() => rulesQuery.refetch()}>
              Try again
            </button>
          </p>
        ) : rules.length === 0 ? (
          <div className="acct-empty acct-nt-gap">Your company has no queue alert rules yet.</div>
        ) : (
          <ul className="acct-nt-rules">
            {rules.map((rule) => (
              <li key={rule.id} className="acct-nt-rule">
                <div className="acct-nt-rule-main">
                  <b>{rule.name || 'Untitled rule'}</b>
                  <p>{describeQueueAlertRule(rule)}</p>
                  <p className="acct-nt-meta">
                    <span>{describeQueueAlertScope(rule, queueNames)}</span>
                    <i aria-hidden="true">·</i>
                    <span>{channelWords(rule.channel)}</span>
                  </p>
                </div>
                <span className={`acct-chip${rule.enabled ? ' on' : ''}`}>
                  {rule.enabled ? 'On' : 'Off'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="acct-card">
        <h3 className="acct-card-title">Recent alerts</h3>
        <p className="acct-card-sub">What the rules sent, newest first.</p>
        {historyQuery.isLoading ? (
          <p className="acct-nt-quiet" role="status">
            Loading recent alerts…
          </p>
        ) : historyQuery.isError ? (
          <p className="acct-nt-quiet" role="status">
            Recent alerts could not be read just now.
          </p>
        ) : history.length === 0 ? (
          <div className="acct-empty acct-nt-gap">No alerts have been sent recently.</div>
        ) : (
          <ul className="acct-nt-history">
            {history.slice(0, RECENT_SHOWN).map((event, index) => (
              <li key={event.uuid || `${event.rule_id}-${index}`} className="acct-nt-event">
                <span className={`acct-chip ${event.status === 'breached' ? 'crit' : 'on'}`}>
                  {event.status === 'breached' ? 'Breached' : 'Recovered'}
                </span>
                <div className="acct-nt-event-main">
                  <p>{event.message || event.rule_name || 'Queue alert'}</p>
                  <p className="acct-nt-meta">
                    {[event.rule_name, describeWhen(event.evaluated_at)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default AlertsTab;
