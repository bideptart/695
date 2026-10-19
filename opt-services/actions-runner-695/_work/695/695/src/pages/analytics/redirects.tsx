import { Navigate, useLocation, useParams } from 'react-router-dom';

/**
 * Old Analytics addresses, sent to their new home.
 *
 * Bookmarks, links in emails and the browser history still carry the old
 * /performance?view=…, /reports/… and /monitoring/… addresses. Each one lands
 * on the page that replaced it, with the matching tab, instead of a dead end.
 * The query string is carried over so a date range or a report id survives.
 */

const CC = '/analytics/contact-centre';
const PH = '/analytics/phone';
const WF = '/analytics/workforce';

const PERFORMANCE_VIEWS: Record<string, string> = {
  'queues-activity': `${CC}/queues-live`,
  agents: `${CC}/agents-live`,
  interactions: `${PH}/calls`,
  flows: `${CC}/flows`,
  dashboards: '/analytics/dashboards',
  'live-interactions': `${CC}/monitoring`,
  callbacks: `${CC}/callbacks`,
  'campaign-activity': `${CC}/campaigns-live`,
  'speech-text': '/analytics/captain/live',
  'ai-wallboard': '/analytics/captain/live',
  reports: '/analytics/library',
  /* Joining and leaving queues is an agent action, done from Phone. */
  'call-queue': '/phone',
  'video-dashboard': '/video',
};

/* The old report catalogue’s ids, mapped to the page and tab that took each
   over - or, for a table report no menu page shows, to the Library, which
   opens it itself (shared/library-catalogue.ts). */
const REPORT_IDS: Record<string, string> = {
  'queue-summary': `${CC}/queues`,
  'queue-interval': '/analytics/library?report=queue-interval',
  'daily-trend': '/analytics/library?report=daily-trend',
  'queue-service-level-series': `${CC}/queues?tab=interval`,
  'abandon-insights': '/analytics/library?report=abandon-insights',
  'dnis-performance': `${PH}/calls?tab=numbers`,
  'cost-summary': `${PH}/cost`,
  'agent-summary': `${CC}/agents`,
  'agent-queue-detail': '/analytics/library?report=agent-queue-detail',
  'agent-status-summary': '/analytics/library?report=agent-status-summary',
  'direction-summary': '/analytics/library?report=direction-summary',
  'media-type': '/analytics/library?report=media-type',
  'call-outcome': `${PH}/calls?tab=outcomes`,
  'repeat-callers': `${PH}/calls?tab=repeat`,
  'script-answers': `${CC}/quality?tab=scripts`,
  'flow-performance': `${CC}/flows`,
  'campaign-performance': `${CC}/outbound`,
  'sentiment-topics': '/analytics/library?report=sentiment-topics',
  'ai-quality-scorecard': '/analytics/library?report=ai-quality-scorecard',
  'ai-sentiment-csat': `${CC}/quality`,
  'ai-escalation-risk': `${CC}/quality`,
  'ai-policy-consistency': `${CC}/quality`,
  'ai-interaction-tags': '/analytics/library?report=ai-interaction-tags',
  'adherence-summary': `${WF}/adherence`,
  'contact-list-status': '/analytics/library?report=contact-list-status',
};

/* Joins a target that may carry its own query with the parts of the old query worth keeping. */
const withQuery = (target: string, keep: URLSearchParams) => {
  const [path, own = ''] = target.split('?');
  const q = new URLSearchParams(own);
  keep.forEach((value, key) => {
    if (!q.has(key)) q.set(key, value);
  });
  const s = q.toString();
  return s ? `${path}?${s}` : path;
};

export const PerformanceRedirect = () => {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const view = params.get('view') || '';
  const report = params.get('report') || '';
  params.delete('view');
  params.delete('report');
  if (view === 'reports' && report && REPORT_IDS[report]) {
    return <Navigate to={withQuery(REPORT_IDS[report], params)} replace />;
  }
  return <Navigate to={withQuery(PERFORMANCE_VIEWS[view] || `${CC}/queues-live`, params)} replace />;
};

const REPORT_PAGES: Record<string, string> = {
  'call-history': `${PH}/history`,
  'local-call-list': `${PH}/history?tab=internal`,
  outbound: `${PH}/history?tab=out`,
  inbound: `${PH}/history?tab=in`,
  voicemail: `${PH}/history?tab=voicemail`,
  'call-recording': `${PH}/history?rec=1`,
  'call-park': `${PH}/park`,
  'call-volume': `${PH}/calls?tab=volume`,
  queue: `${CC}/queues`,
  activity: `${PH}/activity`,
  'agent-reports': `${CC}/agents`,
  'workforce/adherence': `${WF}/adherence`,
  'workforce/coverage': `${WF}/coverage`,
  'workforce/schedules': `${WF}/schedules`,
  'workforce/time-off': `${WF}/time-off`,
  'sms-log': `${PH}/sms`,
  analytics: '/analytics',
  scheduled: '/analytics/library/scheduled',
};

export const ReportsRedirect = () => {
  const { pathname, search } = useLocation();
  const rest = pathname.replace(/^\/reports\/?/, '').replace(/\/$/, '');
  return <Navigate to={withQuery(REPORT_PAGES[rest] || `${PH}/history`, new URLSearchParams(search))} replace />;
};

const MONITORING_TABS: Record<string, string> = {
  'all-calls': 'all-calls',
  'call-queue': 'queues',
  campaign: 'campaigns',
  department: 'groups',
  'all-extensions': 'people',
};

export const MonitoringRedirect = () => {
  const { pathname } = useLocation();
  const rest = pathname.replace(/^\/monitoring\/?/, '').replace(/\/$/, '');
  /* Extensions and groups are about everyone, not only queue agents. */
  if (rest === 'all-extensions') return <Navigate to={`${PH}/live`} replace />;
  if (rest === 'department') return <Navigate to={`${PH}/live?tab=groups`} replace />;
  const tab = MONITORING_TABS[rest];
  return <Navigate to={tab ? `${CC}/monitoring?tab=${tab}` : `${CC}/monitoring`} replace />;
};

/* Contact centre › Workforce (and its ?tab=) became the Workforce section. */
const WORKFORCE_TABS: Record<string, string> = {
  adherence: `${WF}/adherence`,
  coverage: `${WF}/coverage`,
  schedules: `${WF}/schedules`,
  'time-off': `${WF}/time-off`,
};

export const CcWorkforceRedirect = () => {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const tab = params.get('tab') || 'adherence';
  params.delete('tab');
  return <Navigate to={withQuery(WORKFORCE_TABS[tab] || `${WF}/adherence`, params)} replace />;
};

export const CoachingRedirect = () => <Navigate to={`${CC}/coaching`} replace />;

/* /activity/:id stays a page of its own elsewhere in the app; this is only for
   the Analytics copy of it, which takes the person in the query. */
export const ActivityRedirect = () => {
  const { id } = useParams();
  return <Navigate to={id ? `${PH}/activity?person=${encodeURIComponent(id)}` : `${PH}/activity`} replace />;
};
