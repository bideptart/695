/* Feature rows mirroring the reference comparison, mapped onto our own
   plan_features keys. A row with neither a module nor an add-on is one we
   genuinely do not have, and reads as a dash on every plan.

   There is one set of rows per product. Until now there was only one set, the
   business-phone one, and it was shown under every tab - so a visitor on the
   contact-centre tab was comparing three contact-centre plans on rows about
   fax, ring groups and meeting whiteboards, and never saw a queue. Each
   product now answers with its own rows; a product with no set of its own
   still falls back to the business-phone one, which is what it had before. */
export interface ParityRow { label: string; module?: string; access?: string; gap?: boolean; always?: boolean; field?: string; addon?: string }
export interface ParitySection { key: string; title: string; rows: ParityRow[] }

/* The business-phone comparison. Also the fallback for any product that has
   no rows of its own. */
export const PARITY_SECTIONS: ParitySection[] = [
  {
    key: 'business_phone_system',
    title: 'Business phone system',
    rows: [
      { label: 'Unlimited calling', module: 'advance_call_management' },
      { label: 'Internet fax', module: 'messages', access: 'FAX', addon: 'fax' },
      { label: 'HD voice', module: 'advance_call_management' },
      { label: 'Business phone numbers (per user)', module: 'virtual_numbers' },
      { label: 'Additional numbers', module: 'virtual_numbers', addon: 'extra_number' },
      { label: 'Multi-level auto attendant (IVR)', module: 'phone_system_action', access: 'IVR' },
      { label: 'Visual voicemail', module: 'advance_call_management' },
      { label: 'Extensions', gap: true },
      { label: 'Toll-free number support', module: 'virtual_numbers', addon: 'toll_free' },
      { label: 'Departments / ring groups', module: 'phone_system_action', access: 'DEPARTMENT' },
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
      { label: 'Sites / offices', gap: true },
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
      { label: 'User management', module: 'account_setting' },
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
      { label: 'Departments', module: 'phone_system_action', access: 'DEPARTMENT' },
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
      { label: 'User management and admin portal', module: 'account_setting' },
      { label: 'Sites', module: 'account_setting', access: 'SITE' },
      { label: 'Single sign-on (SAML)', always: true },
      { label: 'Calling rates and billing', module: 'billing' },
    ],
  },
];

/* Which rows a tab answers with. */
export const sectionsForProduct = (product?: ProductLine): ParitySection[] =>
  product === 'SUPPORT' ? SUPPORT_PARITY_SECTIONS : PARITY_SECTIONS;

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

const includedIn = (row: ParityRow, plan: PricingPlan): boolean => {
  if (row.gap || !row.module) return false;
  const mod = moduleBlob(plan, row.module);
  if (!Object.keys(mod).length || mod.IS_SHOW === false) return false;
  return row.access ? flagOn(blobOf(mod.access)[row.access]) : true;
};

/** One cell as the plan's own record answers it, before a quoted column
    inherits anything and before the add-on fallback. */
const ownCell = (row: ParityRow, plan: PricingPlan): CompareCell => {
  if (row.always) return { kind: 'check' };
  if (row.field) return seatCell(plan, row.field);
  return includedIn(row, plan) ? { kind: 'check' } : { kind: 'none' };
};

/** Anything the plan does not carry but we sell separately says so rather than
    reading as a flat dash, which would understate what is on offer. Applied
    last, so a quoted column that inherits the capability shows the tick it
    inherited rather than being told to buy an add-on for something the plans
    beside it include. */
const withAddon = (row: ParityRow, cell: CompareCell): CompareCell =>
  cell.kind === 'none' && row.addon ? { kind: 'text', text: 'Add-on' } : cell;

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
  /* Which columns a quoted plan inherits from. An enterprise record is usually
     left unconfigured - nobody buys it through the checkout - and read
     literally it printed a column of dashes beside the priced plans: a table
     saying the enterprise plan can do nothing. The rule lives in
     plan-compare.ts: fill only blanks, only from priced plans below it on the
     ladder, never invent a capability no priced plan sells. */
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
