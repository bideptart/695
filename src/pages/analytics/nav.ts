import type { McmIconName } from '@/components/mcm/icons';

/**
 * The Analytics menu, by product.
 *
 * Analytics used to be three products stacked together - the Performance rail
 * (16 views on one page), a catalogue of 30 reports behind a button, and an
 * older /reports section that no menu linked to. It is now one menu cut the
 * way 695 is sold: Business Phone (UCaaS), Contact centre (CCaaS), Captain
 * (AI) and Workforce (WFM, part of Contact centre), each with the same live /
 * history / records order inside it, plus the shared Overview, Dashboards,
 * Library and Settings.
 *
 * Everything that decides what a person sees reads this one list: the sidebar,
 * the route guard, the header search and the Library. `access` is the most a
 * role may see; the server still scopes the data.
 */

export type ProductKey = 'phone' | 'cc' | 'captain' | 'wfm';

/** What a role may see on a page. `none` keeps it out of the menu. */
export type AccessLevel = 'full' | 'scoped' | 'own' | 'none';

/** Reach, as src/lib/role-model.ts ROLE_REACH names it. */
export type Reach = 'company' | 'location' | 'group' | 'self';

export interface AnalyticsItem {
  id: string;
  path: string;
  label: string;
  /** The label an agent sees, where the page shows only their own figures. */
  ownLabel?: string;
  icon: McmIconName;
  product?: ProductKey;
  /** Sub-section inside a product: Live, Activity, Records, Performance... */
  sub?: string;
  /** Access by reach, in the order company, location, group, self. */
  access: [AccessLevel, AccessLevel, AccessLevel, AccessLevel];
  /** A plan or permission check on top of the role, read from plan_features. */
  gate?: string;
  /** A backend capability the page cannot work without (see capabilities.ts). */
  needs?: string;
  /** One-line description for the Library and the header search. */
  desc: string;
  /** Not in this release yet: kept out of the menu and the routes refuse it. */
  planned?: boolean;
  /** A page that opens from another page (an editor), not from the menu, the
      Library or the search. Its route and access rules still apply. */
  hidden?: boolean;
  /** An editor (it writes, it does not report): in the menu, but not listed in the Library. */
  editor?: boolean;
  /** A report page outside the products (People): listed in the Library, can be a favourite. */
  report?: boolean;
}

export interface Product {
  key: ProductKey;
  label: string;
  tag: string;
  icon: McmIconName;
  /** Plan check for the whole product. */
  gate: string;
}

export const PRODUCTS: Product[] = [
  { key: 'phone', label: 'Business Phone', tag: 'UCaaS', icon: 'phone', gate: 'product.phone' },
  { key: 'cc', label: 'Contact centre', tag: 'CCaaS', icon: 'headset', gate: 'product.cc' },
  { key: 'captain', label: 'Captain', tag: 'AI', icon: 'spark', gate: 'product.captain' },
  /* Workforce has no plan or add-on of its own: it shows whenever Contact centre does. */
  { key: 'wfm', label: 'Workforce', tag: 'WFM', icon: 'wfm', gate: 'product.cc' },
];

const F = 'full' as const;
const S = 'scoped' as const;
const O = 'own' as const;
const N = 'none' as const;

const A = '/analytics';
const PH = `${A}/phone`;
const CC = `${A}/contact-centre`;
const AI = `${A}/captain`;
const WF = `${A}/workforce`;

/* Captain's voice-call and lead lists come straight from captain-api, which
   does not scope by role yet, so only the account owner sees them for now. */
export const ANALYTICS_ITEMS: AnalyticsItem[] = [
  { id: 'overview', path: A, label: 'Overview', ownLabel: 'My day', icon: 'home', access: [F, S, S, O], desc: 'Today at a glance, with what needs attention' },
  { id: 'dashboards', path: `${A}/dashboards`, label: 'Dashboards', icon: 'grid', access: [F, S, S, O], desc: 'Your own boards of report widgets, by section' },
  /* People: everyone in scope now and today, and each person's own reports
     (/analytics/people/<user>). An agent gets only their own, as My reports. */
  { id: 'people', path: `${A}/people`, label: 'People', ownLabel: 'My reports', icon: 'users', access: [F, S, S, O], gate: 'reports', report: true, desc: 'Everyone in your scope now and today; open a person for their own reports' },

  // Business Phone
  { id: 'phone-live', path: `${PH}/live`, label: 'Calls & presence', icon: 'eye', product: 'phone', sub: 'Live', access: [F, S, S, N], gate: 'monitoring', desc: 'Who is free or busy, and every call in progress' },
  { id: 'phone-calls', path: `${PH}/calls`, label: 'Calls & numbers', icon: 'phone', product: 'phone', sub: 'Activity', access: [F, S, S, N], gate: 'reports', desc: 'All calls by hour and day, outcomes, repeat callers, numbers' },
  { id: 'phone-people', path: `${PH}/people`, label: 'People & groups', ownLabel: 'My usage', icon: 'users', product: 'phone', sub: 'Activity', access: [F, S, S, O], gate: 'reports', desc: 'Calls, missed calls and talk time per person and group' },
  { id: 'phone-meetings', path: `${PH}/meetings`, label: 'Meetings', ownLabel: 'My meetings', icon: 'video', product: 'phone', sub: 'Activity', access: [F, S, S, O], gate: 'video', desc: 'Video meetings held, time and attendance' },
  { id: 'phone-messages', path: `${PH}/messages`, label: 'Messages & fax', ownLabel: 'My messages', icon: 'chat', product: 'phone', sub: 'Activity', access: [F, S, S, O], gate: 'reports', desc: 'Text messages and faxes sent, received and failed' },
  { id: 'phone-quality', path: `${PH}/quality`, label: 'Call quality', icon: 'target', product: 'phone', sub: 'Activity', access: [F, S, S, N], gate: 'reports', desc: 'How calls sounded: MOS, poor calls, worst calls' },
  { id: 'phone-cost', path: `${PH}/cost`, label: 'Usage & cost', icon: 'trend', product: 'phone', sub: 'Activity', access: [F, S, N, N], gate: 'reports', desc: 'What calls and texts cost, by day and office' },
  { id: 'phone-history', path: `${PH}/history`, label: 'Call history', ownLabel: 'My calls', icon: 'list', product: 'phone', sub: 'Records', access: [F, S, S, O], gate: 'reports', desc: 'Every call: play, transcript, call back' },
  { id: 'phone-sms', path: `${PH}/sms`, label: 'SMS log', ownLabel: 'My SMS', icon: 'chat', product: 'phone', sub: 'Records', access: [F, S, S, O], gate: 'sms', desc: 'Every text sent and received' },
  { id: 'phone-fax', path: `${PH}/fax`, label: 'Fax log', ownLabel: 'My faxes', icon: 'note', product: 'phone', sub: 'Records', access: [F, S, S, O], gate: 'fax', desc: 'Every fax sent and received' },
  { id: 'phone-park', path: `${PH}/park`, label: 'Call park log', icon: 'park', product: 'phone', sub: 'Records', access: [F, S, S, N], gate: 'reports', desc: 'Who parked a call and who picked it up' },
  { id: 'phone-activity', path: `${PH}/activity`, label: 'Activity timeline', ownLabel: 'My activity', icon: 'clock', product: 'phone', sub: 'Records', access: [F, S, S, O], desc: 'A person’s status and calls through the day' },

  // Contact centre
  { id: 'cc-queues-live', path: `${CC}/queues-live`, label: 'Queues now', ownLabel: 'My queues now', icon: 'list', product: 'cc', sub: 'Live', access: [F, S, S, O], gate: 'queue', desc: 'Waiting callers, longest wait, who is free' },
  { id: 'cc-agents-live', path: `${CC}/agents-live`, label: 'Agents now', icon: 'users', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'queue', desc: 'Status, current call and duty for every agent' },
  { id: 'cc-monitoring', path: `${CC}/monitoring`, label: 'Monitoring', icon: 'headset', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'monitoring', desc: 'Listen, whisper or join calls in progress' },
  { id: 'cc-callbacks', path: `${CC}/callbacks`, label: 'Callbacks', icon: 'refresh', product: 'cc', sub: 'Live', access: [F, S, S, O], gate: 'queue', desc: 'Callers waiting to be called back' },
  { id: 'cc-campaigns-live', path: `${CC}/campaigns-live`, label: 'Campaigns now', icon: 'mega', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'campaign', desc: 'Dialler health and abandon rate against the cap' },
  { id: 'cc-coaching', path: `${CC}/coaching`, label: 'Coaching', icon: 'user', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'coach', desc: 'Your trainees’ status, with listen and whisper' },
  { id: 'cc-queues', path: `${CC}/queues`, label: 'Queue performance', icon: 'chart', product: 'cc', sub: 'Performance', access: [F, S, S, N], gate: 'queue', desc: 'Offered, answered, abandoned and service level per queue' },
  { id: 'cc-agents', path: `${CC}/agents`, label: 'Agent performance', ownLabel: 'My performance', icon: 'user', product: 'cc', sub: 'Performance', access: [F, S, S, O], gate: 'queue', desc: 'Calls, talk time and handle time per person' },
  { id: 'cc-digital', path: `${CC}/digital`, label: 'Digital channels', ownLabel: 'My conversations', icon: 'inbox', product: 'cc', sub: 'Performance', access: [F, S, S, O], gate: 'inbox', desc: 'WhatsApp, email, web chat and SMS handled by people' },
  { id: 'cc-flows', path: `${CC}/flows`, label: 'IVR flows', icon: 'route', product: 'cc', sub: 'Performance', access: [F, S, N, N], gate: 'ivr', desc: 'Entries, key presses and drop-off per menu' },
  { id: 'cc-outbound', path: `${CC}/outbound`, label: 'Outbound campaigns', icon: 'arrow-out', product: 'cc', sub: 'Performance', access: [F, S, S, N], gate: 'campaign', desc: 'Campaign attempts, connects and abandon rate' },
  { id: 'cc-quality', path: `${CC}/quality`, label: 'Quality', ownLabel: 'My scorecard', icon: 'star', product: 'cc', sub: 'Quality', access: [F, S, S, O], gate: 'queue', desc: 'AI scores for calls, topics and script answers' },

  // Captain
  { id: 'ai-live', path: `${AI}/live`, label: 'AI conversations', icon: 'eye', product: 'captain', sub: 'Live', access: [F, S, S, N], desc: 'Live AI calls and chats, at-risk ones first' },
  { id: 'ai-assistants', path: `${AI}/assistants`, label: 'Assistants', icon: 'spark', product: 'captain', sub: 'Performance', access: [F, S, S, N], needs: 'captain-reports', desc: 'Conversations, solved by AI and hand-overs per assistant' },
  { id: 'ai-voice', path: `${AI}/voice`, label: 'Voice AI calls', icon: 'phone', product: 'captain', sub: 'Performance', access: [F, N, N, N], desc: 'Calls answered by AI and what happened next' },
  { id: 'ai-chat', path: `${AI}/chat`, label: 'Chat & widget', icon: 'chat', product: 'captain', sub: 'Performance', access: [F, N, N, N], needs: 'captain-reports', desc: 'Website and messaging chats answered by AI' },
  { id: 'ai-leads', path: `${AI}/leads`, label: 'Leads & forms', icon: 'note', product: 'captain', sub: 'Performance', access: [F, N, N, N], desc: 'Callback requests, quotes and appointments collected' },
  { id: 'ai-knowledge', path: `${AI}/knowledge`, label: 'Knowledge gaps', icon: 'book', product: 'captain', sub: 'Knowledge & safety', access: [F, N, N, N], needs: 'captain-knowledge', desc: 'Questions the AI could not answer' },
  { id: 'ai-tools', path: `${AI}/tools`, label: 'Actions & tools', icon: 'bolt', product: 'captain', sub: 'Knowledge & safety', access: [F, N, N, N], needs: 'captain-tools', desc: 'Bookings, tickets and payments done by the AI' },
  { id: 'ai-guardrails', path: `${AI}/guardrails`, label: 'Guardrails', icon: 'shield', product: 'captain', sub: 'Knowledge & safety', access: [F, S, N, N], needs: 'captain-guardrails', desc: 'When safety rules stopped an answer' },
  { id: 'ai-copilot', path: `${AI}/copilot`, label: 'Copilot for agents', ownLabel: 'My Copilot', icon: 'brain', product: 'captain', sub: 'Copilot', access: [F, S, S, O], needs: 'captain-copilot', desc: 'Suggested replies shown and used' },

  // Workforce (part of Contact centre: same plan check, same queue permission)
  { id: 'wf-rta', path: `${WF}/real-time`, label: 'Real-time adherence', ownLabel: 'My adherence now', icon: 'radio', product: 'wfm', sub: 'Live', access: [F, S, S, O], gate: 'queue', desc: 'Who is off their published schedule right now, and for how long' },
  { id: 'wf-adherence', path: `${WF}/adherence`, label: 'Adherence & conformance', ownLabel: 'My adherence', icon: 'target', product: 'wfm', sub: 'Performance', access: [F, S, S, O], gate: 'queue', desc: 'Adherence, conformance and every stretch out of adherence' },
  { id: 'wf-occupancy', path: `${WF}/occupancy`, label: 'Occupancy & productive time', ownLabel: 'My occupancy', icon: 'gauge', product: 'wfm', sub: 'Performance', access: [F, S, S, O], gate: 'queue', desc: 'How busy people were while on duty, and where signed-in time went' },
  { id: 'wf-breaks', path: `${WF}/breaks`, label: 'Breaks & time away', ownLabel: 'My breaks', icon: 'pause', product: 'wfm', sub: 'Performance', access: [F, S, S, O], gate: 'queue', desc: 'Breaks by reason, breaks over their allowance, and approved time off' },
  { id: 'wf-schedules', path: `${WF}/schedules`, label: 'Schedules', ownLabel: 'My schedule', icon: 'cal', product: 'wfm', sub: 'Planning', access: [F, S, S, O], gate: 'queue', desc: 'Every person-day by day or week, published or draft' },
  { id: 'wf-coverage', path: `${WF}/coverage`, label: 'Coverage & staffing', icon: 'users', product: 'wfm', sub: 'Planning', access: [F, S, S, N], gate: 'queue', desc: 'People scheduled on queue against people needed, every half hour' },
  { id: 'wf-timeoff', path: `${WF}/time-off`, label: 'Time off', ownLabel: 'My time off', icon: 'sun', product: 'wfm', sub: 'Planning', access: [F, S, S, O], gate: 'queue', desc: 'Time-off requests, who decided, and who is off' },
  /* The schedule and time-off editors (the screens that used to be Contact
     centre › Workforce's Schedules and Time off tabs), opened from Schedules
     and Time off and from the menu, so the menu shows where you are while
     editing. An editor, not a report: the Library does not list it. */
  { id: 'wf-manage', path: `${WF}/manage`, label: 'Edit schedules & time off', ownLabel: 'Request time off', icon: 'sliders', product: 'wfm', sub: 'Planning', access: [F, S, S, O], gate: 'queue', editor: true, desc: 'Write and publish schedules; ask for and decide time off' },

  // Library and Settings
  { id: 'lib-all', path: `${A}/library`, label: 'All reports', icon: 'book', sub: 'Library', access: [F, S, S, O], desc: 'Every report you can open, searchable' },
  { id: 'lib-saved', path: `${A}/library/saved`, label: 'My saved views', icon: 'star', sub: 'Library', access: [O, O, O, O], desc: 'Reports saved with your filters' },
  { id: 'lib-scheduled', path: `${A}/library/scheduled`, label: 'Scheduled & exports', icon: 'send', sub: 'Library', access: [F, O, O, N], desc: 'Reports emailed on a schedule' },
  { id: 'set-definitions', path: `${A}/settings/definitions`, label: 'Targets & settings', icon: 'sliders', sub: 'Settings', access: [F, S, S, N], desc: 'Goals and thresholds the reports judge figures against' },
];

/** The name a page goes by in the menu: an agent's own-figures name where there is one. */
export const navLabel = (id: string, own = false): string => {
  const item = ANALYTICS_ITEMS.find((i) => i.id === id);
  return item ? (own && item.ownLabel) || item.label : '';
};

export const ITEM_BY_ID: Record<string, AnalyticsItem> = Object.fromEntries(
  ANALYTICS_ITEMS.map((item) => [item.id, item]),
);

const REACH_INDEX: Record<Reach, number> = { company: 0, location: 1, group: 2, self: 3 };
export const accessFor = (item: AnalyticsItem, reach: Reach): AccessLevel => item.access[REACH_INDEX[reach]];

/** Sub-sections in menu order, per product. */
export const subsOf = (product: ProductKey): string[] =>
  Array.from(new Set(ANALYTICS_ITEMS.filter((item) => item.product === product).map((item) => item.sub as string)));

/** The item a path belongs to - the longest matching path wins. */
export const itemForPath = (pathname: string): AnalyticsItem | undefined =>
  [...ANALYTICS_ITEMS]
    .filter((item) => pathname === item.path || pathname.startsWith(`${item.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
