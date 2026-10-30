/* Licensing: the four sample organizations of the user guide, for previews and
   tests ONLY.

   TEST DATA. The plan list below mirrors the shape of the server's
   /api/plan/list records and the prices the guide prints; the add-on list
   mirrors /api/company-addon/catalogue. None of it is ever shown on the live
   site: production reads both from the server (http-api.ts) and the preview
   driver is not loaded in a production build.

   Today in the samples is 2026-10-14 and the single renewal day is 2026-11-14. */

import { buildBill, cycleMonths, daysBetween, prorateCents, type PricingPlan } from './rules';
import { addonMonthlyCents } from './estimate';
import type {
  AddonCatalogueItem,
  Group,
  HeldAddon,
  Invoice,
  LicensingSettings,
  Location,
  Order,
  Organization,
  Payment,
  Person,
  Seat,
  Subscription,
  LicensingSnapshot,
} from './types';

export const SEED_TODAY = '2026-10-14';
export const SEED_RENEWAL = '2026-11-14';

/* ------------------------------------------------------------------ plans */

/* What each plan includes, as on the guide's Included capabilities (the cards read the first eight). Test data. */
const GUIDE_BULLETS: Record<string, string[]> = {
  "bp-std": [
    "Unlimited calling to the US and Canada",
    "2,000 landline minutes a month across 20 European countries",
    "100 texts and 50 picture messages a month",
    "One local number and 5 GB of call recording",
    "Auto attendant, voicemail and up to 3 departments",
    "AI call summaries, video meetings and desk phones"
  ],
  "bp-pro": [
    "Unlimited calling to the US and Canada",
    "2,000 landline minutes a month across 20 European countries",
    "100 texts and 50 picture messages a month",
    "One local number and 5 GB of call recording",
    "Auto attendant, voicemail and up to 3 departments",
    "AI call summaries, video meetings and desk phones",
    "500 texts and 100 picture messages a month",
    "Extra and international numbers, extensions and hold queues",
    "Up to 25 departments and multiple sites",
    "CRM, Teams and Zapier integrations, API and webhooks",
    "Always-on recording and call quality reports"
  ],
  "bp-ult": [
    "Unlimited calling to the US and Canada",
    "2,000 landline minutes a month across 20 European countries",
    "100 texts and 50 picture messages a month",
    "One local number and 5 GB of call recording",
    "Auto attendant, voicemail and up to 3 departments",
    "AI call summaries, video meetings and desk phones",
    "500 texts and 100 picture messages a month",
    "Extra and international numbers, extensions and hold queues",
    "Up to 25 departments and multiple sites",
    "CRM, Teams and Zapier integrations, API and webhooks",
    "Always-on recording and call quality reports",
    "Unlimited calling in Canada and the United States, per seat",
    "1,000 texts a month, per seat",
    "4 phone numbers included",
    "Local, mobile and toll-free numbers",
    "100 GB recording storage",
    "$20 calling credit to start"
  ],
  "bp-ent": [
    "Unlimited calling to the US and Canada",
    "2,000 landline minutes a month across 20 European countries",
    "100 texts and 50 picture messages a month",
    "One local number and 5 GB of call recording",
    "Auto attendant, voicemail and up to 3 departments",
    "AI call summaries, video meetings and desk phones",
    "500 texts and 100 picture messages a month",
    "Extra and international numbers, extensions and hold queues",
    "Up to 25 departments and multiple sites",
    "CRM, Teams and Zapier integrations, API and webhooks",
    "Always-on recording and call quality reports",
    "Unlimited calling in Canada and the United States, per seat",
    "1,000 texts a month, per seat",
    "4 phone numbers included",
    "Local, mobile and toll-free numbers",
    "100 GB recording storage",
    "$20 calling credit to start",
    "Everything in the plans beside it, without the seat ceiling",
    "Volume pricing, invoicing and a signed agreement",
    "A named contact for onboarding and support"
  ],
  "sell-ess": [
    "Preview campaigns, with preview and wrap-up timers",
    "Calling hours, do-not-call, attempt limits and consent rules",
    "Contact lists, groups and imports",
    "Call scripts, dispositions and callback scheduling",
    "Live campaign monitor, reports and call logs",
    "2,000 calling minutes included per seat"
  ],
  "sell-adv": [
    "Preview campaigns, with preview and wrap-up timers",
    "Calling hours, do-not-call, attempt limits and consent rules",
    "Contact lists, groups and imports",
    "Call scripts, dispositions and callback scheduling",
    "Live campaign monitor, reports and call logs",
    "2,000 calling minutes included per seat",
    "Progressive campaigns",
    "Answering machine detection"
  ],
  "sell-prem": [
    "Preview campaigns, with preview and wrap-up timers",
    "Calling hours, do-not-call, attempt limits and consent rules",
    "Contact lists, groups and imports",
    "Call scripts, dispositions and callback scheduling",
    "Live campaign monitor, reports and call logs",
    "2,000 calling minutes included per seat",
    "Progressive campaigns",
    "Answering machine detection",
    "Predictive campaigns",
    "An abandon-rate target that paces the dialer",
    "A minimum number of agents before predictive starts"
  ],
  "sup-ess": [
    "Queues, routing and a live wallboard",
    "Domestic calling included, with no per-minute meter",
    "Call recording, with retention set by your own policy",
    "Reports on queues, agents and outcomes",
    "HubSpot, Zoho and Zapier"
  ],
  "sup-adv": [
    "Queues, routing and a live wallboard",
    "Domestic calling included, with no per-minute meter",
    "Call recording, with retention set by your own policy",
    "Reports on queues, agents and outcomes",
    "HubSpot, Zoho and Zapier",
    "An AI agent that answers web chat on its own",
    "Hands the conversation to a person the moment it should"
  ],
  "sup-prem": [
    "Queues, routing and a live wallboard",
    "Domestic calling included, with no per-minute meter",
    "Call recording, with retention set by your own policy",
    "Reports on queues, agents and outcomes",
    "HubSpot, Zoho and Zapier",
    "An AI agent that answers web chat on its own",
    "Hands the conversation to a person the moment it should",
    "WhatsApp, Facebook, Instagram and Telegram in the same queue"
  ],
  "ai-voice": [
    "100 voice minutes included, then $0.25 a minute",
    "Answers, speaks and takes action",
    "Handoff to a person with the transcript",
    "Recording and transcript on every AI call",
    "Guardrails for what it may say and do",
    "Test it before you launch it"
  ],
  "ai-chat": [
    "1,000 replies included, then $0.02 a reply",
    "Web chat and Telegram",
    "Answers from your own documents and FAQs",
    "No-code builder",
    "Connector library for hundreds of business apps",
    "Conversation analytics"
  ]
};

const DESCRIPTIONS: Record<string, string> = {
  'bp-std': 'A small team that needs a proper phone number and a menu.',
  'bp-pro': 'A growing business with more than one office or team.',
  'bp-ult': 'Extensive functionality with added storage, analytics and advanced tools for large organizations.',
  'bp-ent': 'For larger teams that buy on a contract rather than a card.',
  'sell-ess': 'Preview dialling for a sales team working a list, with the compliance rules built in.',
  'sell-adv': 'Adds progressive dialling, so the next call starts as soon as an agent is free.',
  'sell-prem': 'Adds predictive dialling, paced against the abandon rate you set.',
  'sup-ess': 'A contact centre for a team whose job is answering customers.',
  'sup-adv': 'Adds an AI agent on chat, so routine questions are answered before anyone queues.',
  'sup-prem': 'Adds WhatsApp, Facebook, Instagram and Telegram, so every channel lands in the same queue.',
  'ai-voice': 'Callers who should be answered the moment they ring.',
  'ai-chat': 'A website that gets the same twenty questions all day.',
};

const plan = (
  uuid: string,
  name: string,
  line: 'BUSINESS' | 'SELL' | 'CX' | 'AI',
  rank: number,
  month: number,
  year: number,
  o: { salesLed?: boolean; trial?: boolean; quote?: boolean; minSeats?: number; maxSeats?: number } = {},
): PricingPlan => ({
  uuid,
  plan_name: name,
  description: DESCRIPTIONS[uuid] ?? `${name} (test data)`,
  pricing_bullets: GUIDE_BULLETS[uuid] ?? [],
  product_line: line,
  tier_rank: rank,
  min_seats: o.minSeats ?? 1,
  licenses: o.maxSeats ?? 500,
  sales_led: o.salesLed ? 1 : 0,
  trial_period: o.trial ? 14 : 0,
  billing_model: o.quote ? 'QUOTE' : 'PER_SEAT',
  show_on_pricing: 1,
  status: 'A',
  cost: o.quote
    ? []
    : [
        { type: 'MONTHLY', original_price: month, discount_price: 0, discount_enabled: false },
        { type: 'YEARLY', original_price: year, discount_price: 0, discount_enabled: false },
      ],
});

export const GUIDE_PLANS: PricingPlan[] = [
  plan('bp-std', 'Business phone Standard', 'BUSINESS', 1, 20, 204, { trial: true, maxSeats: 50 }),
  plan('bp-pro', 'Business phone Pro', 'BUSINESS', 2, 32, 326, { trial: true, minSeats: 3 }),
  plan('bp-ult', 'Business phone Ultimate', 'BUSINESS', 3, 0, 0, { quote: true, salesLed: true, maxSeats: 3000 }),
  plan('bp-ent', 'Business phone Enterprise', 'BUSINESS', 4, 0, 0, { quote: true, salesLed: true }),
  plan('sell-ess', 'Sell Essentials', 'SELL', 1, 45, 420, { trial: true, minSeats: 3 }),
  plan('sell-adv', 'Sell Advanced', 'SELL', 2, 99, 1020, { salesLed: true, minSeats: 3 }),
  plan('sell-prem', 'Sell Premium', 'SELL', 3, 155, 1560, { salesLed: true, minSeats: 5 }),
  plan('sup-ess', 'Support Essentials', 'CX', 1, 95, 960, { trial: true, minSeats: 3 }),
  plan('sup-adv', 'Support Advanced', 'CX', 2, 135, 1380, { salesLed: true, minSeats: 3 }),
  plan('sup-prem', 'Support Premium', 'CX', 3, 170, 1800, { salesLed: true, minSeats: 5 }),
  plan('ai-voice', 'AI voice agent', 'AI', 1, 45, 459),
  plan('ai-chat', 'AI chat agent', 'AI', 2, 25, 255),
];

/* ----------------------------------------------------------------- add-ons */

const ALL = GUIDE_PLANS.map((p) => p.uuid);
const ADDON_TEXT: Record<string, string> = {
  'ai-copilot': 'Live suggestions and call summaries for agents.',
  'screen-capture': 'Records the agent screen during calls for quality review.',
  'intl-pool': 'Shared pool of international minutes.',
  'wfm': 'Forecasting and scheduling.',
  'speech-analytics': 'Topic and sentiment analysis of conversations.',
  'voice-analytics': 'Analysis of recorded voice calls.',
  'predictive': 'Predicts which visitors to engage.',
  'adv-bots': 'Conversational bots for self-service.',
};

const addon = (
  id: string,
  name: string,
  priceCents: number | null,
  offered: string[],
  per: AddonCatalogueItem['per'] = 'user',
): AddonCatalogueItem => ({
  id,
  name,
  description: ADDON_TEXT[id] ?? `${name} (test data)`,
  per,
  priceCents,
  setupFeeCents: 0,
  purchasable: true,
  reason: null,
  maxQty: 500,
  overrides: Object.fromEntries(
    ALL.filter((u) => !offered.includes(u)).map((u) => [u, { state: 'NOT_AVAILABLE' as const, overridePriceCents: null }]),
  ),
});

const BP = ['bp-std', 'bp-pro', 'bp-ult', 'bp-ent'];
const SELL = ['sell-ess', 'sell-adv', 'sell-prem'];
const SUP = ['sup-ess', 'sup-adv', 'sup-prem'];

export const GUIDE_ADDONS: AddonCatalogueItem[] = [
  addon('ai-copilot', 'AI Copilot', 1500, ALL),
  addon('screen-capture', 'Agent screen capture', 1000, SUP),
  addon('intl-pool', 'International calling pool', 800, [...BP, ...SELL, ...SUP]),
  addon('wfm', 'Workforce Management (WFM)', 4000, SUP),
  addon('speech-analytics', 'Speech and text analytics', 2000, SUP),
  addon('voice-analytics', 'Voice analytics', 1800, SUP),
  addon('predictive', 'Predictive engagement', null, ['sup-prem']),
  addon('adv-bots', 'Advanced bots', null, ['sup-adv', 'sup-prem']),
];

/* ------------------------------------------------------------ record type */

/* One organization as the in-memory driver stores it: the snapshot's own
   fields (without the parts that depend on who is looking) plus bookkeeping. */
export interface OrgRecord extends Omit<LicensingSnapshot, 'me' | 'plans' | 'addonCatalogue' | 'showPrices'> {
  /* A billing-cycle switch waiting for the renewal ("Switch to annual"). */
  pendingCycle: 'MONTHLY' | 'YEARLY' | null;
  /* seatId -> order id of its scheduled plan change, to cancel it with it. */
  schedOrders: Record<string, string>;
  /* idempotency key -> the message of the call that used it. */
  idem: Record<string, string>;
  seq: number;
}

export const SAMPLE_ORG_IDS = {
  full: 'org-1001',
  afterSignup: 'org-1002',
  subscribed: 'org-1003',
  notSubscribed: 'org-1004',
} as const;

export const DEFAULT_SETTINGS: LicensingSettings = {
  upgradeCharge: 'full_price',
  pay: { renewal: 'card', seat: 'credits', plan_change: 'credits', addon: 'credits' },
  trialDays: 14,
  trialPlanUuids: GUIDE_PLANS.filter((p) => Number(p.trial_period) > 0).map((p) => p.uuid),
};

/* ----------------------------------------------------------------- builder */

interface PersonSpec {
  name: string;
  role: Person['role'];
  loc: number;
  group?: string;
  plan: string;
  invited?: boolean;
  /* On the roster but holding no licence (the guide's "people without a licence"). */
  noSeat?: boolean;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '');

interface OrgSpec {
  n: number;
  name: string;
  domain: string;
  owner: string;
  ownerPlan: string;
  locations: { name: string; address: string; region: string; timezone: string; groups: string[] }[];
  team: PersonSpec[];
  freeSeats: { plan: string; qty: number }[];
  subscribed: boolean;
  wallet: number;
  addons: { id: string; qty: number; people: string[] }[];
  /* Earlier bills and licence purchases, so Billing has a history (the guide's Invoices and payments). */
  history?: boolean;
}

const build = (spec: OrgSpec): OrgRecord => {
  const id = `org-${spec.n}`;
  const mk = (kind: string, i: number) => `${kind}-${spec.n}-${String(i).padStart(2, '0')}`;
  const locations: Location[] = spec.locations.map((l, i) => ({
    id: mk('loc', i + 1),
    name: l.name,
    address: l.address,
    region: l.region,
    timezone: l.timezone,
    adminPersonId: null,
    active: true,
  }));
  const groups: Group[] = [];
  spec.locations.forEach((l, li) =>
    l.groups.forEach((g) => groups.push({ id: mk('grp', groups.length + 1), locationId: locations[li].id, name: g })),
  );
  const groupId = (li: number, name?: string) => (name ? groups.find((g) => g.locationId === locations[li].id && g.name === name)?.id ?? null : null);

  const people: Person[] = [];
  const seats: Seat[] = [];
  let seatNo = 0;
  const addSeat = (personId: string | null, planUuid: string, status: Seat['status'], email: string | null) => {
    seatNo += 1;
    seats.push({
      id: mk('seat', seatNo),
      personId,
      planUuid,
      status,
      boughtAt: '2026-09-14T09:00:00Z',
      assignedAt: status === 'assigned' ? '2026-09-14T09:05:00Z' : null,
      invitedEmail: status === 'invited' ? email : null,
      scheduled: null,
      addonIds: [],
      history: [{ at: '2026-09-14T09:00:00Z', event: status === 'invited' ? 'Seat bought, invitation sent' : status === 'assigned' ? 'Seat bought and assigned' : 'Seat bought' }],
    });
  };

  const ownerId = mk('p', 1);
  people.push({ id: ownerId, name: spec.owner, email: `${slug(spec.owner)}@${spec.domain}`, role: 'owner', locationId: locations[0].id, groupId: null });
  if (spec.subscribed) addSeat(ownerId, spec.ownerPlan, 'assigned', null);

  spec.team.forEach((t, i) => {
    const pid = mk('p', i + 2);
    const email = `${slug(t.name)}@${spec.domain}`;
    people.push({ id: pid, name: t.name, email, role: t.role, locationId: locations[t.loc].id, groupId: groupId(t.loc, t.group) });
    if (!t.noSeat) addSeat(pid, t.plan, t.invited ? 'invited' : 'assigned', email);
    if (t.role === 'location_admin' && !locations[t.loc].adminPersonId) locations[t.loc].adminPersonId = pid;
  });
  if (!locations[0].adminPersonId) locations[0].adminPersonId = ownerId;
  for (const f of spec.freeSeats) for (let i = 0; i < f.qty; i += 1) addSeat(null, f.plan, 'unassigned', null);

  const held: HeldAddon[] = spec.addons.map((a) => ({
    addonId: a.id,
    qty: a.qty,
    assignedPersonIds: a.people.map((nm) => people.find((p) => p.name === nm)!.id),
    startsAt: '2026-09-14',
  }));
  for (const h of held) for (const pid of h.assignedPersonIds) seats.find((s) => s.personId === pid)?.addonIds.push(h.addonId);

  const org: Organization = {
    id,
    code: `ORG-${spec.n}`,
    name: spec.name,
    ownerPersonId: ownerId,
    state: 'active',
    subscribed: spec.subscribed,
    taxRate: 0,
    createdAt: '2026-09-14T09:00:00Z',
  };
  const subscription: Subscription | null = spec.subscribed
    ? { id: `SUB-${spec.n}`, cycle: 'MONTHLY', renewal: SEED_RENEWAL, cancelAtRenewal: false, trial: null, mainPlanUuid: spec.ownerPlan }
    : null;

  const rec: OrgRecord = {
    today: SEED_TODAY,
    org,
    subscription,
    settings: structuredClone(DEFAULT_SETTINGS),
    locations,
    groups,
    people,
    seats,
    heldAddons: held,
    wallet: { balanceCents: spec.wallet, autoTopUp: { on: false, belowCents: 2000, addCents: 10000 }, topUpSteps: [5000, 10000, 25000] },
    cards: spec.subscribed ? [{ id: `card-${spec.n}`, brand: 'Visa', last4: '4242', expires: '12/2028', primary: true }] : [],
    orders: [],
    payments: [],
    invoices: [],
    walletEntries: [],
    activity: [],
    salesRequests: [],
    pendingCycle: null,
    schedOrders: {},
    idem: {},
    seq: 100,
  };

  if (spec.subscribed) seedFirstBill(rec);
  if (spec.history) seedEarlierBills(rec);
  if (spec.history) rec.wallet.autoTopUp = { on: true, belowCents: 2000, addCents: 10000 };
  if (spec.wallet > 0 && spec.history) {
    /* Newest first, ending on the opening balance. Amounts are taken from the bills above where they exist. */
    const e = (i: number, at: string, kind: 'topup' | 'charge', amountCents: number, balanceAfterCents: number, note: string) =>
      rec.walletEntries.push({ id: `WAL-${spec.n}-${i}`, at, kind, amountCents, balanceAfterCents, note });
    e(5, '2026-10-14T10:20:00Z', 'charge', -2500, spec.wallet, '1 x AI chat agent seat for invited people');
    e(4, '2026-10-14T10:10:00Z', 'charge', -4000, spec.wallet + 2500, '2 x Business phone Standard seats for invited people');
    e(3, '2026-10-14T09:10:00Z', 'topup', 30000, spec.wallet + 6500, 'Card payment');
    e(2, '2026-09-25T11:00:00Z', 'charge', -2000, 0, '1 x Business phone Standard seat for invited people');
    e(1, '2026-09-13T09:10:00Z', 'topup', 2000, 2000, 'Card payment');
  } else if (spec.wallet > 0) {
    rec.walletEntries.push({ id: `WAL-${spec.n}-1`, at: '2026-09-14T09:10:00Z', kind: 'topup', amountCents: spec.wallet, balanceAfterCents: spec.wallet, note: 'Opening balance' });
  }
  rec.activity.push({ id: `ACT-${spec.n}-1`, at: '2026-09-14T09:00:00Z', actor: spec.owner, action: 'Organization created', detail: spec.name, result: 'done' });
  if (spec.history) {
    let a = 1;
    const act = (at: string, action: string, detail: string) => rec.activity.unshift({ id: `ACT-${spec.n}-${(a += 1)}`, at, actor: spec.owner, action, detail, result: 'done' });
    const seated = spec.team.filter((t) => !t.noSeat);
    seated.filter((t) => !t.invited).forEach((t, i) => act(`2026-09-${String(15 + (i % 6)).padStart(2, '0')}T10:00:00Z`, 'Licence assigned', `${t.name}, ${spec.locations[t.loc].name}${t.group ? `, ${t.group}` : ''}.`));
    seated.filter((t) => t.invited).forEach((t) => act('2026-10-14T09:00:00Z', 'Invitation sent', `${t.name}, ${spec.locations[t.loc].name}.`));
  }
  return rec;
};

/* The invoice, order and payment of the cycle that started today, so Billing
   has history on first open. Priced from the plan list like any other bill. */
const seedFirstBill = (rec: OrgRecord) => {
  const byUuid = new Map(GUIDE_PLANS.map((p) => [p.uuid, p]));
  const months = cycleMonths('MONTHLY');
  const bill = buildBill(
    rec.seats.filter((s) => s.status !== 'revoked').map((s) => ({ seatId: s.id, plan: byUuid.get(s.planUuid)! })),
    rec.heldAddons.flatMap((h) => {
      const item = GUIDE_ADDONS.find((a) => a.id === h.addonId)!;
      const unit = addonMonthlyCents(item, rec.subscription!.mainPlanUuid);
      return unit === null ? [] : [{ addonId: item.id, name: item.name, qty: h.qty, unitCents: unit * months }];
    }),
    'MONTHLY',
    rec.org.taxRate,
  );
  const n = rec.org.code.slice(-4);
  const at = '2026-10-14T09:00:00Z';
  const orderId = `ORD-${n}-1`;
  const invoice: Invoice = {
    id: `INV-${n}-1`,
    at,
    period: '14 Oct 2026 to 14 Nov 2026',
    lines: bill.lines.map((l) => ({ label: l.label, qty: l.qty, unitCents: l.unitCents, amountCents: l.amountCents })),
    subtotalCents: bill.subtotalCents,
    taxCents: bill.taxCents,
    totalCents: bill.totalCents,
    status: 'paid',
  };
  const order: Order = { id: orderId, at, kind: 'renewal', summary: 'Monthly renewal', amountCents: bill.totalCents, monthlyEffectCents: null, status: 'completed' };
  const payment: Payment = {
    id: `PAY-${n}-1`,
    at,
    method: 'card',
    cardLast4: '4242',
    amountCents: bill.totalCents,
    status: 'paid',
    orderId,
    invoiceId: invoice.id,
    note: 'Renewal paid by card',
  };
  rec.invoices.push(invoice);
  rec.orders.push(order);
  rec.payments.push(payment);
};

/* Earlier history for the full demo: two monthly bills and the licence purchases of
   the last weeks, all priced from the plan and add-on lists like any other bill.
   Every id continues the organization's own numbering. */
const seedEarlierBills = (rec: OrgRecord) => {
  const byUuid = new Map(GUIDE_PLANS.map((p) => [p.uuid, p]));
  const n = rec.org.code.slice(-4);
  const months = cycleMonths('MONTHLY');
  let k = rec.invoices.length;
  const add = (at: string, period: string, kind: Order['kind'], summary: string, lines: Invoice['lines'], note: string, monthlyEffectCents: number | null = null) => {
    k += 1;
    const subtotal = lines.reduce((t, l) => t + l.amountCents, 0);
    const inv: Invoice = { id: `INV-${n}-${k}`, at, period, lines, subtotalCents: subtotal, taxCents: 0, totalCents: subtotal, status: 'paid' };
    const ord: Order = { id: `ORD-${n}-${k}`, at, kind, summary, amountCents: subtotal, monthlyEffectCents, status: 'completed' };
    const pay: Payment = { id: `PAY-${n}-${k}`, at, method: 'card', cardLast4: '4242', amountCents: subtotal, status: 'paid', orderId: ord.id, invoiceId: inv.id, note };
    rec.invoices.push(inv);
    rec.orders.push(ord);
    rec.payments.push(pay);
  };
  const monthly = (plans: [string, number][], addons: [string, number][]) =>
    buildBill(
      plans.flatMap(([u, q]) => Array.from({ length: q }, (_, i) => ({ seatId: `h-${u}-${i}`, plan: byUuid.get(u)! }))),
      addons.flatMap(([id, q]) => {
        const item = GUIDE_ADDONS.find((a) => a.id === id)!;
        const unit = addonMonthlyCents(item, rec.subscription!.mainPlanUuid);
        return unit === null ? [] : [{ addonId: id, name: item.name, qty: q, unitCents: unit * months }];
      }),
      'MONTHLY',
      rec.org.taxRate,
    ).lines.map((l) => ({ label: `${l.label}${l.kind === 'plan' ? ' seats' : ''} (monthly)`, qty: l.qty, unitCents: l.unitCents, amountCents: l.amountCents }));
  add('2026-08-07T09:00:00Z', '7 Aug 2026 to 7 Sep 2026', 'renewal', 'Monthly bill, Aug 2026', monthly([['bp-pro', 10]], [['ai-copilot', 2]]), 'Monthly bill paid by card');
  add('2026-09-07T09:00:00Z', '7 Sep 2026 to 14 Oct 2026', 'renewal', 'Monthly bill, Sep 2026', monthly([['bp-pro', 12], ['bp-std', 1]], [['ai-copilot', 3], ['intl-pool', 1]]), 'Monthly bill paid by card');
  /* Licences bought part-way through the cycle: charged for the days left. */
  const left = daysBetween('2026-09-21', '2026-10-14');
  const days = daysBetween('2026-09-14', '2026-10-14');
  for (const [at, uuid, qty] of [['2026-09-21T10:00:00Z', 'bp-pro', 2], ['2026-09-21T10:05:00Z', 'sell-ess', 3], ['2026-09-21T10:10:00Z', 'sup-ess', 3]] as const) {
    const plan = byUuid.get(uuid)!;
    const unit = buildBill([{ seatId: 'x', plan }], [], 'MONTHLY', 0).lines[0].unitCents;
    const part = prorateCents(unit, days, left);
    add(at, '21 Sep 2026 to 14 Oct 2026', 'seats', `${qty} x ${plan.plan_name} licence, prorated to 14 Oct 2026`, [{ label: `${plan.plan_name} licence, prorated`, qty, unitCents: part, amountCents: part * qty }], 'Licences paid by card', unit * qty);
  }
  rec.invoices.sort((a, b) => (a.at < b.at ? 1 : -1));
  rec.orders.sort((a, b) => (a.at < b.at ? 1 : -1));
  rec.payments.sort((a, b) => (a.at < b.at ? 1 : -1));
};

/* -------------------------------------------------------------- the samples */

const NW_LOCS = [
  { name: 'New York', address: '350 5th Avenue, New York, NY', region: 'US-East', timezone: 'America/New_York', groups: ['Tier 1 Support', 'Tier 2 Support', 'Sales'] },
  { name: 'Austin', address: '600 Congress Avenue, Austin, TX', region: 'US-Central', timezone: 'America/Chicago', groups: ['Tier 1 Support', 'Sales'] },
  { name: 'Denver', address: '1700 Lincoln Street, Denver, CO', region: 'US-Mountain', timezone: 'America/Denver', groups: ['Tier 1 Support'] },
  { name: 'Seattle', address: '701 Fifth Avenue, Seattle, WA', region: 'US-West', timezone: 'America/Los_Angeles', groups: ['General'] },
];

const NW_TEAM: PersonSpec[] = [
  /* 19 seats used of 25 as on the guide: 14 assigned (New York 8, Austin 4, Denver 2, Seattle 0, the owner counted in New York) and 5 pending (1, 2, 0, 2). 22 people in all. */
  { name: 'Daniel Brooks', role: 'location_admin', loc: 0, plan: 'bp-pro' },
  { name: 'Noah Silva', role: 'group_admin', loc: 0, group: 'Tier 1 Support', plan: 'bp-std' },
  { name: 'Rita Gomez', role: 'agent', loc: 0, group: 'Tier 1 Support', plan: 'bp-std' },
  { name: 'Ava Chen', role: 'agent', loc: 0, group: 'Tier 1 Support', plan: 'bp-std' },
  { name: 'Liam Ortiz', role: 'agent', loc: 0, group: 'Tier 1 Support', plan: 'bp-std' },
  { name: 'Tom Becker', role: 'agent', loc: 0, group: 'Tier 1 Support', plan: 'bp-pro' },
  { name: 'Mia Khan', role: 'agent', loc: 0, group: 'Tier 2 Support', plan: 'bp-pro' },
  { name: 'Sofia Rossi', role: 'location_admin', loc: 1, plan: 'bp-pro' },
  { name: 'Zoe Park', role: 'agent', loc: 1, group: 'Tier 1 Support', plan: 'sell-ess' },
  { name: 'Marcus Lee', role: 'agent', loc: 1, group: 'Tier 1 Support', plan: 'bp-pro' },
  { name: 'Hannah Kim', role: 'agent', loc: 1, group: 'Sales', plan: 'bp-pro' },
  { name: 'Omar Haddad', role: 'location_admin', loc: 2, plan: 'bp-pro' },
  { name: 'Isla Moore', role: 'agent', loc: 2, group: 'Tier 1 Support', plan: 'sup-ess' },
  { name: 'Sam Lee', role: 'agent', loc: 0, group: 'Tier 1 Support', plan: 'bp-pro', invited: true },
  { name: 'Priya Shah', role: 'agent', loc: 1, group: 'Tier 1 Support', plan: 'bp-pro', invited: true },
  { name: 'Ben Ali', role: 'agent', loc: 1, group: 'Tier 1 Support', plan: 'sell-ess', invited: true },
  { name: 'Grace Lee', role: 'location_admin', loc: 3, group: 'General', plan: 'bp-std', invited: true },
  { name: 'Owen Price', role: 'agent', loc: 3, group: 'General', plan: 'ai-chat', invited: true },
  /* Three more on the roster with no licence, as on the guide (22 people, 19 seats used). */
  { name: 'Priya Nair', role: 'agent', loc: 1, group: 'Tier 1 Support', plan: 'bp-std', noSeat: true },
  { name: 'Nina Petrov', role: 'agent', loc: 2, group: 'Tier 1 Support', plan: 'bp-std', noSeat: true },
  { name: 'Luca Moretti', role: 'agent', loc: 0, group: 'Tier 2 Support', plan: 'bp-std', noSeat: true },
];

const oneLoc = (name: string, address: string) => [{ name, address, region: 'US-East', timezone: 'America/New_York', groups: ['Front desk'] }];

/* A fresh copy of the four organizations. */
export const buildSampleOrgs = (): OrgRecord[] => [
  build({
    n: 1001,
    name: 'Northwind Health',
    domain: 'northwindhealth.example',
    owner: 'Maya Patel',
    ownerPlan: 'bp-pro',
    locations: NW_LOCS,
    team: NW_TEAM,
    freeSeats: [
      { plan: 'bp-pro', qty: 3 },
      { plan: 'sell-ess', qty: 1 },
      { plan: 'sup-ess', qty: 2 },
    ],
    subscribed: true,
    history: true,
    wallet: 23500,
    addons: [
      { id: 'ai-copilot', qty: 3, people: ['Daniel Brooks', 'Noah Silva'] },
      { id: 'intl-pool', qty: 2, people: ['Mia Khan'] },
    ],
  }),
  build({
    n: 1002,
    name: 'Acme Clinic',
    domain: 'acmeclinic.example',
    owner: 'Priya Shah',
    ownerPlan: 'bp-std',
    locations: oneLoc('Main clinic', '12 Harbor Road, Boston, MA'),
    team: [
      { name: 'Devon Hall', role: 'agent', loc: 0, group: 'Front desk', plan: 'bp-std', invited: true },
      { name: 'Lena Fox', role: 'agent', loc: 0, group: 'Front desk', plan: 'bp-std', invited: true },
      { name: 'Marc Dubois', role: 'agent', loc: 0, group: 'Front desk', plan: 'bp-std' },
    ],
    freeSeats: [],
    subscribed: true,
    wallet: 5000,
    addons: [],
  }),
  build({
    n: 1003,
    name: 'Blue River Dental',
    domain: 'blueriverdental.example',
    owner: 'Carla Nguyen',
    ownerPlan: 'bp-std',
    locations: oneLoc('Blue River office', '88 River Street, Portland, OR'),
    team: [],
    freeSeats: [],
    subscribed: true,
    wallet: 0,
    addons: [],
  }),
  build({
    n: 1004,
    name: 'Acme Support',
    domain: 'acmesupport.example',
    owner: 'Sam Okafor',
    ownerPlan: 'bp-std',
    locations: oneLoc('Head office', '1 Market Street, Chicago, IL'),
    team: [],
    freeSeats: [],
    subscribed: false,
    wallet: 0,
    addons: [],
  }),
];

export const SAMPLE_ORG_LABELS: Record<string, string> = {
  'org-1001': 'Northwind Health (full demo)',
  'org-1002': 'Acme Clinic (after sign-up)',
  'org-1003': 'Blue River Dental (subscribed, no people)',
  'org-1004': 'Acme Support (not subscribed)',
};

