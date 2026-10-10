/* The "Compare plan features" table, read off the plan records.

   This table used to be a thousand lines of hand-written markup for three
   fixed plan names, with the ticks typed in by hand. Nothing kept it honest:
   a plan renamed in super-admin, a module switched off, a fourth plan added,
   and the table went on saying whatever it had always said.

   Everything here is a pure function over the records that /api/plan/list
   already returns, so the table can only ever say what the plans hold. Tested
   without a browser in tests/plan-compare-test.cjs.

   Two sources feed it:
     the numeric columns on the plan (seats, minutes, texts, storage, credit,
     AI allowances, trial), which become rows with a value in them; and
     features.plan_features, a per-module blob of access flags, which becomes
     one group per module and one row per flag.
   A row nobody has is dropped rather than printed as a column of dashes. */

import {
  UNLIMITED_THRESHOLD,
  billingModelOf,
  money,
  poolLine,
  priceView,
  tierBadge,
  type Cycle,
  type PricingPlan,
} from './pricing-cards';

/* `hint` is a sentence that explains the cell to somebody who asks - why a
   dash is a dash, where something with a price is bought - shown on hover and
   on focus. `sub` is a second, smaller line under the text. */
export type CompareCell =
  | { kind: 'check' }
  | { kind: 'none'; hint?: string }
  | { kind: 'text'; text: string; sub?: string; hint?: string };

export interface CompareRow {
  key: string;
  label: string;
  cells: CompareCell[];
}

export interface CompareGroup {
  key: string;
  label: string;
  rows: CompareRow[];
}

export interface CompareColumn {
  uuid: string;
  name: string;
  tier: string | null;
  priceLine: string;
  popular: boolean;
  /* A plan sold on a quote. It prints no price, so the head carries the action
     that replaces one: there is nothing here to buy without talking to us. */
  quoted: boolean;
}

export interface CompareTable {
  columns: CompareColumn[];
  groups: CompareGroup[];
}

const CHECK: CompareCell = { kind: 'check' };
const NONE: CompareCell = { kind: 'none' };
const text = (t: string): CompareCell => ({ kind: 'text', text: t });

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/* ---------------------------------------------------------------------------
   Column heads.
   --------------------------------------------------------------------------- */

/** The one-line price under a column head. Short, because the head is narrow. */
export const columnPriceLine = (plan: PricingPlan, cycle: Cycle): string => {
  const view = priceView(plan, cycle);
  if (view.kind === 'quote') return 'Priced on a quote';
  const per = billingModelOf(plan) === 'PER_SEAT' ? ' per seat, per month' : ' a month';
  if (view.kind === 'free') return 'No monthly fee';
  const price = `${money(view.perMonth)}${per}`;
  return view.cycle === 'YEARLY' ? `${price}, billed annually` : price;
};

export const compareColumns = (plans: PricingPlan[], cycle: Cycle, popularUuid: string | null): CompareColumn[] =>
  plans.map((plan) => ({
    uuid: plan.uuid,
    name: plan.plan_name,
    tier: tierBadge(plan),
    priceLine: columnPriceLine(plan, cycle),
    popular: plan.uuid === popularUuid,
    quoted: billingModelOf(plan) === 'QUOTE',
  }));

/* ---------------------------------------------------------------------------
   The rows read straight off the plan's own columns.
   --------------------------------------------------------------------------- */

const seatsCell = (plan: PricingPlan): CompareCell => {
  if (billingModelOf(plan) === 'QUOTE') return text('As agreed');
  if (billingModelOf(plan) === 'POOL') return text('Everyone');
  const seats = num(plan.licenses);
  if (seats === null || seats <= 0 || seats >= UNLIMITED_THRESHOLD) return text('Unlimited');
  const min = num(plan.min_seats);
  const from = min !== null && min > 1 ? `From ${min.toLocaleString('en-US')}, ` : '';
  return text(`${from}up to ${seats.toLocaleString('en-US')}`);
};

const countCell = (v: unknown, unlimitedWord = 'Unlimited'): CompareCell => {
  const n = num(v);
  if (n === null || n <= 0) return NONE;
  return n >= UNLIMITED_THRESHOLD ? text(unlimitedWord) : text(n.toLocaleString('en-US'));
};

/* An allowance is a number somebody negotiates on a quoted plan. A blank one
   on a priced plan means the plan does not include it, and a dash says so; a
   blank one on a quoted plan means nobody has typed a number into a record
   that is never bought through the checkout, and a dash there would read as
   "the enterprise plan includes no calling minutes" - the opposite of what is
   being sold. Those rows say "As agreed" instead, the same words the seat row
   already uses. The trial rows are not allowances: a quoted plan genuinely has
   no self-serve trial, so a dash there is the truth and stays. */
type SpecRow = { key: string; label: string; cell: (p: PricingPlan) => CompareCell; negotiable?: boolean };

const SPEC_ROWS: SpecRow[] = [
  { key: 'seats', label: 'Seats on the plan', cell: seatsCell },
  {
    key: 'pool',
    label: 'Conversations included',
    negotiable: true,
    cell: (p) => {
      const line = poolLine(p);
      return line ? text(line.replace(' a month', '')) : NONE;
    },
  },
  { key: 'minutes', label: 'Calling minutes a month', negotiable: true, cell: (p) => countCell(p.free_calls) },
  { key: 'texts', label: 'Texts a month', negotiable: true, cell: (p) => countCell(p.free_sms) },
  { key: 'numbers', label: 'Phone numbers included', negotiable: true, cell: (p) => countCell(p.did_count) },
  {
    key: 'number-types',
    label: 'Number types you can buy',
    cell: (p) => {
      const types = (p.did_number_type || []).map((t) => String(t).trim()).filter(Boolean);
      if (!types.length) return NONE;
      const words = types.map((t) => (t.toLowerCase() === 'toll free' ? 'toll-free' : t.toLowerCase()));
      return text(`${words.join(', ')}`.replace(/^./, (c) => c.toUpperCase()));
    },
  },
  {
    key: 'storage',
    label: 'Recording storage',
    negotiable: true,
    cell: (p) => {
      const gb = num(p.free_storage);
      return gb === null || gb <= 0 ? NONE : text(`${gb.toLocaleString('en-US')} GB`);
    },
  },
  {
    key: 'credit',
    label: 'Calling credit to start',
    negotiable: true,
    cell: (p) => {
      const c = num(p.credits);
      return c === null || c <= 0 ? NONE : text(money(c));
    },
  },
  { key: 'ai-replies', label: 'AI replies included', negotiable: true, cell: (p) => countCell(p.ai_message_free_reply) },
  { key: 'ai-minutes', label: 'AI voice minutes included', negotiable: true, cell: (p) => countCell(p.ai_call_free_minutes) },
  {
    key: 'trial',
    label: 'Free trial',
    cell: (p) => {
      const d = num(p.trial_period);
      return d === null || d <= 0 ? NONE : text(`${Math.floor(d)} days`);
    },
  },
  {
    key: 'trial-card',
    label: 'Card needed to start the trial',
    cell: (p) => {
      const d = num(p.trial_period);
      if (d === null || d <= 0) return NONE;
      return p.trial_requires_card === 'N' ? text('No card') : text('Card needed');
    },
  },
];

/* ---------------------------------------------------------------------------
   The rows read out of features.plan_features.

   A module looks like
     { access?: { FLAG: true | false | {...} }, action?: {...}, IS_SHOW: bool }
   The access flags are the capability a customer is buying; action is the
   role-permission surface inside the app and means nothing on a price list,
   so it is not read here. A module with no access flags becomes a single row
   carrying its IS_SHOW.
   --------------------------------------------------------------------------- */

/* Our words for the modules, in the order a visitor would ask about them.
   A module that appears in the data but not here still shows, at the end,
   under its own key tidied up - the table must not silently drop a capability
   just because this list was not updated. */
const MODULE_LABELS: Record<string, string> = {
  phone_system_action: 'Phone system',
  advance_call_management: 'Call handling',
  virtual_numbers: 'Phone numbers',
  monitoring_features: 'Live coaching',
  monitoring: 'Live dashboards',
  campaign: 'Outbound dialer',
  messages: 'Messaging',
  omni_channel: 'Social channels',
  chat: 'Team chat',
  video: 'Video meetings',
  ai: 'AI agent',
  integration: 'Integrations',
  contact: 'Contacts',
  reports: 'Reporting',
  calling_rates: 'Calling rates',
};

const MODULE_ORDER = Object.keys(MODULE_LABELS);

/* Operator permission surfaces, not things anyone chooses a plan for: every
   plan has billing and account settings, and a row of five identical ticks
   only makes the table longer. */
const HIDDEN_MODULES = new Set(['account_setting', 'billing', 'settings']);

/* The row a module gets when it carries no access flags of its own. */
const MODULE_ONLY_ROW: Record<string, string> = {
  contact: 'Shared contact book',
  reports: 'Call and message reports',
  monitoring: 'Live wallboard',
  virtual_numbers: 'Buy and manage numbers',
  calling_rates: 'See the calling rates',
};

const FLAG_LABELS: Record<string, string> = {
  /* phone_system_action */
  IVR: 'Auto attendant (IVR)',
  QUEUE: 'Call queues',
  DEPARTMENT: 'Departments',
  ANNOUNCEMENT: 'Announcements',
  /* advance_call_management */
  MERGE: 'Merge calls',
  REALTIME: 'Live call view',
  TRANSFER: 'Call transfer',
  RECORDING: 'Call recording',
  CONFERENCE: 'Conference calls',
  TRANSCRIPTION: 'Call transcription',
  /* monitoring_features */
  LISTEN: 'Listen in on a call',
  WHISPER: 'Whisper to the agent',
  BARGE: 'Join the call',
  INTERCEPT: 'Take the call over',
  HANGUP: 'End a call',
  /* campaign */
  POWER_DIALER: 'Power dialer',
  PREDICTIVE_DIALER: 'Predictive dialer',
  PROGRESSIVE_DIALER: 'Progressive dialer',
  /* messages */
  SMS: 'Text messages (SMS)',
  MMS: 'Picture messages (MMS)',
  FAX: 'Fax',
  /* omni_channel */
  WHATSAPP: 'WhatsApp',
  FACEBOOK: 'Facebook',
  INSTAGRAM: 'Instagram',
  TELEGRAM: 'Telegram',
  VIBER: 'Viber',
  upload_files: 'File attachments',
  /* chat */
  DIRECT_MESSAGE: 'Direct messages',
  TEAM_MESSAGE: 'Team channels',
  UPLOAD_FILES: 'File sharing',
  CHAT_VIDEO: 'Start a video from chat',
  /* video */
  CONFERENCING: 'Video meetings',
  SCREEN_SHARING: 'Screen sharing',
  GRID_VIEW: 'Grid view',
  RAISE_HAND: 'Raise hand',
  SHARED_VIDEO: 'Share a video',
  TEAM_INVITE: 'Invite a whole team',
  /* integration */
  ZAPIER: 'Zapier',
  HUBSPOT: 'HubSpot',
  ZOHO: 'Zoho',
};

/* ai and video both have a flag called CHAT and they do not mean the same
   thing, so a few labels are decided by the module they sit in. */
const FLAG_LABELS_BY_MODULE: Record<string, Record<string, string>> = {
  ai: { CHAT: 'Answers chats', VOICE: 'Answers calls' },
  video: { CHAT: 'Chat during a meeting', RECORDING: 'Meeting recording', TRANSCRIPTION: 'Meeting transcription' },
};

const ACRONYMS: Record<string, string> = { sms: 'SMS', mms: 'MMS', ivr: 'IVR', ai: 'AI', hd: 'HD', api: 'API', crm: 'CRM' };

/** A readable label for a key nobody has written a word for yet. */
export const tidyKey = (key: string): string => {
  const words = String(key)
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ACRONYMS[w] || w);
  if (!words.length) return String(key);
  const first = words[0];
  return [ACRONYMS[first.toLowerCase()] ? first : first.charAt(0).toUpperCase() + first.slice(1), ...words.slice(1)].join(' ');
};

export const moduleLabel = (key: string): string => MODULE_LABELS[key] || tidyKey(key);
export const flagLabel = (moduleKey: string, flagKey: string): string =>
  FLAG_LABELS_BY_MODULE[moduleKey]?.[flagKey] || FLAG_LABELS[flagKey] || tidyKey(flagKey);

type Blob = Record<string, unknown>;

const planFeatures = (plan: PricingPlan): Blob => {
  const pf = plan.features?.plan_features;
  return pf && typeof pf === 'object' ? (pf as Blob) : {};
};

/** A flag is on when it is true, or when it is a group with anything true in it. */
export const flagOn = (value: unknown): boolean => {
  if (value === true) return true;
  if (value && typeof value === 'object') return Object.values(value as Blob).some(flagOn);
  return false;
};

const moduleOf = (plan: PricingPlan, key: string): Blob | null => {
  const m = planFeatures(plan)[key];
  return m && typeof m === 'object' ? (m as Blob) : null;
};

const moduleShown = (plan: PricingPlan, key: string): boolean => {
  const m = moduleOf(plan, key);
  return !!m && m.IS_SHOW !== false;
};

const accessOf = (plan: PricingPlan, key: string): Blob => {
  const a = moduleOf(plan, key)?.access;
  return a && typeof a === 'object' ? (a as Blob) : {};
};

/* Every module any of these plans mentions, ours first, the rest after. */
export const moduleKeys = (plans: PricingPlan[]): string[] => {
  const seen = new Set<string>();
  for (const p of plans) for (const k of Object.keys(planFeatures(p))) if (!HIDDEN_MODULES.has(k)) seen.add(k);
  const known = MODULE_ORDER.filter((k) => seen.has(k));
  const rest = [...seen].filter((k) => !MODULE_ORDER.includes(k)).sort();
  return [...known, ...rest];
};

/* ---------------------------------------------------------------------------
   What a quoted column inherits.

   A quoted plan is the top of its ladder, and the card already sells it as
   "everything in the plans beside it, without the seat ceiling". Its record,
   though, is usually left unconfigured: nobody buys it through the checkout,
   so nobody fills in its feature flags. Read literally, that record prints a
   column of dashes beside the priced plans - a table saying the enterprise
   plan can do nothing, which is both the opposite of what is being sold and
   worse than printing nothing at all.

   So a quoted column inherits the ticks of every priced plan below it on the
   ladder, and adds whatever its own record switches on. Three things it
   deliberately cannot do: it never invents a capability no priced plan in the
   table has (inheritance only ever repeats something we already sell), it
   never takes a tick away from a record that has one, and it never inherits
   from a plan above it. A quoted plan whose record IS configured therefore
   behaves exactly as it does today - the inheritance can only fill blanks.

   Every plan below it, rather than only the dearest one, because the rungs
   are not always cumulative. The AI ladder sells a voice agent and a chat
   agent side by side, and neither is a superset of the other; inheriting only
   from the rung directly beneath would leave the quoted plan at the top of
   the ladder showing FEWER ticks than a plan costing less than it - which is
   both wrong and the opposite of the effect this is here to produce. The
   quoted column has to be the fullest column, as Dialpad's Enterprise is.

   For each column this returns the indices it inherits from - empty when it
   inherits from nothing, because it is priced or nothing priced sits below
   it. */
export const inheritSources = (plans: PricingPlan[]): number[][] => {
  const out: number[][] = [];
  const pricedSoFar: number[] = [];
  plans.forEach((plan, i) => {
    const quoted = billingModelOf(plan) === 'QUOTE';
    out.push(quoted ? [...pricedSoFar] : []);
    if (!quoted) pricedSoFar.push(i);
  });
  return out;
};

/* Fill a quoted column's blanks from the priced columns it inherits from. The
   sources are always priced columns, which are never rewritten, so the order
   the cells are visited in cannot matter.

   Exported because the table the page actually draws is built in
   plan-parity.ts, from its own rows, and a quoted column has to behave the
   same way whichever set of rows it is answering. Keeping the rule here means
   there is one of it. */
export const withInheritedTicks = (cells: CompareCell[], from: number[][]): CompareCell[] =>
  cells.map((cell, i) =>
    cell.kind === 'none' && from[i].some((src) => cells[src].kind === 'check') ? CHECK : cell,
  );

const featureGroups = (plans: PricingPlan[]): CompareGroup[] => {
  const groups: CompareGroup[] = [];
  const from = inheritSources(plans);
  for (const key of moduleKeys(plans)) {
    const flags: string[] = [];
    for (const p of plans) for (const f of Object.keys(accessOf(p, key))) if (!flags.includes(f)) flags.push(f);
    const rows: CompareRow[] = [];
    if (flags.length) {
      for (const flag of flags) {
        /* A module that is switched off takes its flags off with it, whatever
           the flags themselves still say inside it. */
        const cells = withInheritedTicks(
          plans.map((p) => (moduleShown(p, key) && flagOn(accessOf(p, key)[flag]) ? CHECK : NONE)),
          from,
        );
        /* Inheriting can only copy a tick a priced column already has, so this
           test drops exactly the rows it dropped before. */
        if (cells.some((c) => c.kind === 'check'))
          rows.push({ key: `${key}.${flag}`, label: flagLabel(key, flag), cells });
      }
    } else {
      const cells = withInheritedTicks(plans.map((p) => (moduleShown(p, key) ? CHECK : NONE)), from);
      if (cells.some((c) => c.kind === 'check'))
        rows.push({ key: `${key}.included`, label: MODULE_ONLY_ROW[key] || moduleLabel(key), cells });
    }
    if (rows.length) groups.push({ key, label: moduleLabel(key), rows });
  }
  return groups;
};

const specGroup = (plans: PricingPlan[]): CompareGroup | null => {
  const rows: CompareRow[] = [];
  for (const spec of SPEC_ROWS) {
    const raw = plans.map(spec.cell);
    /* Whether the row exists at all is decided by what the records actually
       said, before any "As agreed" is written in - so a quoted column can
       never conjure a row out of nothing. */
    if (!raw.some((c) => c.kind !== 'none')) continue;
    /* "As agreed" only replaces a blank, and only on an allowance row of a
       quoted plan. */
    const cells = spec.negotiable
      ? raw.map((c, i) => (c.kind === 'none' && billingModelOf(plans[i]) === 'QUOTE' ? text('As agreed') : c))
      : raw;
    rows.push({ key: spec.key, label: spec.label, cells });
  }
  return rows.length ? { key: 'plan', label: "What's included", rows } : null;
};

/** The whole table for one product's visible plans, already in card order.

   NOT what the pricing page draws. The page builds its rows in plan-parity.ts
   - one named set per product, mirroring the reference comparison - and takes
   only the column heads and the shared rules (compareColumns, inheritSources,
   withInheritedTicks, flagOn) from here. This builds every row the records
   happen to carry, which is a different table and still the one the tests in
   tests/plan-compare-test.cjs cover.

   Say it plainly because on 19 Sep it was not said: a fix was written into
   this function while the page rendered from the other one, both merged
   without a conflict, and the tests went on passing against code nobody could
   see. Anything about how a column behaves belongs in a shared helper both
   builders call, and is proved through the rendered page in
   tests/pricing-page-test.cjs. */
export const buildCompare = (plans: PricingPlan[], cycle: Cycle, popularUuid: string | null): CompareTable => {
  const columns = compareColumns(plans, cycle, popularUuid);
  const spec = specGroup(plans);
  return { columns, groups: [...(spec ? [spec] : []), ...featureGroups(plans)] };
};

/* A cell is the same as another when it says the same thing. */
const sameCell = (a: CompareCell, b: CompareCell): boolean =>
  a.kind === b.kind && (a.kind !== 'text' || a.text === (b as { text: string }).text);

/** The rows where the plans actually differ.

   Sixty rows is a fair description of the product and a poor way to choose a
   plan: most of them are a tick in every column. This drops the rows that are
   identical everywhere, so what is left is the reason to pay more. A group
   left with nothing goes too. With one column there is nothing to compare, so
   the table comes back whole. */
export const onlyDifferences = (table: CompareTable): CompareTable => {
  if (table.columns.length < 2) return table;
  const groups = table.groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => r.cells.some((c) => !sameCell(c, r.cells[0]))) }))
    .filter((g) => g.rows.length);
  return { ...table, groups };
};

/** How many rows the table holds, for the "N things compared" line. */
export const compareRowCount = (table: CompareTable): number =>
  table.groups.reduce((n, g) => n + g.rows.length, 0);
