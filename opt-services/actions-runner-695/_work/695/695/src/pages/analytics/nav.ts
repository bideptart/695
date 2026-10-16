import type { McmIconName } from '@/components/mcm/icons';

/**
 * The Analytics menu, by product.
 *
 * Analytics used to be three products stacked together - the Performance rail
 * (16 views on one page), a catalogue of 30 reports behind a button, and an
 * older /reports section that no menu linked to. It is now one menu cut the
 * way 695 is sold: Business Phone (UCaaS), Contact centre (CCaaS) and Captain
 * (AI), each with the same live / history / records order inside it, plus the
 * shared Overview, Dashboards, Library and Settings.
 *
 * Everything that decides what a person sees reads this one list: the sidebar,
 * the route guard, the header search and the Library. `access` is the most a
 * role may see; the server still scopes the data.
 */

export type ProductKey = 'phone' | 'cc' | 'captain';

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
];

const F = 'full' as const;
const S = 'scoped' as const;
const O = 'own' as const;
const N = 'none' as const;

const A = '/analytics';
const PH = `${A}/phone`;
const CC = `${A}/contact-centre`;
const AI = `${A}/captain`;

/* Captain's voice-call and lead lists come straight from captain-api, which
   does not scope by role yet, so only the account owner sees them for now. */
export const ANALYTICS_ITEMS: AnalyticsItem[] = [
  { id: 'overview', path: A, label: 'Overview', ownLabel: 'My day', icon: 'home', access: [F, S, S, O], desc: 'Today at a glance, with what needs attention' },
  { id: 'dashboards', path: `${A}/dashboards`, label: 'Dashboards', icon: 'grid', access: [F, S, S, O], planned: true, desc: 'Your own boards of report widgets, by section' },

  // Business Phone
  { id: 'phone-live', path: `${PH}/live`, label: 'Calls & presence', icon: 'eye', product: 'phone', sub: 'Live', access: [F, S, S, N], gate: 'monitoring', desc: 'Who is free or busy, and every call in progress' },
  { id: 'phone-calls', path: `${PH}/calls`, label: 'Calls & numbers', icon: 'phone', product: 'phone', sub: 'Activity', access: [F, S, S, N], gate: 'reports', desc: 'All calls by hour and day, outcomes, repeat callers, numbers' },
  { id: 'phone-people', path: `${PH}/people`, label: 'People & groups', ownLabel: 'My usage', icon: 'users', product: 'phone', sub: 'Activity', access: [F, S, S, O], gate: 'reports', planned: true, desc: 'Calls, missed calls and talk time per person and group' },
  { id: 'phone-meetings', path: `${PH}/meetings`, label: 'Meetings', ownLabel: 'My meetings', icon: 'video', product: 'phone', sub: 'Activity', access: [F, S, S, O], gate: 'video', planned: true, desc: 'Video meetings held, time and attendance' },
  { id: 'phone-messages', path: `${PH}/messages`, label: 'Messages & fax', ownLabel: 'My messages', icon: 'chat', product: 'phone', sub: 'Activity', access: [F, S, S, O], gate: 'reports', planned: true, desc: 'Text messages and faxes sent, received and failed' },
  { id: 'phone-quality', path: `${PH}/quality`, label: 'Call quality', icon: 'target', product: 'phone', sub: 'Activity', access: [F, S, S, N], gate: 'reports', planned: true, desc: 'How calls sounded: MOS, poor calls, worst calls' },
  { id: 'phone-cost', path: `${PH}/cost`, label: 'Usage & cost', icon: 'trend', product: 'phone', sub: 'Activity', access: [F, S, N, N], gate: 'reports', planned: true, desc: 'What calls and texts cost, by day and office' },
  { id: 'phone-history', path: `${PH}/history`, label: 'Call history', ownLabel: 'My calls', icon: 'list', product: 'phone', sub: 'Records', access: [F, S, S, O], gate: 'reports', desc: 'Every call: play, transcript, call back' },
  { id: 'phone-sms', path: `${PH}/sms`, label: 'SMS log', ownLabel: 'My SMS', icon: 'chat', product: 'phone', sub: 'Records', access: [F, S, S, O], gate: 'sms', desc: 'Every text sent and received' },
  { id: 'phone-fax', path: `${PH}/fax`, label: 'Fax log', ownLabel: 'My faxes', icon: 'note', product: 'phone', sub: 'Records', access: [F, S, S, O], gate: 'fax', desc: 'Every fax sent and received' },
  { id: 'phone-park', path: `${PH}/park`, label: 'Call park log', icon: 'park', product: 'phone', sub: 'Records', access: [F, S, S, N], gate: 'reports', desc: 'Who parked a call and who picked it up' },
  { id: 'phone-activity', path: `${PH}/activity`, label: 'Activity timeline', ownLabel: 'My activity', icon: 'clock', product: 'phone', sub: 'Records', access: [F, S, S, O], desc: 'A person’s status and calls through the day' },

  // Contact centre
  { id: 'cc-queues-live', path: `${CC}/queues-live`, label: 'Queues', ownLabel: 'My queues', icon: 'list', product: 'cc', sub: 'Live', access: [F, S, S, O], gate: 'queue', desc: 'Waiting callers, longest wait, who is free' },
  { id: 'cc-agents-live', path: `${CC}/agents-live`, label: 'Agents', icon: 'users', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'queue', desc: 'Status, current call and duty for every agent' },
  { id: 'cc-monitoring', path: `${CC}/monitoring`, label: 'Monitoring', icon: 'headset', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'monitoring', desc: 'Listen, whisper or join calls in progress' },
  { id: 'cc-callbacks', path: `${CC}/callbacks`, label: 'Callbacks', icon: 'refresh', product: 'cc', sub: 'Live', access: [F, S, S, O], gate: 'queue', desc: 'Callers waiting to be called back' },
  { id: 'cc-campaigns-live', path: `${CC}/campaigns-live`, label: 'Campaigns', icon: 'mega', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'campaign', desc: 'Dialler health and abandon rate against the cap' },
  { id: 'cc-coaching', path: `${CC}/coaching`, label: 'Coaching', icon: 'user', product: 'cc', sub: 'Live', access: [F, S, S, N], gate: 'coach', desc: 'Your trainees’ status, with listen and whisper' },
  { id: 'cc-queues', path: `${CC}/queues`, label: 'Queues', icon: 'chart', product: 'cc', sub: 'Performance', access: [F, S, S, N], gate: 'queue', desc: 'Offered, answered, abandoned and service level per queue' },
  { id: 'cc-agents', path: `${CC}/agents`, label: 'Agents', ownLabel: 'My performance', icon: 'user', product: 'cc', sub: 'Performance', access: [F, S, S, O], gate: 'queue', desc: 'Calls, talk time and handle time per person' },
  { id: 'cc-digital', path: `${CC}/digital`, label: 'Digital channels', ownLabel: 'My conversations', icon: 'inbox', product: 'cc', sub: 'Performance', access: [F, S, S, O], gate: 'inbox', planned: true, desc: 'WhatsApp, email, web chat and SMS handled by people' },
  { id: 'cc-flows', path: `${CC}/flows`, label: 'IVR flows', icon: 'route', product: 'cc', sub: 'Performance', access: [F, S, N, N], gate: 'ivr', desc: 'Entries, key presses and drop-off per menu' },
  { id: 'cc-outbound', path: `${CC}/outbound`, label: 'Outbound', icon: 'arrow-out', product: 'cc', sub: 'Performance', access: [F, S, S, N], gate: 'campaign', planned: true, desc: 'Campaign attempts, connects and abandon rate' },
  { id: 'cc-quality', path: `${CC}/quality`, label: 'Quality', ownLabel: 'My scorecard', icon: 'star', product: 'cc', sub: 'Quality & workforce', access: [F, S, S, O], gate: 'queue', desc: 'AI scores for calls, topics and script answers' },
  { id: 'cc-workforce', path: `${CC}/workforce`, label: 'Workforce', ownLabel: 'My adherence', icon: 'cal', product: 'cc', sub: 'Quality & workforce', access: [F, S, S, O], gate: 'queue', desc: 'Adherence to schedules and staffing coverage' },

  // Captain
  { id: 'ai-live', path: `${AI}/live`, label: 'AI conversations', icon: 'eye', product: 'captain', sub: 'Live', access: [F, S, S, N], desc: 'Live AI calls and chats, at-risk ones first' },
  { id: 'ai-assistants', path: `${AI}/assistants`, label: 'Assistants', icon: 'spark', product: 'captain', sub: 'Performance', access: [F, S, S, N], needs: 'captain-reports', desc: 'Conversations, solved by AI and hand-overs per assistant' },
  { id: 'ai-voice', path: `${AI}/voice`, label: 'Voice AI calls', icon: 'phone', product: 'captain', sub: 'Performance', access: [F, N, N, N], desc: 'Calls answered by AI and what happened next' },
  { id: 'ai-chat', path: `${AI}/chat`, label: 'Chat & widget', icon: 'chat', product: 'captain', sub: 'Performance', access: [F, S, S, N], needs: 'captain-reports', desc: 'Website and messaging chats answered by AI' },
  { id: 'ai-leads', path: `${AI}/leads`, label: 'Leads & forms', icon: 'note', product: 'captain', sub: 'Performance', access: [F, N, N, N], desc: 'Callback requests, quotes and appointments collected' },
  { id: 'ai-knowledge', path: `${AI}/knowledge`, label: 'Knowledge gaps', icon: 'book', product: 'captain', sub: 'Knowledge & safety', access: [F, S, S, N], needs: 'captain-knowledge', desc: 'Questions the AI could not answer' },
  { id: 'ai-tools', path: `${AI}/tools`, label: 'Actions & tools', icon: 'bolt', product: 'captain', sub: 'Knowledge & safety', access: [F, N, N, N], needs: 'captain-tools', desc: 'Bookings, tickets and payments done by the AI' },
  { id: 'ai-guardrails', path: `${AI}/guardrails`, label: 'Guardrails', icon: 'shield', product: 'captain', sub: 'Knowledge & safety', access: [F, S, N, N], needs: 'captain-guardrails', desc: 'When safety rules stopped an answer' },
  { id: 'ai-copilot', path: `${AI}/copilot`, label: 'Copilot for agents', ownLabel: 'My Copilot', icon: 'brain', product: 'captain', sub: 'Copilot', access: [F, S, S, O], needs: 'captain-copilot', desc: 'Suggested replies shown and used' },

  // Library and Settings
  { id: 'lib-all', path: `${A}/library`, label: 'All reports', icon: 'book', sub: 'Library', access: [F, S, S, O], desc: 'Every report you can open, searchable' },
  { id: 'lib-saved', path: `${A}/library/saved`, label: 'My saved views', icon: 'star', sub: 'Library', access: [O, O, O, O], planned: true, desc: 'Reports saved with your filters' },
  { id: 'lib-scheduled', path: `${A}/library/scheduled`, label: 'Scheduled & exports', icon: 'send', sub: 'Library', access: [F, O, O, N], desc: 'Reports emailed on a schedule' },
  { id: 'set-definitions', path: `${A}/settings/definitions`, label: 'Definitions & targets', icon: 'sliders', sub: 'Settings', access: [F, S, S, N], desc: 'Goals and formulas every page uses' },
];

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
