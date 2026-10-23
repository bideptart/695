/* The extras a company can have on top of its plan, and which it already has.
 *
 * An add-on is not a switch on this screen. It is a licence bought per seat,
 * per number or per account, the same way the plan itself is, and it changes
 * what a person's line can do. That distinction matters for the wording: "add"
 * and "remove" here mean buying and returning licences, not flicking something
 * on.
 *
 * Three rules shape everything below, and all three come from the same place -
 * a billing screen that states something untrue turns into a refund
 * conversation.
 *
 *   EVERY FIGURE IS THE SERVER'S. Which add-ons exist, what each is called,
 *   what it costs, what it is charged against, its one-off fee, whether it can
 *   be bought here and why not all come from `GET /api/company-addon/catalogue`
 *   - the `addon_catalogue` table the provider edits in the back office. The
 *   two AI agents are plans of their own, priced by their records on
 *   `/api/plan/list`. This file used to read a price list kept in the portal
 *   (`CATALOGUE_ADD_ONS`); a price changed in the back office then showed the
 *   old figure here until somebody shipped the portal again. It holds no
 *   price, no allowance and no limit now, and it never fills one in: a figure
 *   the server did not send is said in words.
 *
 *   WHAT THE SERVER DOES NOT LIST IS NOT OFFERED. There is no card for an
 *   add-on that is missing from the catalogue, however well this file could
 *   describe it.
 *
 *   The on/off state is read, never assumed. Whether a company has an add-on
 *   is decided by what it holds and by the switch the SERVER names for that
 *   add-on (`entitlement_key`, set in the back office) in the feature tree the
 *   platform reports - so the badge on each card is the truth about that
 *   account, not a guess, and not a mapping kept in the portal.
 *
 * What stays here is wording that is not a figure - what an add-on is for and
 * what it saves somebody doing - keyed by the server's own id.
 *
 * The same file works out the "User licences" view for Licences & resources:
 * the plan seats as quantity × the record's monthly rate, with what each seat
 * includes nested under it. It lives here rather than in the page because it is
 * money arithmetic, and money arithmetic gets a test.
 */

import { priceView, productOf } from './pricing-cards';
import { describeStoredAllowance } from './plan-catalogue';
import { knownNumber, roundMoney } from './billing-money';
import { FAX_ADDON_KEY } from './fax-line-capacity';

/* Where an add-on hangs on the bill. The reference bill nests per-seat add-ons
   under the user licence, per-number ones under the numbers, and the rest on
   their own; the screens group the same way so the bill and the catalogue
   read alike. */
export type AddOnGroup = 'seat' | 'number' | 'account';

export const GROUP_LABEL: Record<AddOnGroup, { title: string; blurb: string }> = {
  seat: { title: 'Per user licence', blurb: 'Bought for each seat, and billed under that seat.' },
  number: { title: 'Per number', blurb: 'Bought for each number or line, and billed with the plan.' },
  account: { title: 'For the whole account', blurb: 'Not tied to a seat or a number.' },
};

export const GROUP_ORDER: AddOnGroup[] = ['seat', 'number', 'account'];

/* Which source prices this add-on: a row of the server's add-on catalogue, or
   a plan record on the live plan list, found by product line and tier. The
   allowance fields name which columns on that record say what is included and
   what a unit costs past it. */
export type PriceSource =
  | { kind: 'catalogue'; id: string }
  | {
      kind: 'plan';
      tier: string;
      allowance: { includedField: string; rateField: string; unit: string };
    };

export interface AddOn {
  /* The server's key: `addon_catalogue.addon_key`. Held rows carry it as
     `addon_id`, and a quote and a purchase are asked for by it. */
  id: string;
  /* From the server. */
  name: string;
  /* One line, in the customer's language, not the platform's. No figures. */
  summary: string;
  /* What a customer stops paying for, or stops doing by hand, if they take it.
     This is the line that tells somebody whether it is worth the money. */
  replaces: string;
  /* How it is charged, in words, from the server's unit. */
  billing: string;
  group: AddOnGroup;
  source: PriceSource;
  /* The dotted path in the company's feature tree that the server switches on
     for this add-on - the catalogue row's `entitlement_key`, set in the back
     office - or unset where the row names none. It is the server's: the portal
     used to keep a path of its own per add-on (`calling_rates` for the
     international pool, `virtual_numbers` for an extra number), and so said
     "On your plan" of an add-on nobody had bought, because the module that
     path belongs to was switched on. */
  entitlementKey?: string;
  /* Extra detail worth expanding, where there is any. No figures. */
  detail?: string[];

  /* Per month, in US dollars, from the server. Undefined means the server has
     set no price, and the screen says so in words. */
  monthlyPrice?: number;
  /* What the price is charged against, from the server ("seat", "number"). */
  per?: string;
  /* Charged once when one is bought. Undefined when the server set none. */
  setupFee?: number;
  /* Whether it can be bought from this screen, and the server's sentence for
     why not. */
  purchasable: boolean;
  reason: string | null;
  /* The most that may be held, from the server. Null means no limit - the
     catalogue writes that as 0, which is not "none may be held". */
  maxQty: number | null;
  /* Set when the company's plan includes it at no charge. */
  includedWithPlan?: boolean;
  /* What each one brings, where the server's row says so. */
  grants?: GrantLine[];
  /* For a plan-priced card: what the monthly price includes, in what unit, and
     what each unit costs once the allowance is used up. From the plan record. */
  included?: number;
  includedUnit?: string;
  overageRate?: number;
}

/* What an add-on costs this month: the monthly price, plus anything used beyond
   the allowance. Kept here and tested because it is money - the same sum done
   slightly differently on two screens is how a bill stops matching a quote. */
export const estimateMonthlyCost = (
  addOn: Pick<AddOn, 'monthlyPrice' | 'included' | 'overageRate'>,
  used?: number,
): { total: number; base: number; overage: number; overUnits: number } | null => {
  if (addOn.monthlyPrice === undefined) return null;

  const base = addOn.monthlyPrice;
  const allowance = addOn.included ?? 0;
  const rate = addOn.overageRate ?? 0;

  /* Usage we do not know is not usage of zero. Without a figure the honest
     answer is the base price alone, not a total implying nothing was used. */
  const consumed = Number.isFinite(used as number) ? Math.max(0, used as number) : 0;
  const overUnits = Math.max(0, consumed - allowance);
  /* Rounded to the cent at the end rather than per unit: rounding each minute
     first drifts by whole cents over thousands of them. */
  const overage = Math.round(overUnits * rate * 100) / 100;

  return { total: Math.round((base + overage) * 100) / 100, base, overage, overUnits };
};

/* ------------------------------------------------- the server's catalogue */

/* One row of `GET /api/company-addon/catalogue`, as this file reads it. */
export interface CatalogueRow {
  id: string;
  name: string;
  /* Null: the server sent no usable figure. */
  price: number | null;
  setupFee: number | null;
  per: string;
  /* Null: no limit (the server's 0). */
  maxQty: number | null;
  purchasable: boolean;
  reason: string | null;
  grants: Record<string, unknown> | null;
  /* The switch this add-on turns on in the company's feature tree, as a dotted
     path, or null when the back office names none. */
  entitlementKey: string | null;
  /* The server's `included`: the company's plan has it at no charge. The row
     is already what applies to this company - its plan's own price, and
     "Not available on your plan." where the plan does not sell it. */
  includedWithPlan: boolean;
}

const words = (value: unknown): string => String(value ?? '').trim();

const parseGrants = (value: unknown): Record<string, unknown> | null => {
  let parsed = value;
  /* The column is JSON, and arrives parsed or as text depending on who
     serialised the row. */
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return null;
    }
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
};

/* The catalogue rows out of the endpoint's answer, or null when there is no
   answer to read - the request has not returned, or it failed. Null and an
   empty list are different: an empty list is the server saying nothing is on
   offer, and null is this page not knowing. */
export const readCatalogue = (response: unknown): CatalogueRow[] | null => {
  const r = response as any;
  const list = r?.data?.data?.result?.addons ?? r?.data?.result?.addons ?? r?.result?.addons ?? r?.addons;
  if (!Array.isArray(list)) return null;

  const seen = new Set<string>();
  const rows: CatalogueRow[] = [];
  for (const raw of list) {
    const id = words(raw?.id ?? raw?.addon_key).toLowerCase();
    /* A row with no key cannot be quoted or bought, and one with no name
       cannot be put on a card. Neither is given a name made up here. */
    if (!id || !words(raw?.name) || seen.has(id)) continue;
    seen.add(id);
    const max = knownNumber(raw?.max_qty);
    rows.push({
      id,
      name: words(raw.name),
      price: knownNumber(raw?.price),
      setupFee: knownNumber(raw?.setup_fee),
      per: words(raw?.per),
      maxQty: max !== null && max > 0 ? Math.floor(max) : null,
      purchasable: raw?.purchasable === true || raw?.purchasable === 1,
      reason: words(raw?.reason) || null,
      grants: parseGrants(raw?.grants),
      entitlementKey: words(raw?.entitlement_key) || null,
      includedWithPlan: raw?.included === true,
    });
  }
  return rows;
};

/* What each one brings, as a line for the card: a label and a sentence built
   from the server's own number. */
export interface GrantLine {
  label: string;
  text: string;
}

/* Only grants this screen knows how to say. An unknown key is left out, not
   printed raw. The fax line's grants are not said from here: its card reads
   `POST /api/fax/licence`, which gives them after the company's plan override. */
export const grantLines = (grants: Record<string, unknown> | null | undefined): GrantLine[] => {
  const lines: GrantLine[] = [];
  const minutes = knownNumber(grants?.intl_pool_minutes);
  if (minutes !== null && minutes > 0) {
    lines.push({
      label: 'What each one adds',
      text: `${minutes.toLocaleString('en-US')} international landline minutes a month, added to the pool the account shares.`,
    });
  }
  /* Live call translation: a monthly package with minutes in it, then a
     per-minute rate taken from the account balance. Both figures are the row's. */
  const xlMinutes = knownNumber(grants?.translation_included_minutes);
  const xlRate = knownNumber(grants?.translation_rate_per_minute);
  if (xlMinutes !== null && xlMinutes > 0) {
    lines.push({
      label: 'Included each month',
      text: `${xlMinutes.toLocaleString('en-US')} minutes of translated calls, shared by everyone on the account.`,
    });
  }
  if (xlRate !== null && xlRate > 0) {
    lines.push({
      label: 'After that',
      text: `$${xlRate.toFixed(2)} for each started minute of translation, taken from the account balance.`,
    });
  }
  return lines;
};

/* ----------------------------------------------- wording, keyed by the id */

interface Prose {
  summary: string;
  replaces: string;
  group?: AddOnGroup;
  detail?: string[];
}

/* What each add-on is for. Nothing in here is a price, an allowance or a
   limit - those are the server's - and nothing in here puts a card on the
   page: a card exists because the server listed the id. An id the server lists
   and this table does not know still gets its card, with the server's name
   and figures and no description. Nor does anything in here say which switch
   an add-on turns on: that is the row's `entitlement_key`. */
const PROSE: Record<string, Prose> = {
  international: {
    summary: 'More international landline minutes, on top of what your plan includes.',
    replaces: 'Replaces per-minute charges for landline calls to the countries your plan already covers.',
    detail: [
      'Adds to the pooled international minutes your plan includes; the pool is shared across the account.',
      'Past the pool, calls carry on at the per-country rate on the destinations page rather than being blocked.',
      'Unused minutes do not carry over to the following month.',
    ],
  },
  'ai-copilot': {
    summary: 'Transcripts, summaries and sentiment on your own calls.',
    replaces: 'Replaces writing up calls by hand.',
  },
  'screen-capture': {
    summary: "Record the agent's screen alongside the call.",
    replaces: 'Replaces asking an agent what was on their screen when a call went wrong.',
  },
  'toll-free': {
    summary: 'A number that costs your callers nothing to ring.',
    replaces: 'Replaces callers paying to reach you.',
  },
  'extra-number': {
    summary: 'Another number on the same account.',
    replaces: 'Replaces sharing one number across a whole team.',
  },
  'spam-watch': {
    summary: 'Watch whether your numbers get flagged, and get them cleared.',
    replaces: 'Replaces finding out your number is flagged when nobody answers it any more.',
  },
  fax: {
    summary: 'Send and receive fax from the portal, on a number of its own.',
    replaces: 'Replaces a physical fax line.',
    group: 'number',
    detail: [
      'A fax line is its own number, for fax only, and belongs to one person. Their faxes arrive in their Inbox.',
      'A licence is used when a line is added and is spare again when that line is released. It is billed whether or not it is in use; once stopped it ends with the period.',
      'Each line has its own pages each month. They are not shared between lines, and pages beyond them are charged per page.',
    ],
  },
  storage: {
    summary: 'More room for recordings beyond what the plan includes.',
    replaces: 'Replaces deleting old recordings to make room.',
    group: 'account',
  },
  compliance: {
    summary: 'Brand and campaign registration so your texts get delivered.',
    replaces: 'Replaces texts that never arrive because the carrier filtered them.',
    group: 'account',
  },
  'room-device': {
    summary: 'A licence for a phone in a meeting room.',
    replaces: 'Replaces a personal seat sitting in a meeting room.',
    group: 'account',
  },
  'call-translation': {
    summary: 'Each person on a call hears the other in their own language, live.',
    replaces: 'Replaces booking an interpreter, or not taking the call.',
    group: 'account',
    detail: [
      'Turn it on during any call with the Translate button: pick your language and theirs. 24 languages, including Hindi, Tamil, Telugu, Bengali, Marathi, Spanish and Arabic.',
      'Works on calls between colleagues and with outside numbers, either direction. Pause any time to hear each other directly.',
      'Only minutes while translation is running count. Speech is translated by Google Gemini and arrives a few seconds after it is spoken.',
    ],
  },
  'large-meeting': {
    summary: 'Meetings larger than your plan allows.',
    replaces: 'Replaces a separate webinar subscription.',
    group: 'account',
  },
};

/* Where a card sits when the wording above does not place it: by what the
   server says it is charged against. */
const groupOf = (per: string): AddOnGroup => {
  const unit = per.trim().toLowerCase();
  if (unit === 'seat' || unit === 'user') return 'seat';
  if (unit === 'number' || unit === 'line') return 'number';
  return 'account';
};

/* "Charged per seat, each month." The unit is the server's word, printed as it
   came. With no unit sent, nothing is said about one. */
const billingOf = (row: CatalogueRow): string => {
  if (row.includedWithPlan) return 'Included with your plan.';
  return row.per ? `Charged per ${row.per}, each month.` : 'Charged each month.';
};

/* One card from one catalogue row. Name, price, unit, one-off fee, whether it
   can be bought and why not are the row's; only the description is ours. */
export const cardFromCatalogue = (row: CatalogueRow): AddOn => {
  const prose = PROSE[row.id];
  return {
    id: row.id,
    name: row.name,
    summary: prose?.summary ?? '',
    replaces: prose?.replaces ?? '',
    billing: billingOf(row),
    group: prose?.group ?? groupOf(row.per),
    source: { kind: 'catalogue', id: row.id },
    entitlementKey: row.entitlementKey ?? undefined,
    detail: prose?.detail,
    /* 0 is what an unset price looks like in a catalogue (see `priceLine`), so
       it is carried as "no price" and never as a figure. */
    monthlyPrice: row.price !== null && row.price > 0 ? row.price : undefined,
    per: row.per || undefined,
    setupFee: row.setupFee !== null && row.setupFee > 0 ? row.setupFee : undefined,
    purchasable: row.purchasable,
    reason: row.reason,
    maxQty: row.maxQty,
    includedWithPlan: row.includedWithPlan || undefined,
    grants: row.id === FAX_ADDON_KEY ? [] : grantLines(row.grants),
  };
};

/* ------------------------------------------------------- plan-priced cards */

interface AgentCard {
  id: string;
  tier: string;
  summary: string;
  replaces: string;
  allowance: { includedField: string; rateField: string; unit: string };
  detail?: string[];
}

/* The two AI agents. They are sold as plans of their own since 15 Sep 2026,
   not as add-ons, so they are not in the add-on catalogue: each is priced by
   its record on the live plan list, and has a card only when that list has
   the record. */
const AGENT_CARDS: AgentCard[] = [
  {
    id: 'ai_voice',
    tier: 'AI voice agent',
    summary: 'An AI voice that answers and speaks to callers, sold as a licence of its own.',
    replaces: 'Replaces somebody having to pick up simply to find out what a caller wants.',
    allowance: { includedField: 'ai_call_free_minutes', rateField: 'ai_call_rate', unit: 'minutes' },
    /* No switch of its own: it is a plan record, not a catalogue row, and the
       platform reports no flag for it. */
    detail: [
      'Past the included minutes it keeps working, and each further minute is charged at the rate shown.',
      'Every minute costs real money to run - speech recognition, the model and the voice - so the rate covers that rather than being set to look cheap.',
    ],
  },
  {
    id: 'ai_chat',
    tier: 'AI chat agent',
    summary: 'An AI that answers web chat and messaging on its own, sold as a licence of its own.',
    replaces: 'Replaces somebody answering the same twenty questions all day.',
    allowance: { includedField: 'ai_message_free_reply', rateField: 'ai_message_rate', unit: 'replies' },
    detail: ['Past the included replies it keeps answering, and each further reply is charged at the rate shown.'],
  },
];

/* The plan record an AI agent card is priced from: the row on the live plan list
   with product line AI and that tier. The tier is the contract; the plan name
   is accepted as a fallback for a record written before the tier column
   existed. */
export const findAgentPlan = (planRows: unknown, tier: string): any => {
  const rows = Array.isArray(planRows) ? (planRows as any[]) : [];
  const wanted = tier.trim().toLowerCase();
  return (
    rows.find((row) => productOf(row) === 'AI' && String(row?.tier ?? '').trim().toLowerCase() === wanted) ??
    rows.find((row) => productOf(row) === 'AI' && String(row?.plan_name ?? '').trim().toLowerCase() === wanted) ??
    null
  );
};

const cardFromPlan = (agent: AgentCard, plan: any): AddOn => {
  /* priceView applies the same refusals the pricing page does (a quoted plan,
     a missing or negative month), so this card cannot print a figure the
     pricing page would not. */
  const view = priceView(plan, 'MONTHLY');
  const included = knownNumber(plan?.[agent.allowance.includedField]);
  const rate = knownNumber(plan?.[agent.allowance.rateField]);
  return {
    id: agent.id,
    name: String(plan?.plan_name ?? '').trim() || agent.tier,
    summary: agent.summary,
    replaces: agent.replaces,
    billing: 'Bought per seat, monthly, as a licence of its own.',
    group: 'seat',
    source: { kind: 'plan', tier: agent.tier, allowance: agent.allowance },
    detail: agent.detail,
    monthlyPrice: view.kind === 'priced' ? view.perMonth : undefined,
    per: 'seat',
    /* A plan is bought on the Plan screen, not through the add-on purchase. */
    purchasable: false,
    reason: null,
    maxQty: null,
    included: included ?? undefined,
    includedUnit: agent.allowance.unit,
    overageRate: rate ?? undefined,
  };
};

/* The cards this page shows: one for every add-on the server's catalogue
   lists, in the server's order, and one for each AI agent whose plan record is
   on the plan list. With no catalogue and no plan rows there are no cards. */
export const addOnCards = (catalogue: CatalogueRow[] | null | undefined, planRows?: unknown): AddOn[] => {
  const fromCatalogue = (catalogue ?? []).map(cardFromCatalogue);
  const taken = new Set(fromCatalogue.map((card) => card.id));
  const agents = AGENT_CARDS.map((agent) => ({ agent, plan: findAgentPlan(planRows, agent.tier) }))
    .filter(({ agent, plan }) => plan && !taken.has(agent.id))
    .map(({ agent, plan }) => cardFromPlan(agent, plan));
  return [...fromCatalogue, ...agents];
};

export const addOnsInGroup = (addOns: AddOn[], group: AddOnGroup): AddOn[] =>
  addOns.filter((addOn) => addOn.group === group);

/* ------------------------------------------------------------- entitlement */

export type AddOnState = 'included' | 'not-included' | 'unknown';

/* The boolean at the end of a dotted path in the feature tree, or undefined
   when the path does not reach one. Read the way the server reads the same
   path (helpers/permissionTree: readPermission): case-sensitive, and `1`/`0`
   and "true"/"false" are booleans, because JSON that has been through the
   database and back has arrived in those shapes. */
export const switchAt = (tree: unknown, key: string | null | undefined): boolean | undefined => {
  const parts = String(key ?? '').split('.').map((part) => part.trim()).filter(Boolean);
  if (!tree || typeof tree !== 'object' || !parts.length) return undefined;
  let node: any = tree;
  for (const part of parts) {
    if (!node || typeof node !== 'object' || !(part in node)) return undefined;
    node = node[part];
  }
  if (typeof node === 'boolean') return node;
  if (node === 1 || node === '1' || node === 'true') return true;
  if (node === 0 || node === '0' || node === 'false') return false;
  return undefined;
};

/* Whether this company already has an add-on.
 *
 * `held` is how many of it the company holds on its add-on rows, or null when
 * those rows have not been read. Holding one settles it: that is a purchase,
 * and nothing about the plan can make it untrue. So does the server saying the
 * company's plan includes it.
 *
 * Otherwise the switch the SERVER names for the add-on answers - the row's
 * `entitlement_key`, the dotted path in the company's feature tree that buying
 * it turns on. Where the plan's own tree already has that switch on, the plan
 * carries what the add-on sells, and the card says so. `unknown` is a real
 * answer and not a failure. If the platform has not told us what the plan
 * includes - the call has not returned, or the shape is not what we expect -
 * then saying "not included" would be a guess, and somebody could buy a thing
 * they already have on the strength of it.
 *
 * An add-on with no switch, bought only from this screen, and of which the
 * company is known to hold none, is not on the plan: there is no other way to
 * have it.
 *
 * FAX IS COUNTED, NOT SWITCHED (docs/FAX-LICENCE-MODEL.md: "Fax is never part
 * of a seat plan"). A company has fax when it holds a fax licence, whatever a
 * switch in its plan's tree says: a plan written before the licence model can
 * still carry `messages.action.send_fax`, and a card reading that would tell a
 * company with no licence that fax is on its plan.
 */
export const addOnState = (features: any, addOn: AddOn, held: number | null = null): AddOnState => {
  if (addOn.includedWithPlan) return 'included';
  if (held !== null && held > 0) return 'included';

  if (!addOn.entitlementKey || addOn.id === FAX_ADDON_KEY) {
    return held === 0 && addOn.purchasable && addOn.source.kind === 'catalogue' ? 'not-included' : 'unknown';
  }
  if (!features || typeof features !== 'object') return 'unknown';

  /* A path that does not reach a switch is a switch that is not on. */
  return switchAt(features, addOn.entitlementKey) === true ? 'included' : 'not-included';
};

export const STATE_LABEL: Record<AddOnState, string> = {
  included: 'On your plan',
  'not-included': 'Not on your plan',
  /* Never "no" when the truth is "we do not know". */
  unknown: 'Cannot tell from your plan',
};

/* A one-line summary for the top of the screen. Counting only what is known,
   because an add-on whose state could not be read is not evidence either way.
   `heldOf` says how many of an add-on the company holds, or null when that is
   not known. */
export const countByState = (
  features: any,
  addOns: AddOn[],
  heldOf: (id: string) => number | null = () => null,
): { included: number; notIncluded: number; unknown: number } => {
  const counts = { included: 0, notIncluded: 0, unknown: 0 };
  addOns.forEach((addOn) => {
    const state = addOnState(features, addOn, heldOf(addOn.id));
    if (state === 'included') counts.included += 1;
    else if (state === 'not-included') counts.notIncluded += 1;
    else counts.unknown += 1;
  });
  return counts;
};

/* What the price line says when the server has set no price. */
export const PRICE_NOT_SET = 'Price not set';
export const INCLUDED_WITH_PLAN = 'Included with your plan';

export type PriceLine =
  | { kind: 'money'; amount: number; per: string }
  | { kind: 'words'; text: string };

/* What the price cell of a card prints.
 *
 * The rule this exists for: A PRICE OF ZERO IS NOT A PRICE. In a catalogue, 0
 * is what an unset price looks like - a column nobody has put a figure in, not
 * a free product. Printed as money it reads "$0.00 per number", which is an
 * offer, and somebody will hold us to it. So a figure is printed only when it
 * is a real, positive amount; everything else is said in words, and no figure
 * is put in its place.
 *
 * In order of what the reader most needs to know:
 *   the plan includes it        -> say so
 *   a positive price            -> the figure, and what it is charged against
 *   a plan record not read yet  -> "Loading price…"
 *   anything else               -> "Price not set"
 */
export const priceLine = (addOn: Pick<AddOn, 'monthlyPrice' | 'per' | 'source' | 'includedWithPlan'>, pricePending = false): PriceLine => {
  if (addOn.includedWithPlan) return { kind: 'words', text: INCLUDED_WITH_PLAN };

  const amount = Number(addOn.monthlyPrice);
  if (addOn.monthlyPrice === undefined || addOn.monthlyPrice === null || !Number.isFinite(amount) || amount <= 0) {
    return {
      kind: 'words',
      text: pricePending && addOn.source.kind === 'plan' ? 'Loading price…' : PRICE_NOT_SET,
    };
  }

  return { kind: 'money', amount, per: addOn.per ? `${addOn.per} a month` : 'month' };
};

/* How many may be bought in one go, for the quantity control: the server's
   `max_qty`, or null when there is no limit. The catalogue writes "no limit"
   as 0, and the dialog used to read that 0 as a ceiling of one. */
export const quantityCeiling = (maxQty: unknown): number | null => {
  const max = knownNumber(maxQty);
  return max !== null && max > 0 ? Math.floor(max) : null;
};

/* ------------------------------------------------------ user licences view */

export interface LicenceLine {
  label: string;
  detail?: string;
  /* Nested lines sit under the licence they belong to, as on the bill. */
  nested?: boolean;
  qty?: number | null;
  rate?: number | null;
  /* null means "not priced"; the screen prints "Included" for nested lines and
     "Not available yet" for the licence itself. */
  amount: number | null;
}

export interface LicenceView {
  planName: string;
  seats: number | null;
  /* Per seat, per month, from the record's MONTHLY cost row. */
  rate: number | null;
  /* Why the rate is null, in the customer's words; empty when it is not. */
  rateNote: string | null;
  /* seats × rate, when both are known. */
  monthly: number | null;
  /* True when the account is billed yearly, so the monthly figure is the list
     rate rather than what the next bill takes. */
  billedYearly: boolean;
  lines: LicenceLine[];
}

/* The record columns that describe what a seat includes, in the order they
   appear on the bill. `perSeat` says whether the allowance is granted for
   every seat or once for the account; the wording changes with it, because
   "5 GB with each seat" would promise five times the storage the plan gives. */
const INCLUDED_FIELDS: { field: string; label: string; unit: string; perSeat: boolean }[] = [
  { field: 'free_calls', label: 'Domestic calling', unit: 'minutes', perSeat: true },
  { field: 'free_sms', label: 'Text messages', unit: 'texts', perSeat: true },
  { field: 'intl_pool_minutes', label: 'International landline minutes, pooled', unit: 'minutes', perSeat: true },
  { field: 'ai_message_free_reply', label: 'AI replies', unit: 'replies', perSeat: true },
  { field: 'ai_call_free_minutes', label: 'AI voice minutes', unit: 'minutes', perSeat: true },
  { field: 'free_storage', label: 'Recording storage', unit: 'GB', perSeat: false },
];

const present = (value: unknown): boolean => value !== null && value !== undefined && value !== '';

/* What each seat includes, from the plan record. Only columns the record
   actually carries are listed - a row of "Not available yet" for a column the
   product does not have is noise, not honesty. */
export const includedLines = (planRecord: any): LicenceLine[] =>
  INCLUDED_FIELDS.filter((entry) => present(planRecord?.[entry.field])).map((entry) => ({
    label: entry.label,
    detail: `${describeStoredAllowance(planRecord[entry.field], entry.unit)} ${entry.perSeat ? 'with each seat' : 'on the account'}, each month.`,
    nested: true,
    amount: null,
  }));

export const userLicenceView = (input: {
  /* the company's own row from /api/plan/list, when it can be found */
  planRecord?: any;
  /* current_plan_details from /api/user/current-plan-detail */
  planDetail?: any;
  /* license_detail.total_licenses, else current_plan_details.licenses */
  seats: unknown;
}): LicenceView => {
  const record = input.planRecord ?? null;
  const detail = input.planDetail ?? {};
  const planName = String(record?.plan_name ?? detail?.plan_name ?? '').trim() || 'Current plan';
  const seats = knownNumber(input.seats);

  let rate: number | null = null;
  let rateNote: string | null = null;
  if (!record) {
    rateNote = 'Your plan could not be matched to a plan on the list, so the seat price is not shown.';
  } else {
    const view = priceView(record, 'MONTHLY');
    if (view.kind === 'priced') rate = view.perMonth;
    else if (view.kind === 'free') rate = 0;
    else rateNote = 'This plan is priced on a quote, so there is no list price per seat.';
  }

  const monthly = seats !== null && rate !== null ? roundMoney(seats * rate) : null;
  const billedYearly = knownNumber(detail?.plan_duration) === 12;

  const lines: LicenceLine[] = [
    {
      label: seats !== null ? `${planName} — ${seats} ${seats === 1 ? 'seat' : 'seats'}` : planName,
      detail:
        rate !== null && seats !== null
          ? `${seats} × $${rate.toFixed(2)} a seat, a month${billedYearly ? ' at list price; this account is billed yearly' : ''}.`
          : undefined,
      qty: seats,
      rate,
      amount: monthly,
    },
    ...includedLines(record),
  ];

  return { planName, seats, rate, rateNote, monthly, billedYearly, lines };
};
