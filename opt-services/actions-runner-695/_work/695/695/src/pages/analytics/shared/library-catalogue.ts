import { REPORT_CATALOG, isReportAvailable, type ReportDef } from '@/pages/performance/reports/catalog';
import { PRODUCTS, itemForPath, type AccessLevel, type AnalyticsItem, type ProductKey } from '../nav';

/**
 * The Library's one list of reports.
 *
 * Two sources make it up, de-duplicated:
 *
 *  - every report page in the Analytics menu (nav.ts), and
 *  - the table reports of the old Performance › Reports catalogue
 *    (performance/reports/catalog.ts) that no menu page shows. Those open in
 *    the Library itself, at /analytics/library?report=<id>, with the date
 *    range in the address like every other page.
 *
 * A catalogue report that a menu page now shows (the same builder or the same
 * screen) is not listed twice: it is named under that page's "Includes", and
 * an old ?report=<id> link to it forwards to the page. The catalogue's six
 * reports that have no data source are kept apart, with the reason, so the
 * gap is visible without being offered as something to open.
 */

export const LIBRARY_PATH = '/analytics/library';
export const classicKey = (id: string) => `${LIBRARY_PATH}?report=${id}`;

const PH = '/analytics/phone';
const CC = '/analytics/contact-centre';

/** Catalogue reports a menu page took over: an old link forwards there. */
export const CLASSIC_ALIASES: Record<string, string> = {
  'queue-summary': `${CC}/queues`,
  'queue-service-level-series': `${CC}/queues`,
  'dnis-performance': `${PH}/calls?tab=numbers`,
  'cost-summary': `${PH}/cost`,
  'agent-summary': `${CC}/agents`,
  'call-outcome': `${PH}/calls?tab=outcomes`,
  'repeat-callers': `${PH}/calls?tab=repeat`,
  'script-answers': `${CC}/quality?tab=scripts`,
  'flow-performance': `${CC}/flows`,
  'campaign-performance': `${CC}/outbound`,
  'ai-sentiment-csat': `${CC}/quality`,
  'ai-escalation-risk': `${CC}/quality`,
  'ai-policy-consistency': `${CC}/quality`,
};

/* Workforce is its own product once the Workforce section ships; until then
   its reports sit with Contact centre. */
const WFM = 'wfm' as ProductKey;
const workforceOr = (fallback: ProductKey): ProductKey => (PRODUCTS.some((p) => p.key === WFM) ? WFM : fallback);

const F = 'full' as const;
const S = 'scoped' as const;
const N = 'none' as const;
const MANAGERS: [AccessLevel, AccessLevel, AccessLevel, AccessLevel] = [F, S, S, N];

/* The catalogue reports the Library opens itself. They are built in the
   browser from the call log of the range, so they follow the same role reach
   as the menu pages they sit beside; an agent has their own pages instead. */
const CLASSIC_PLACES: Record<string, { product: ProductKey; gate: string; icon: AnalyticsItem['icon'] }> = {
  'queue-interval': { product: 'cc', gate: 'queue', icon: 'clock' },
  'daily-trend': { product: 'cc', gate: 'queue', icon: 'trend' },
  'abandon-insights': { product: 'cc', gate: 'queue', icon: 'miss' },
  'agent-queue-detail': { product: 'cc', gate: 'queue', icon: 'users' },
  'agent-status-summary': { product: workforceOr('cc'), gate: 'queue', icon: 'clock' },
  'direction-summary': { product: 'phone', gate: 'reports', icon: 'transfer' },
  'media-type': { product: 'phone', gate: 'reports', icon: 'chat' },
  'sentiment-topics': { product: 'cc', gate: 'queue', icon: 'spark' },
  'contact-list-status': { product: 'cc', gate: 'campaign', icon: 'list' },
  'ai-quality-scorecard': { product: 'cc', gate: 'queue', icon: 'star' },
  'ai-interaction-tags': { product: 'cc', gate: 'queue', icon: 'filter' },
};

const ALL_DEFS: ReportDef[] = REPORT_CATALOG.flatMap((g) => g.reports);
export const classicDef = (id: string): ReportDef | undefined => ALL_DEFS.find((r) => r.id === id);

/** The catalogue reports with no data source yet, with why. */
export const UNAVAILABLE_REPORTS = ALL_DEFS.filter((r) => !isReportAvailable(r));

/** The catalogue reports the Library opens itself, shaped like menu items so one access rule reads both. */
export const CLASSIC_ITEMS: AnalyticsItem[] = ALL_DEFS.filter((r) => CLASSIC_PLACES[r.id] && isReportAvailable(r)).map((r) => ({
  id: `classic-${r.id}`,
  path: classicKey(r.id),
  label: r.title.replace(/\s+\(Hourly\)$/, ' by hour'),
  icon: CLASSIC_PLACES[r.id].icon,
  product: CLASSIC_PLACES[r.id].product,
  sub: 'Table reports',
  access: MANAGERS,
  gate: CLASSIC_PLACES[r.id].gate,
  desc: r.description,
}));

export const classicIdOf = (item: AnalyticsItem) => (item.id.startsWith('classic-') ? item.id.slice('classic-'.length) : null);

export interface LibraryDetail {
  /** What the figures count, in a line. */
  measures?: string;
  /** Old catalogue reports this page now shows. */
  includes?: string[];
  /** Report types the server can email on a schedule for this report (report_schedules.report_type). */
  schedule?: string[];
  /** The page offers Export (a CSV made in the browser) from its header. */
  exports?: boolean;
}

/* By item id. A page missing here shows its menu description only. */
export const LIBRARY_DETAILS: Record<string, LibraryDetail> = {
  people: {
    measures: 'Each person now and today (status, schedule, calls, missed, handle time, occupancy, adherence), and one page per person with their calls, performance against the team, queues, schedule, quality, messages, Copilot and meetings',
    exports: true,
  },
  'phone-live': { measures: 'People free, busy or away, and every call in progress with its duration', exports: true },
  'phone-calls': {
    measures: 'Calls by hour and day; answered, missed and voicemail; repeat callers; calls per number',
    includes: ['Call outcome summary', 'Repeat callers', 'DNIS performance'],
    schedule: ['call-volume', 'inbound-calls', 'call-analytics'],
    exports: true,
  },
  'phone-people': { measures: 'Calls made and received, missed calls and talk time per person and group', exports: true },
  'phone-meetings': { measures: 'Meetings held, their length and who attended', exports: true },
  'phone-messages': { measures: 'Texts and faxes sent, received and failed, by day', exports: true },
  'phone-quality': { measures: 'MOS per call, the share of poor calls and the worst calls', exports: true },
  'phone-cost': { measures: 'What calls and texts were charged, by day and by office', includes: ['Cost summary'], exports: true },
  'phone-history': { measures: 'One row per call: when, who, direction, outcome, duration, recording', schedule: ['call-history', 'call-list', 'local-call-list'] },
  'phone-sms': { measures: 'One row per text: when, from, to, status and cost' },
  'phone-fax': { measures: 'One row per fax: when, line, pages and status' },
  'phone-park': { measures: 'Who parked a call, in which slot, who picked it up and how long it waited' },
  'phone-activity': { measures: 'One person’s statuses and calls through the day, in time order' },
  'cc-queues-live': { measures: 'Callers waiting, longest wait and agents free, per queue' },
  'cc-agents-live': { measures: 'Each agent’s status, current call and time in that status' },
  'cc-monitoring': { measures: 'Calls in progress you may listen to, whisper into or join' },
  'cc-callbacks': { measures: 'Callers who kept their place for a call back, and how long they have waited' },
  'cc-campaigns-live': { measures: 'Dialler state, lines in use and abandon rate against the cap' },
  'cc-coaching': { measures: 'Your trainees’ status and calls, with listen and whisper' },
  'cc-queues': {
    measures: 'Offered, answered, abandoned, service level and speed of answer per queue, counted on the server',
    includes: ['Queue summary', 'Service level by interval'],
    schedule: ['call-queue'],
    exports: true,
  },
  'cc-agents': { measures: 'Calls handled, talk time and handle time per agent', includes: ['Agent summary'], schedule: ['agents'] },
  'cc-digital': { measures: 'Conversations handled by people per channel, with response and resolution', exports: true },
  'cc-flows': { measures: 'Entries, key presses and where callers left each menu', includes: ['Flow performance'], exports: true },
  'cc-outbound': { measures: 'Attempts, connects, not reached and abandon rate per campaign', includes: ['Campaign performance'], exports: true },
  'cc-quality': {
    measures: 'AI score per call, sentiment, escalation risk, topics and script answers',
    includes: ['Script answers', 'Sentiment & predicted CSAT', 'Escalation risk', 'Policy & factual consistency'],
  },
  'cc-workforce': { measures: 'Adherence to published schedules, coverage against need, and time off', schedule: ['agent-day', 'agent-breaks'] },
  'wf-rta': { measures: 'Each person’s scheduled activity now against their duty state now, minutes out of adherence and adherence so far today' },
  'wf-adherence': { measures: 'Adherence and conformance per person, and every stretch out of adherence', schedule: ['agent-day'] },
  'wf-occupancy': { measures: 'Busy time over time on duty, and where signed-in time went', schedule: ['agent-day'] },
  'wf-breaks': { measures: 'Breaks by reason, breaks over their allowance, approved time off', schedule: ['agent-breaks'] },
  'wf-schedules': { measures: 'Every person-day of the schedule, published or draft' },
  'wf-coverage': { measures: 'Calls expected from past weeks, the people that need on queue, and the people scheduled, per half hour' },
  'wf-timeoff': { measures: 'Time-off requests, who decided them, and who is off' },
  'ai-live': { measures: 'AI calls and chats in progress, the at-risk ones first' },
  'ai-assistants': { measures: 'Conversations, solved by AI and handed to people, per assistant' },
  'ai-voice': { measures: 'AI calls by day: solved by AI, transferred to a person, hung up during the AI, and average call length' },
  'ai-chat': { measures: 'AI chats by day: solved by AI, handed to a person, time to first answer, and widgets opened with no message' },
  'ai-leads': { measures: 'Callback requests, quotes and appointments the AI collected' },
  'ai-knowledge': { measures: 'Questions the AI could not answer, and how often they came up' },
  'ai-tools': { measures: 'Bookings, tickets and payments the AI carried out, and their results' },
  'ai-guardrails': { measures: 'Answers a safety rule stopped, by rule' },
  'ai-copilot': { measures: 'Suggested replies shown to agents and how many were used' },
  'classic-queue-interval': { measures: 'Queue calls per hour of the day: offered, handled, abandoned, flow-out, abandon %, SL %, ASA, handle time and talk' },
  'classic-daily-trend': { measures: 'Every call per day: offered, handled, abandoned, flow-out, abandon %, SL %, ASA, handle time and talk' },
  'classic-abandon-insights': { measures: 'Abandoned queue calls per queue by how long the caller waited (0–10 s, 10–30 s, 30–60 s, 60 s+), and the longest wait' },
  'classic-agent-queue-detail': { measures: 'Queue calls handled, handle time and talk per agent and queue' },
  'classic-agent-status-summary': { measures: 'Per agent: signed-in, on-duty, on-call and wrap-up time, breaks by reason, and occupancy', schedule: ['agent-day'] },
  'classic-direction-summary': { measures: 'Incoming against outgoing calls: offered, handled, abandoned, SL %, handle time and talk' },
  'classic-media-type': { measures: 'Calls against texts: interactions, incoming, outgoing, handle time and cost' },
  'classic-sentiment-topics': { measures: 'AI-scored interactions per detected topic or intent, and each one’s share' },
  'classic-contact-list-status': { measures: 'Each lead and contact list: its records, where it came from and when it was made' },
  'classic-ai-quality-scorecard': { measures: 'Per AI-scored interaction: resolved, policy followed, factual consistency, escalation risk and predicted CSAT' },
  'classic-ai-interaction-tags': { measures: 'The topic and intent labels the AI gave each interaction, to filter trends by' },
};

/** Menu pages that are reports (in a product, or People), not editors opened from another page. */
export const menuReports = (items: AnalyticsItem[]) =>
  items.filter((item) => (item.product || item.report) && !item.hidden && !item.editor);

/** The Library entry a favourite or recent key names, if any. */
export const libraryItemFor = (key: string): AnalyticsItem | undefined => {
  if (key.startsWith(`${LIBRARY_PATH}?`)) {
    const id = new URLSearchParams(key.slice(LIBRARY_PATH.length + 1)).get('report') || '';
    return CLASSIC_ITEMS.find((item) => item.id === `classic-${id}`);
  }
  const item = itemForPath(key);
  return item && item.path === key ? item : undefined;
};

/** The key a page is remembered by: the report page's path, or the Library report it shows. */
export const libraryKeyFor = (pathname: string, search: string): string | null => {
  if (pathname === LIBRARY_PATH) {
    const id = new URLSearchParams(search).get('report') || '';
    return CLASSIC_ITEMS.some((item) => item.id === `classic-${id}`) ? classicKey(id) : null;
  }
  const item = itemForPath(pathname);
  return item?.product || item?.report ? item.path : null;
};

/** What a page is called, for a saved view or an export record. */
export const libraryLabelFor = (pathname: string, search: string, own = false): string => {
  const key = libraryKeyFor(pathname, search);
  const item = (key && libraryItemFor(key)) || itemForPath(pathname);
  if (!item) return 'Report';
  return (own && item.ownLabel) || item.label;
};

/** Sub-sections inside a product: Live, Activity, Records… */
export const kindOf = (item: AnalyticsItem) =>
  item.sub === 'Live'
    ? { key: 'live', label: 'LIVE', words: 'Live: right now' }
    : item.sub === 'Records'
      ? { key: 'rec', label: 'RECORDS', words: 'Records: one row each' }
      : { key: 'hist', label: 'HISTORY', words: 'History: over a date range' };
