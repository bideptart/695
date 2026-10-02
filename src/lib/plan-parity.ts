/* Feature rows mirroring the reference comparison, mapped onto our own
   plan_features keys. A row with neither a module nor an add-on is one we
   genuinely do not have, and reads as a dash on every plan.

   There is one set of rows per product. Until now there was only one set, the
   business-phone one, and it was shown under every tab - so a visitor on the
   contact-centre tab was comparing three contact-centre plans on rows about
   fax, ring groups and meeting whiteboards, and never saw a queue. Each
   product now answers with its own rows; a product with no set of its own
   still falls back to the business-phone one, which is what it had before. */
export interface ParityRow {
  label: string;
  module?: string;
  access?: string;
  gap?: boolean;
  always?: boolean;
  field?: string;
  addon?: string;
  /* Sold only as an add-on, never part of a plan: the row is not read off the
     plan's feature flags at all. `rateCard` names the plan column the add-on
     needs before it can be sold on that plan; a record that says in so many
     words it has none gets a dash. See `soldSeparatelyCell`. */
  soldSeparately?: boolean;
  rateCard?: string;
  /* An allowance column on the record, printed as a number. Blank or zero is a
     dash on a priced plan - the plan does not include it - and "As agreed" on a
     quoted one, where a blank means nobody typed a figure into a record that is
     never bought through the checkout. Same rule, same words, as the spec rows
     in plan-compare.ts. */
  count?: string;
  /* A per-unit charge on the record: `rate` names the column, `unit` the words
     after the money. Follows the same blank rule as `count`. */
  rate?: string;
  unit?: string;
}
export interface ParitySection { key: string; title: string; rows: ParityRow[] }

/* The business-phone comparison. Also the fallback for any product that has
   no rows of its own. */
export const PARITY_SECTIONS: ParitySection[] = [
  {
    key: 'business_phone_system',
    title: 'Business phone system',
    rows: [
      { label: 'Unlimited calling', module: 'advance_call_management' },
      /* Fax is never part of a seat plan (docs/FAX-LICENCE-MODEL.md): it is a
         licence per fax line, an add-on on every plan that has fax rates. This
         row used to read the plan's `messages.access.FAX` flag and print a
         tick where it was on - "included" - beside an Add-ons page that sells
         the same company a licence. A plan record can still carry that flag
         from before the licence model; it does not make fax part of the plan. */
      { label: 'Internet fax', addon: 'fax', soldSeparately: true, rateCard: 'fax_rate_card_uuid' },
      { label: 'HD voice', module: 'advance_call_management' },
      { label: 'Business phone numbers (per seat)', module: 'virtual_numbers' },
      { label: 'Additional numbers', module: 'virtual_numbers', addon: 'extra_number' },
      { label: 'Multi-level auto attendant (IVR)', module: 'phone_system_action', access: 'IVR' },
      { label: 'Visual voicemail', module: 'advance_call_management' },
      { label: 'Extensions', gap: true },
      { label: 'Toll-free number support', module: 'virtual_numbers', addon: 'toll_free' },
      { label: 'Groups and ring groups', module: 'phone_system_action', access: 'DEPARTMENT' },
      { label: 'Hold queues', module: 'phone_system_action', access: 'QUEUE' },
      { label: 'Custom call routing', module: 'phone_system_action' },
      { label: 'Call forwarding to other devices', module: 'advance_call_management' },
      { label: 'Three-way calling', module: 'advance_call_management', access: 'CONFERENCE' },
      { label: 'Exec-assistant pairings', gap: true },
      { label: 'Call recording', module: 'advance_call_management', access: 'RECORDING' },
      { label: 'Automatic spam call detection', addon: 'spam_watch' },
      { label: 'Number porting', module: 'virtual_numbers', addon: 'porting' },
      { label: 'Number forwarding', module: 'advance_call_management' },
      { label: 'Switch calls between devices', gap: true },
      { label: 'Contact syncing', module: 'contact' },
      { label: 'Personal working hours', module: 'settings' },
      { label: 'Seat minimums', field: 'min_seats' },
      { label: 'Locations, each with its own address and hours', module: 'account_setting', access: 'SITE' },
    ],
  },
  {
    key: 'messaging',
    title: 'Messaging',
    rows: [
      { label: 'SMS, MMS and team messaging', module: 'messages', access: 'SMS' },
      { label: 'Internal and external SMS', module: 'messages', access: 'SMS' },
      { label: 'Audio chat rooms', gap: true },
      { label: 'Topic-based team messaging', module: 'chat', access: 'TEAM_MESSAGE' },
      { label: 'Message threading', module: 'chat', access: 'TEAM_MESSAGE' },
      { label: 'File sharing', module: 'chat', access: 'UPLOAD_FILES' },
      { label: 'Search files and messages', module: 'chat' },
      { label: 'Message retention policy', module: 'settings' },
      { label: 'Message data export', module: 'reports' },
    ],
  },
  {
    key: 'meetings',
    title: 'Meetings',
    rows: [
      { label: 'Unlimited meetings', module: 'video', access: 'CONFERENCING' },
      { label: 'Number of participants', module: 'video' },
      { label: 'Maximum meeting length', module: 'video' },
      { label: 'HD video and audio', module: 'video' },
      { label: 'Desktop and mobile screen sharing', module: 'video', access: 'SCREEN_SHARING' },
      { label: 'Personal meeting ID', module: 'video' },
      { label: 'Join from the browser, no download', module: 'video' },
      { label: 'Meeting dial-in (PSTN)', gap: true },
      { label: 'Telephone dial-in', gap: true },
      { label: 'Desktop and mobile apps', module: 'video' },
      { label: 'Audio recordings', module: 'video', access: 'RECORDING' },
      { label: 'Screen and video recordings', module: 'video', access: 'RECORDING' },
      { label: 'Large meetings', addon: 'large_meeting' },
      { label: 'In-meeting chat', module: 'video', access: 'CHAT' },
      { label: 'Waiting room', gap: true },
      { label: 'Whiteboarding', gap: true },
      { label: 'Schedule from your calendar', gap: true },
      { label: 'Virtual backgrounds', gap: true },
      { label: 'Meeting room devices', addon: 'room_device' },
    ],
  },
  {
    key: 'built_in_ai_analytics',
    title: 'Built-in AI and analytics',
    rows: [
      { label: 'Real-time call transcription', module: 'advance_call_management', access: 'TRANSCRIPTION', addon: 'ai' },
      { label: 'Meeting transcription', module: 'video', access: 'TRANSCRIPTION', addon: 'ai' },
      { label: 'Voicemail transcription', gap: true },
      { label: 'Real-time analytics and reporting', module: 'reports' },
      { label: 'Call quality reports', module: 'monitoring' },
    ],
  },
  {
    key: 'integrated_apps_and_apis',
    title: 'Integrated apps and APIs',
    rows: [
      { label: 'Google Workspace', gap: true },
      { label: 'Salesforce', gap: true },
      { label: 'Open APIs and webhooks', gap: true },
      { label: 'Identity-provider connectors', gap: true },
      { label: 'Microsoft Teams', gap: true },
      { label: 'HubSpot', module: 'integration', access: 'HUBSPOT' },
      { label: 'ServiceNow', gap: true },
      { label: 'Zapier', gap: true },
      { label: 'Zendesk', gap: true },
      { label: 'Slack', gap: true },
      { label: 'Zoho', module: 'integration', access: 'ZOHO' },
    ],
  },
  {
    key: 'security',
    title: 'Security',
    rows: [
      { label: 'People management', module: 'account_setting' },
      { label: 'Admin portal', module: 'account_setting' },
      { label: 'Single sign-on (SAML)', always: true },
      { label: 'HIPAA / BAA compliance', gap: true },
      { label: 'Locked meeting rooms', gap: true },
    ],
  },
];

/* The contact-centre comparison, in the reference product's own sections and
   order, so the two can be read side by side.

   Every row resolves against the plan records, not against a wish. Three flags
   are all the records currently distinguish the three tiers by - `ai` and
   `ai.CHAT` arrive at Advanced, `omni_channel` at Premium - and that happens to
   match where the reference puts the same three things. The rest of its ladder
   (custom moments, agent assist, speech coaching, scorecards, AI-scored CSAT,
   predictive analytics) is not in the records because it is not in the product,
   so those rows read as a dash on all three. They are listed rather than left
   out: a comparison that quietly drops the rows we lose on is not a
   comparison. */
export const SUPPORT_PARITY_SECTIONS: ParitySection[] = [
  {
    key: 'contact_centre',
    title: 'The contact centre',
    rows: [
      { label: 'Inbound voice with call routing', module: 'phone_system_action' },
      { label: 'Automatic call distribution', module: 'phone_system_action', access: 'QUEUE' },
      { label: 'IVR menus', module: 'phone_system_action', access: 'IVR' },
      { label: 'Skills-based routing', module: 'phone_system_action', access: 'QUEUE' },
      { label: 'Groups', module: 'phone_system_action', access: 'DEPARTMENT' },
      { label: 'Inbound and outbound on one seat', module: 'advance_call_management' },
      { label: 'Call transfer and merge', module: 'advance_call_management', access: 'TRANSFER' },
      { label: 'Call recording', module: 'advance_call_management', access: 'RECORDING' },
      { label: 'Video calls', module: 'video', access: 'CONFERENCING' },
      { label: 'Seat minimum', field: 'min_seats' },
    ],
  },
  {
    key: 'supervising',
    title: 'Supervising and quality',
    rows: [
      { label: 'Live interaction monitoring', module: 'monitoring' },
      { label: 'Listen in on a call', module: 'monitoring_features', access: 'LISTEN' },
      { label: 'Whisper to the agent', module: 'monitoring_features', access: 'WHISPER' },
      { label: 'Barge into a call', module: 'monitoring_features', access: 'BARGE' },
      { label: 'Take the call over', module: 'monitoring_features', access: 'INTERCEPT' },
      { label: 'Live and historical reports', module: 'reports' },
      { label: 'Manual QA scorecards', gap: true },
      { label: 'AI scorecards, scored automatically', gap: true },
    ],
  },
  {
    key: 'centre_ai',
    title: 'AI',
    rows: [
      { label: 'AI call summaries', module: 'advance_call_management', access: 'REALTIME' },
      { label: 'Call transcription', module: 'advance_call_management', access: 'TRANSCRIPTION', addon: 'ai' },
      { label: 'Moments - keyword and phrase tracking', module: 'monitoring' },
      { label: 'Custom moments', gap: true },
      { label: 'AI chat agent', module: 'ai', access: 'CHAT' },
      { label: 'AI voice agent', module: 'ai', access: 'VOICE' },
      { label: 'Real-time sentiment', module: 'ai' },
      { label: 'Workflow automation', module: 'ai' },
      { label: 'AI live assist for agents', gap: true },
      { label: 'AI speech coaching', gap: true },
      { label: 'AI-scored customer satisfaction', gap: true },
      { label: 'Predictive analytics', gap: true },
    ],
  },
  {
    key: 'centre_channels',
    title: 'Channels',
    rows: [
      { label: 'Voice', module: 'advance_call_management' },
      { label: 'SMS and MMS', module: 'messages', access: 'SMS' },
      { label: 'Team messaging', module: 'chat', access: 'TEAM_MESSAGE' },
      { label: 'Web chat', module: 'ai', access: 'CHAT' },
      { label: 'WhatsApp', module: 'omni_channel', access: 'WHATSAPP' },
      { label: 'Facebook Messenger', module: 'omni_channel', access: 'FACEBOOK' },
      { label: 'Instagram', module: 'omni_channel', access: 'INSTAGRAM' },
      { label: 'Telegram', module: 'omni_channel', access: 'TELEGRAM' },
    ],
  },
  {
    key: 'centre_admin',
    title: 'Integrations, security and admin',
    rows: [
      { label: 'HubSpot', module: 'integration', access: 'HUBSPOT' },
      { label: 'Zoho', module: 'integration', access: 'ZOHO' },
      { label: 'Zapier', module: 'integration', access: 'ZAPIER' },
      { label: 'People management and admin settings', module: 'account_setting' },
      { label: 'Locations', module: 'account_setting', access: 'SITE' },
      { label: 'Single sign-on (SAML)', always: true },
      { label: 'Calling rates and billing', module: 'billing' },
    ],
  },
];

/* The AI agent comparison.
 *
 * Until now the AI tab answered with the business-phone rows, so two AI agents
 * were compared on internet fax, hold queues, whiteboarding and maximum meeting
 * length, and a visitor never once saw the word "knowledge base". These are the
 * rows that tab should have had.
 *
 * The reference product publishes no price for its AI agent and no tiers, so
 * there is no ladder here to mirror - only a description. Every row below is
 * one of three kinds, and which kind a row is was decided by what could be
 * pointed at, not by what would sell:
 *
 *   read off the record - `module` / `access`, resolved against the plan the
 *     same way every other tab resolves. `ai.CHAT` and `ai.VOICE` are separate
 *     flags on separate rows, because they are separate flags on the record and
 *     neither product contains the other.
 *
 *   read off a column - `count` and `rate`, which print the allowances and the
 *     overage rates the server actually enforces. These are the only numbers on
 *     the whole AI tab, and they are the most defensible thing the category
 *     has: the platform draws the allowance down, charges the rate against the
 *     wallet, and refuses when the wallet cannot cover it.
 *
 *   a gap - a dash in every column, listed rather than omitted. Five of them
 *     are channels our own channel picker marks `live: false`
 *     (add-inbox-wizard.tsx), so a tick on any of them would contradict the
 *     screen a customer is sold. Three more are things the reference product
 *     does and we do not, including the credit pool its whole model rests on.
 *     A comparison that quietly drops the rows we lose on is not a comparison.
 *
 * What is deliberately NOT a row: recordings and transcripts of AI calls (the
 * RECORDING flag is false on the AI records and TRANSCRIPTION is false on every
 * plan we sell), and handing over with the transcript attached, which one of
 * the two AI stacks does and the other does not.
 */
export const AI_PARITY_SECTIONS: ParitySection[] = [
  {
    key: 'ai_agent',
    title: 'What the agent does',
    rows: [
      { label: 'Answers web chat on its own', module: 'ai', access: 'CHAT' },
      { label: 'Answers phone calls on its own', module: 'ai', access: 'VOICE' },
      { label: 'Hands the conversation over to a person', module: 'ai' },
      { label: 'Guardrails for what it may say and do', module: 'ai' },
      { label: 'Scripted scenarios it follows', module: 'ai' },
      { label: 'Try it in a playground before you launch it', module: 'ai' },
      { label: 'Charged only when the AI takes a real action', gap: true },
      { label: 'A prepaid credit pool shared across every channel', gap: true },
    ],
  },
  {
    key: 'ai_knowledge',
    title: 'What it knows, and what it can do',
    rows: [
      { label: 'Answers from documents you upload', module: 'ai' },
      { label: 'Answers from FAQs you write', module: 'ai' },
      { label: 'Answers from your website, crawled for you', module: 'ai' },
      { label: 'Connect your own business apps, each with your account', module: 'ai' },
      { label: 'Custom actions you define yourself', module: 'ai' },
    ],
  },
  {
    key: 'ai_channels',
    title: 'Where it answers',
    rows: [
      { label: 'A chat widget on your own website', module: 'ai', access: 'CHAT' },
      { label: 'One of your own phone numbers', module: 'virtual_numbers' },
      { label: 'WhatsApp, answered by the AI', gap: true },
      { label: 'Facebook and Instagram, answered by the AI', gap: true },
      { label: 'Telegram, answered by the AI', gap: true },
      { label: 'SMS, answered by the AI', gap: true },
      { label: 'Email, answered by the AI', gap: true },
    ],
  },
  {
    key: 'ai_charges',
    title: 'What you are charged for',
    rows: [
      /* Each allowance names the flag it is an allowance FOR. Without that, a
         quoted plan with no voice on it still prints "As agreed" against AI
         voice minutes - an offer to negotiate minutes on a runtime that has
         not carried a call since August. Naming the flag makes the row a dash
         until somebody switches voice on in the record, and the same one
         sentence covers the day it comes back. */
      { label: 'AI voice minutes included', count: 'ai_call_free_minutes', module: 'ai', access: 'VOICE' },
      { label: 'Each further voice minute', rate: 'ai_call_rate', unit: 'a minute', module: 'ai', access: 'VOICE' },
      { label: 'AI replies included', count: 'ai_message_free_reply', module: 'ai', access: 'CHAT' },
      { label: 'Each further reply', rate: 'ai_message_rate', unit: 'a reply', module: 'ai', access: 'CHAT' },
      { label: 'Spending stops when your balance runs out', module: 'billing' },
    ],
  },
  {
    key: 'ai_reporting',
    title: 'Seeing what it did',
    rows: [
      { label: 'Every conversation kept and searchable', module: 'ai' },
      { label: 'Conversation analytics', module: 'ai' },
      { label: 'The AI scores each conversation for satisfaction', gap: true },
    ],
  },
];

/* The Sell comparison: the outbound dialer, in the reference product's order -
   pacing, then the lists and rules a campaign runs under, then the call
   itself, then the floor.

   The tiers are told apart by two flags and nothing else: `campaign.access.
   PROGRESSIVE_DIALER` from Advanced and `PREDICTIVE_DIALER` at Premium. A row
   that belongs to a pacing mode reads that mode's flag - answering machine
   detection only runs on progressive and predictive campaigns, and the
   abandon-rate target and the agent floor are predictive settings - so those
   rows climb with the ladder. Every other campaign setting is on every Sell
   plan, because the campaign screens offer it to every Sell plan, and the
   table says so rather than inventing a step.

   Two rows are dashes on purpose. Voicemail drop is still being built. Listen,
   whisper and barge exist in call monitoring, which the Sell records do not
   switch on. "Power dialing" has no row: no campaign can be created in that
   mode. */
export const SELL_PARITY_SECTIONS: ParitySection[] = [
  {
    key: 'sell_pacing',
    title: 'Dialling',
    rows: [
      { label: 'Preview campaigns', module: 'campaign' },
      { label: 'Preview and wrap-up timers', module: 'campaign' },
      { label: 'Progressive campaigns', module: 'campaign', access: 'PROGRESSIVE_DIALER' },
      { label: 'Answering machine detection', module: 'campaign', access: 'PROGRESSIVE_DIALER' },
      { label: 'Predictive campaigns', module: 'campaign', access: 'PREDICTIVE_DIALER' },
      { label: 'An abandon-rate target that paces predictive', module: 'campaign', access: 'PREDICTIVE_DIALER' },
      { label: 'A minimum number of agents before predictive starts', module: 'campaign', access: 'PREDICTIVE_DIALER' },
      { label: 'Voicemail drop', gap: true },
      { label: 'Calling minutes included, per seat', count: 'free_calls' },
      { label: 'Seat minimum', field: 'min_seats' },
    ],
  },
  {
    key: 'sell_lists',
    title: 'Lists and compliance',
    rows: [
      { label: 'Contact lists, groups and imports', module: 'campaign' },
      { label: 'Calling hours by time zone', module: 'campaign' },
      { label: 'Do-not-call list', module: 'campaign' },
      { label: 'Attempt limits and retry rules', module: 'campaign' },
      { label: 'Call only contacts who have consented', module: 'campaign' },
      { label: 'Caller ID rotation', module: 'campaign' },
    ],
  },
  {
    key: 'sell_call',
    title: 'On the call',
    rows: [
      { label: 'Call scripts', module: 'campaign' },
      { label: 'Dispositions', module: 'campaign' },
      { label: 'Callback scheduling', module: 'campaign' },
      { label: 'Call recording', module: 'advance_call_management', access: 'RECORDING' },
      { label: 'Call transfer and merge', module: 'advance_call_management', access: 'TRANSFER' },
      { label: 'AI call summaries', module: 'advance_call_management', access: 'REALTIME' },
      { label: 'Call transcription', module: 'advance_call_management', access: 'TRANSCRIPTION', addon: 'ai' },
    ],
  },
  {
    key: 'sell_floor',
    title: 'Running the floor',
    rows: [
      { label: 'Live campaign monitor', module: 'campaign' },
      { label: 'Campaign reports and call logs', module: 'campaign' },
      { label: 'Listen, whisper and barge', module: 'monitoring_features' },
      { label: 'HubSpot', module: 'integration', access: 'HUBSPOT' },
      { label: 'Zoho', module: 'integration', access: 'ZOHO' },
      { label: 'Zapier', module: 'integration', access: 'ZAPIER' },
    ],
  },
];

/* Which rows a tab answers with.

   CX (the Support ladder) shares the contact-centre rows for now: the two sell
   the same capability, and the rows already follow the reference product's
   sections. When the Support ladder's own feature list is settled it gets a
   set of its own here - what it must not do meanwhile is fall through to the
   business-phone rows, which is how the contact-centre tab came to be compared
   on internet fax and meeting whiteboards. AI gets its own section below, for
   the same reason: falling through to business-phone rows is how two AI
   agents ended up compared on internet fax and maximum meeting length. */
export const sectionsForProduct = (product?: ProductLine): ParitySection[] =>
  product === 'SUPPORT' || product === 'CX'
    ? SUPPORT_PARITY_SECTIONS
    : product === 'SELL'
      ? SELL_PARITY_SECTIONS
      : product === 'AI'
        ? AI_PARITY_SECTIONS
        : PARITY_SECTIONS;

/* Resolving a row against the real records: a row with no module is a gap we
   do not have, so it reads as a dash on every plan rather than being hidden. */
import {
  compareColumns,
  flagOn,
  inheritSources,
  withInheritedTicks,
  type CompareCell,
  type CompareColumn,
} from './plan-compare';
import { billingModelOf, type Cycle, type PricingPlan, type ProductLine } from './pricing-cards';

export interface ParityResolvedRow { key: string; label: string; cells: CompareCell[] }
export interface ParityResolvedSection { key: string; title: string; rows: ParityResolvedRow[]; have: number; total: number }
export interface ParityTable { columns: CompareColumn[]; sections: ParityResolvedSection[] }

const blobOf = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const moduleBlob = (plan: PricingPlan, key: string) => blobOf(blobOf(plan.features?.plan_features)[key]);

/* A seat minimum is a number somebody negotiates on a quoted plan. A record
   that carries one is printed as it stands, whatever it is sold on; a quoted
   record that carries none says "As agreed", the same words the seat row in
   plan-compare.ts uses, because printing "1" there would promise a minimum
   nobody has agreed to. A priced record with no number keeps the "1" it has
   always printed. */
const seatCell = (plan: PricingPlan, field: string): CompareCell => {
  const raw = (plan as unknown as Record<string, unknown>)[field];
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return { kind: 'text', text: String(n) };
  return { kind: 'text', text: billingModelOf(plan) === 'QUOTE' ? 'As agreed' : '1' };
};

const NONE: CompareCell = { kind: 'none' };

const column = (plan: PricingPlan, field: string): number | null => {
  const raw = (plan as unknown as Record<string, unknown>)[field];
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/* An allowance, as a number. The records store "unlimited" as a very large
   figure, the same way the cards read it. */
const countText = (plan: PricingPlan, field: string): CompareCell => {
  const n = column(plan, field);
  if (n === null || n <= 0) return NONE;
  return { kind: 'text', text: n >= 999999 ? 'Unlimited' : n.toLocaleString('en-US') };
};

/* A per-unit charge, as money plus the words that say what the unit is.
 *
 * Not `money()`, deliberately. That prints two decimals, which is right for a
 * monthly price and wrong for a rate: the records carry `ai_message_rate` to
 * three places, and a plan written at 0.015 a reply would print "$0.02 a
 * reply" - a third more than we charge, on the page that is supposed to be the
 * one place the number is right. Two decimals at least, four at most, so a
 * whole rate still reads as $1.00 and a fractional one keeps its own figure. */
const rateText = (plan: PricingPlan, field: string, unit?: string): CompareCell => {
  const n = column(plan, field);
  if (n === null || n <= 0) return NONE;
  const amount = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return { kind: 'text', text: `$${amount}${unit ? ` ${unit}` : ''}` };
};

/* A blank allowance means two different things. On a priced plan it means the
   plan does not include it, and a dash says exactly that. On a quoted plan it
   means nobody typed a number into a record that is never bought through the
   checkout - and a dash there would read as "the quoted plan includes no AI
   minutes at all", which is the opposite of what is being sold. Those say "As
   agreed", the same words the seat row on a quoted column already uses. */
const negotiable = (plan: PricingPlan, cell: CompareCell): CompareCell =>
  cell.kind === 'none' && billingModelOf(plan) === 'QUOTE' ? { kind: 'text', text: 'As agreed' } : cell;

/* An allowance cell, with one guard in front of the rule above: where the row
   names the flag it is an allowance FOR, a plan that does not carry that flag
   gets a dash and no offer to negotiate. "As agreed" against AI voice minutes
   on a plan with no voice on it is not a blank waiting to be filled in - it is
   an offer to sell minutes on a runtime we have not proven works. */
const allowance = (row: ParityRow, plan: PricingPlan, cell: CompareCell): CompareCell => {
  if (row.module && !includedIn(row, plan)) return NONE;
  return negotiable(plan, cell);
};

const includedIn = (row: ParityRow, plan: PricingPlan): boolean => {
  if (row.gap || !row.module) return false;
  const mod = moduleBlob(plan, row.module);
  if (!Object.keys(mod).length || mod.IS_SHOW === false) return false;
  return row.access ? flagOn(blobOf(mod.access)[row.access]) : true;
};

const ADD_ON: CompareCell = { kind: 'text', text: 'Add-on' };

/** A row for something sold only as an add-on: "Add-on" on every plan it can
 *  be sold on, and never a tick.
 *
 *  The one thing the plan record decides is whether it can be sold there at
 *  all. Fax needs the plan's fax rate card - with none there is nothing to
 *  price a page by, so the server does not sell that plan a licence
 *  (helpers/faxLicence: planLacksFaxRates) - and a column for such a plan gets
 *  a dash, not an offer of something that cannot be used. Only a record that
 *  SAYS it has none does this: null or an empty string in the column. A column
 *  with no record behind it (the quoted Enterprise rung the page adds, a ladder
 *  card) says nothing about rate cards, and nothing said is not "no".
 *
 *  What this cannot say: whether the provider has taken the add-on off that
 *  plan, priced it differently there, or included it (addon_plan_overrides).
 *  Those are not in the public plan list, so the public page cannot print
 *  them; a signed-in company reads them, for its own plan, on Add-ons. */
const soldSeparatelyCell = (row: ParityRow, plan: PricingPlan): CompareCell => {
  if (!row.rateCard) return ADD_ON;
  const record = plan as unknown as Record<string, unknown>;
  if (!(row.rateCard in record)) return ADD_ON;
  const card = record[row.rateCard];
  return card === null || String(card).trim() === '' ? NONE : ADD_ON;
};

/** One cell as the plan's own record answers it, before a quoted column
    inherits anything and before the add-on fallback. */
const ownCell = (row: ParityRow, plan: PricingPlan): CompareCell => {
  if (row.always) return { kind: 'check' };
  if (row.soldSeparately) return soldSeparatelyCell(row, plan);
  /* Seat minimums keep seatCell, not the AI branch's seatText: seatCell alone
     knows a quoted record with no number reads "As agreed" rather than "1",
     which is the behaviour plan-compare-test.cjs already pins for the seat
     row. The addon fallback is deliberately NOT applied here - see withAddon
     below for why the ordering matters. */
  if (row.field) return seatCell(plan, row.field);
  if (row.count) return allowance(row, plan, countText(plan, row.count));
  if (row.rate) return allowance(row, plan, rateText(plan, row.rate, row.unit));
  return includedIn(row, plan) ? { kind: 'check' } : { kind: 'none' };
};

/** Anything the plan does not carry but we sell separately says so rather than
    reading as a flat dash, which would understate what is on offer. Applied
    last, so a quoted column that inherits the capability shows the tick it
    inherited rather than being told to buy an add-on for something the plans
    beside it include. */
const withAddon = (row: ParityRow, cell: CompareCell): CompareCell =>
  /* A sold-separately row has already answered for itself: its dash means
     "cannot be sold on this plan", and must not be turned back into an offer. */
  cell.kind === 'none' && row.addon && !row.soldSeparately ? ADD_ON : cell;

/** One cell, read against a single plan with nothing else on the page to
    inherit from. buildParity is what the table uses. */
export const parityCell = (row: ParityRow, plan: PricingPlan): CompareCell =>
  withAddon(row, ownCell(row, plan));

export const buildParity = (
  plans: PricingPlan[],
  cycle: Cycle,
  popular: string | null,
  product?: ProductLine,
): ParityTable => {
  const columns = compareColumns(plans, cycle, popular);
  /* A quoted column fills its blanks from the priced columns below it, exactly
     as plan-compare.ts explains at length and for the same reason: nobody
     configures the feature flags on a record that is never bought through the
     checkout, so read literally it prints a column of dashes beside the plans
     it is supposed to be the largest of. Three things it still cannot do:
     invent a capability no priced column in the table has, take a tick away
     from a column that has one, or inherit from a plan above it. A row that is
     a dash everywhere - every gap row on the AI tab - stays a dash, because
     there is no tick to copy.

     Order matters here and it is not arbitrary: ownCell first (bare, no addon
     fallback), THEN withInheritedTicks, THEN withAddon. A quoted column that
     inherits a capability must show the tick it inherited, not "Add-on" for
     something the plans beside it already include - which is exactly what
     happens if the addon fallback runs before inheritance ever sees the
     cell. parityCell (below) applies withAddon right after ownCell instead,
     which is correct there because it answers one plan alone, with no row of
     other columns to inherit from. */
  const from = inheritSources(plans);
  const sections = sectionsForProduct(product).map((section) => {
    const rows = section.rows.map((row, i) => ({
      key: `${section.key}-${i}`,
      label: row.label,
      cells: withInheritedTicks(plans.map((plan) => ownCell(row, plan)), from).map((cell) =>
        withAddon(row, cell),
      ),
    }));
    const have = rows.filter((r) => r.cells.some((c) => c.kind !== 'none')).length;
    return { key: section.key, title: section.title, rows, have, total: rows.length };
  });
  return { columns, sections };
};
