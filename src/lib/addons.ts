/* The extras a company can have on top of its plan, and which it already has.
 *
 * An add-on is not a switch on this screen. It is a licence bought per seat,
 * per number or per account, the same way the plan itself is, and it changes
 * what a person's line can do. That distinction matters for the wording: "add"
 * and "remove" here mean buying and returning licences, not flicking something
 * on.
 *
 * Two rules shape everything below, and both come from the same place - a
 * billing screen that states something untrue turns into a refund conversation.
 *
 *   The on/off state is read, never assumed. Whether a company has an add-on is
 *   decided by the plan features the platform actually reports, so the badge on
 *   each card is the truth about that account rather than a guess.
 *
 *   No price is typed in here. Every figure comes from one of two places the
 *   product owner already maintains: the add-on catalogue (`CATALOGUE_ADD_ONS`,
 *   the same list the pricing page and the example statement read) or, for the
 *   AI agents, the plan record itself from /api/plan/list - the AI voice and AI
 *   chat agents are sold as plans of their own since 15 Sep 2026, not as
 *   add-ons, so their price is whatever the record says today. Anything neither
 *   source prices says "Not available yet". A number here that turned out to be
 *   wrong would be the worst kind of wrong: somebody would budget against it.
 *
 * The same file works out the "User licences" view for Licences & resources:
 * the plan seats as quantity × the record's monthly rate, with what each seat
 * includes nested under it. It lives here rather than in the page because it is
 * money arithmetic, and money arithmetic gets a test.
 */

import { CATALOGUE_ADD_ONS } from './product-plans';
import { priceView, productOf } from './pricing-cards';
import { describeStoredAllowance } from './plan-catalogue';
import { knownNumber, roundMoney } from './billing-money';

/* Where an add-on hangs on the bill. The reference bill nests per-seat add-ons
   under the user licence, per-number ones under the numbers, and the rest on
   their own; the screens group the same way so the bill and the catalogue
   read alike. */
export type AddOnGroup = 'seat' | 'number' | 'account';

export const GROUP_LABEL: Record<AddOnGroup, { title: string; blurb: string }> = {
  seat: { title: 'Per user licence', blurb: 'Bought for each seat, and billed under that seat.' },
  number: { title: 'Per number', blurb: 'Bought for each number, and billed with the numbers.' },
  account: { title: 'For the whole account', blurb: 'One per account, not tied to a seat or a number.' },
};

export const GROUP_ORDER: AddOnGroup[] = ['seat', 'number', 'account'];

/* Which source prices this add-on. A catalogue entry is looked up by its id; a
   plan is looked up on the live plan list by product line and tier, and the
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
  /* The catalogue key for a catalogue-backed card - the identifier the server
     knows. Correlate held rows and purchases on this, never on `proseId`. */
  id: string;
  /* The editorial id this card is written under. Kept because the prose is
     keyed by it; it is NOT a server identifier. */
  proseId?: string;
  name: string;
  /* One line, in the customer's language, not the platform's. */
  summary: string;
  /* What a customer stops paying for, or stops doing by hand, if they take it.
     This is the line that tells somebody whether it is worth the money. */
  replaces: string;
  /* How it is charged, in words. Derived from the source's unit, not typed. */
  billing: string;
  group: AddOnGroup;
  source: PriceSource;
  /* The plan-feature path that says whether this account already has it, read
     from what the platform reports. Left unset where the platform has no flag
     of its own for this add-on - then the honest answer is "we cannot tell",
     not "you do not have it". Sharing another add-on's flag would be worse
     still: it would claim you already had something you have not bought. */
  featureKey?: string;
  /* Extra detail worth expanding, where there is any. */
  detail?: string[];

  /* False where the add-on is designed but not built (the catalogue says so),
     or where a plan-priced add-on's record is not on the plan list. The screen
     says "Not available yet" and prints no price. */
  available: boolean;
  /* Set where the thing is built but not sold from this screen, carrying the
     sentence that says where it IS sold. */
  soldElsewhere?: string;
  /* The screen it is bought on, when that is not this one: where the button
     goes, what the button says, and the one sentence of directions. An add-on
     with this set is on sale - just not here - and the card must not dress it
     as "Not available yet", nor print a price for it (see `priceLine`). */
  soldAt?: SoldAt;
  /* Price in US dollars per month, from the source. Undefined means the source
     has no price, and the screen says so. */
  monthlyPrice?: number;
  /* What the price is charged against, from the source ("seat a month"). */
  per?: string;
  /* What the monthly price includes, and in what unit. */
  included?: number;
  includedUnit?: string;
  /* What each unit costs once the allowance is used up. */
  overageRate?: number;
}

export interface SoldAt {
  /** An address inside the portal. */
  to: string;
  /** What the button that goes there says. */
  label: string;
  /** How to get to the purchase once there. One sentence. */
  how: string;
}

/* What an add-on costs this month: the monthly price, plus anything used beyond
   the allowance. Kept here and tested because it is money - the same sum done
   slightly differently on two screens is how a bill stops matching a quote. */
export const estimateMonthlyCost = (
  addOn: AddOn,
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

/* ------------------------------------------------------------ the catalogue */

interface Prose {
  id: string;
  replaces: string;
  group: AddOnGroup;
  featureKey?: string;
  detail?: string[];
  soldAt?: SoldAt;
}

/* A card priced by the catalogue. Name, summary, price, unit and availability
   all come from the catalogue entry; only the customer-facing "what it saves
   you" line and the entitlement flag are written here. If the id finds no
   entry the card comes back nameless and unavailable, which the test catches
   - better than a typo quietly producing a card with an invented price.

   The card's `id` is the CATALOGUE key, not the prose one. It is the only
   identifier the server knows: `/company-addon/catalogue` returns rows keyed
   `addon_key`, held rows carry `addon_id`, and a purchase posts `addon_id`.
   This used to take `prose.id`, and for seven of twelve cards the two differ
   (`ai-copilot`/`ai`, `screen-capture`/`screen_capture`, and five more), so
   `sellable?.[addOn.id]` missed, the purchase block rendered as null, and five
   add-ons the server sells could not be bought from this screen at all. The
   editorial id stays reachable as `proseId` for anything that wants it. */
const fromCatalogue = (catalogueId: string, prose: Prose): AddOn => {
  const entry = CATALOGUE_ADD_ONS.find((candidate) => candidate.id === catalogueId);
  const available = Boolean(entry?.available);
  return {
    id: catalogueId,
    proseId: prose.id,
    name: entry?.name ?? '',
    summary: entry?.summary ?? '',
    replaces: prose.replaces,
    billing: entry ? `Charged per ${entry.per}.` : 'Not available yet.',
    group: prose.group,
    source: { kind: 'catalogue', id: catalogueId },
    featureKey: prose.featureKey,
    detail: prose.detail,
    available,
    soldElsewhere: entry?.soldElsewhere,
    soldAt: prose.soldAt,
    /* A price on an unbuilt add-on is a price nobody can pay. */
    monthlyPrice: available && entry && entry.price !== null ? entry.price : undefined,
    per: entry?.per,
  };
};

/* A card priced by a plan record. Nothing is known until the plan list is read,
   so the static entry is unavailable and unpriced; `pricedAddOns` fills it in. */
const fromPlan = (
  tier: string,
  summary: string,
  allowance: { includedField: string; rateField: string; unit: string },
  prose: Prose,
): AddOn => ({
  /* Not catalogue-backed (`available: false`, `source.kind: 'plan'`), so this
     id never correlates with a server row and the prose one stays its identity. */
  id: prose.id,
  proseId: prose.id,
  name: tier,
  summary,
  replaces: prose.replaces,
  billing: 'Bought per seat, monthly, as a licence of its own.',
  group: prose.group,
  source: { kind: 'plan', tier, allowance },
  featureKey: prose.featureKey,
  detail: prose.detail,
  available: false,
});

/* The catalogue, as cards.
 *
 * One card per catalogue entry, plus the two AI agents. Nothing here describes
 * something the catalogue does not sell - the plan's own modules (campaigns,
 * monitoring, reports, video) are plan features, and Modules & access already
 * says which of those this account has. Listing them here with no price told a
 * customer they were extras nobody could buy yet, when they come with the
 * plan. */
export const ADD_ONS: AddOn[] = [
  /* --- per seat --- */
  fromCatalogue('international', {
    id: 'international',
    group: 'seat',
    replaces: 'Replaces per-minute charges for landline calls to the countries your plan already covers.',
    featureKey: 'calling_rates',
    detail: [
      'Adds to the pooled international minutes your plan includes; the pool is shared across the account.',
      'Past the pool, calls carry on at the per-country rate on the destinations page rather than being blocked.',
      'Unused minutes do not carry over to the following month.',
    ],
  }),
  fromCatalogue('ai-copilot', {
    id: 'ai',
    group: 'seat',
    replaces: 'Replaces writing up calls by hand.',
    featureKey: 'ai',
  }),
  fromCatalogue('screen-capture', {
    id: 'screen_capture',
    group: 'seat',
    replaces: 'Replaces asking an agent what was on their screen when a call went wrong.',
    /* No featureKey: the platform reports no flag of its own for screen capture,
       so the card says it cannot tell rather than borrowing the monitoring flag. */
  }),
  fromPlan(
    'AI voice agent',
    'An AI voice that answers and speaks to callers, sold as a licence of its own.',
    { includedField: 'ai_call_free_minutes', rateField: 'ai_call_rate', unit: 'minutes' },
    {
      id: 'ai_voice',
      group: 'seat',
      replaces: 'Replaces somebody having to pick up simply to find out what a caller wants.',
      /* No featureKey on purpose. This is bought separately from AI copilot and
         the platform reports no flag of its own for it. */
      detail: [
        'Past the included minutes it keeps working, and each further minute is charged at the rate shown.',
        'Every minute costs real money to run - speech recognition, the model and the voice - so the rate covers that rather than being set to look cheap.',
      ],
    },
  ),
  fromPlan(
    'AI chat agent',
    'An AI that answers web chat and messaging on its own, sold as a licence of its own.',
    { includedField: 'ai_message_free_reply', rateField: 'ai_message_rate', unit: 'replies' },
    {
      id: 'ai_chat',
      group: 'seat',
      replaces: 'Replaces somebody answering the same twenty questions all day.',
      detail: ['Past the included replies it keeps answering, and each further reply is charged at the rate shown.'],
    },
  ),

  /* --- per number --- */
  fromCatalogue('toll-free', {
    id: 'toll_free',
    group: 'number',
    replaces: 'Replaces callers paying to reach you.',
  }),
  fromCatalogue('extra-number', {
    id: 'extra_number',
    group: 'number',
    replaces: 'Replaces sharing one number across a whole team.',
    featureKey: 'virtual_numbers',
  }),
  fromCatalogue('spam-watch', {
    id: 'spam_watch',
    group: 'number',
    replaces: 'Replaces finding out your number is flagged when nobody answers it any more.',
  }),
  fromCatalogue('fax', {
    id: 'fax',
    group: 'number',
    replaces: 'Replaces a physical fax line.',
    /* A fax line is bought for one person, so it is bought where that person
       is: their row in People. The numbers wizard stopped selling fax when it
       turned out to ask "which number" and never "for whom". */
    soldAt: {
      to: '/admin-settings/people',
      label: 'Add a fax line',
      how: 'Open People, then the menu on the row of the person the line is for, and choose Add a fax line.',
    },
  }),
  fromCatalogue('porting', {
    id: 'porting',
    group: 'number',
    replaces: 'Replaces telling everyone your new number.',
  }),

  /* --- for the whole account --- */
  fromCatalogue('storage', {
    id: 'storage',
    group: 'account',
    replaces: 'Replaces deleting old recordings to make room.',
  }),
  fromCatalogue('compliance', {
    id: 'compliance',
    group: 'account',
    replaces: 'Replaces texts that never arrive because the carrier filtered them.',
  }),
  fromCatalogue('room-device', {
    id: 'room_device',
    group: 'account',
    replaces: 'Replaces a personal seat sitting in a meeting room.',
  }),
  fromCatalogue('large-meeting', {
    id: 'large_meeting',
    group: 'account',
    replaces: 'Replaces a separate webinar subscription.',
  }),
];

/* ------------------------------------------------------- plan-priced cards */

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

const withPlanPrice = (addOn: AddOn, plan: any): AddOn => {
  if (addOn.source.kind !== 'plan') return addOn;
  if (!plan) return addOn;
  const { allowance } = addOn.source;
  /* priceView applies the same refusals the pricing page does (a quoted plan,
     a missing or negative month), so this card cannot print a figure the
     pricing page would not. */
  const view = priceView(plan, 'MONTHLY');
  const included = knownNumber(plan?.[allowance.includedField]);
  const rate = knownNumber(plan?.[allowance.rateField]);
  return {
    ...addOn,
    name: String(plan?.plan_name ?? '').trim() || addOn.name,
    available: true,
    monthlyPrice: view.kind === 'priced' ? view.perMonth : undefined,
    per: 'seat a month',
    included: included ?? undefined,
    includedUnit: allowance.unit,
    overageRate: rate ?? undefined,
  };
};

/* The cards with every price filled in: catalogue prices are already on the
   static list; the AI agents are priced from the plan rows passed in. With no
   rows the agents stay unpriced and unavailable, which the screen says out
   loud rather than guessing. */
export const pricedAddOns = (planRows: unknown, addOns: AddOn[] = ADD_ONS): AddOn[] =>
  addOns.map((addOn) =>
    addOn.source.kind === 'plan' ? withPlanPrice(addOn, findAgentPlan(planRows, addOn.source.tier)) : addOn,
  );

export const addOnsInGroup = (addOns: AddOn[], group: AddOnGroup): AddOn[] =>
  addOns.filter((addOn) => addOn.group === group);

/* ------------------------------------------------------------- entitlement */

export type AddOnState = 'included' | 'not-included' | 'unknown' | 'unavailable' | 'sold-elsewhere';

/* Whether this company already has an add-on.
 *
 * `unknown` is a real answer and not a failure. If the platform has not told us
 * what the plan includes - the call has not returned, or the shape is not what
 * we expect - then saying "not included" would be a guess, and somebody could
 * buy a thing they already have on the strength of it.
 *
 * `unavailable` is different again: nobody has it because it is not built yet.
 *
 * `sold-elsewhere` is neither. The thing is built and on sale, on another
 * screen, and whether this company has any is counted there rather than read
 * off a plan flag. It is checked first because such an add-on is also marked
 * not `available` - that flag means "can be ordered from this list" - and
 * falling through would label something people are buying today "Not
 * available yet".
 */
export const addOnState = (features: any, addOn: AddOn): AddOnState => {
  if (addOn.soldAt) return 'sold-elsewhere';
  if (!addOn.available) return 'unavailable';
  /* No flag exists for this one, so nothing can be concluded about it. */
  if (!addOn.featureKey) return 'unknown';
  if (!features || typeof features !== 'object') return 'unknown';

  const node = features[addOn.featureKey];
  if (node === undefined || node === null) return 'not-included';

  /* The platform reports a feature either as a plain flag or as an object with
     an IS_SHOW flag on it. Both mean the same thing here. */
  if (typeof node === 'boolean') return node ? 'included' : 'not-included';
  if (typeof node === 'object') {
    const shown = (node as any).IS_SHOW;
    if (shown === undefined) return 'included';
    return shown ? 'included' : 'not-included';
  }

  return 'unknown';
};

export const STATE_LABEL: Record<AddOnState, string> = {
  included: 'On your plan',
  'not-included': 'Not on your plan',
  /* Not "Not available yet": that phrase is reserved for things nobody can buy,
     and a card wearing it for the wrong reason would tell a customer a $12
     number cannot be had. */
  unknown: 'Cannot tell from your plan',
  unavailable: 'Not available yet',
  'sold-elsewhere': 'Bought with the number',
};

/* A one-line summary for the top of the screen. Counting only what is known,
   because an add-on whose state could not be read is not evidence either way. */
export const countByState = (
  features: any,
  addOns: AddOn[] = ADD_ONS,
): {
  included: number;
  notIncluded: number;
  unknown: number;
  unavailable: number;
  soldElsewhere: number;
} => {
  const counts = { included: 0, notIncluded: 0, unknown: 0, unavailable: 0, soldElsewhere: 0 };
  addOns.forEach((addOn) => {
    const state = addOnState(features, addOn);
    if (state === 'included') counts.included += 1;
    else if (state === 'not-included') counts.notIncluded += 1;
    else if (state === 'unavailable') counts.unavailable += 1;
    /* Counted on its own: not "not built yet", which it is, and not "cannot
       tell", which would make a readable plan look unreadable. */
    else if (state === 'sold-elsewhere') counts.soldElsewhere += 1;
    else counts.unknown += 1;
  });
  return counts;
};

/* What the price line says when there is no price to print, in one place rather
   than in six. */
export const priceText = (): string => 'Not available yet';

/* What the price line says for something bought on another screen. Words, not
   a figure: its price is quoted where it is bought. */
export const PRICED_ELSEWHERE = 'Priced with the number';

export type PriceLine =
  | { kind: 'money'; amount: number; per: string }
  | { kind: 'words'; text: string };

/* What the price cell of a card prints.
 *
 * The rule this exists for: A PRICE OF ZERO IS NOT A PRICE. In a catalogue, 0
 * is what an unset price looks like - the server's row for fax is
 * `{ price: 0, purchasable: false }`, meaning nobody has put a figure there,
 * not that fax is free. Printed as money it reads "$0.00 per number", which is
 * an offer, and somebody will hold us to it. So a figure is printed only when
 * it is a real, positive amount for something sold from this list; everything
 * else is said in words.
 *
 * In order of what the reader most needs to know:
 *   bought on another screen  -> say so; that screen quotes the price
 *   not built                 -> "Not available yet"
 *   a plan record not read yet -> "Loading price…" rather than "not available"
 *   no positive price         -> "Not available yet"
 */
export const priceLine = (addOn: AddOn, pricePending = false): PriceLine => {
  if (addOn.soldAt) return { kind: 'words', text: PRICED_ELSEWHERE };
  if (!addOn.available) return { kind: 'words', text: priceText() };

  const amount = Number(addOn.monthlyPrice);
  if (addOn.monthlyPrice === undefined || !Number.isFinite(amount) || amount <= 0) {
    return {
      kind: 'words',
      text: pricePending && addOn.source.kind === 'plan' ? 'Loading price…' : priceText(),
    };
  }

  return { kind: 'money', amount, per: addOn.per ?? 'month' };
};

/* How many fax lines a company has, as the card says it.
 *
 * `null` is "not known" - the list is still loading, or the request failed -
 * and it is never shown as nought. "None yet" beside a button that buys one
 * would tell somebody who already has three to buy a fourth.
 */
export const faxLineCount = (numbers: unknown): number | null => {
  if (!Array.isArray(numbers)) return null;
  return numbers.filter((row: any) => {
    const flag = row?.is_fax_enabled;
    return flag === true || flag === 1 || flag === '1' || flag === 'true';
  }).length;
};

export const faxLineCountText = (count: number | null, loading = false): string => {
  if (count === null) return loading ? 'Counting…' : 'Could not be counted just now';
  if (count === 0) return 'None yet';
  return count === 1 ? '1 fax line' : `${count} fax lines`;
};

/* There is still no self-serve purchase for add-ons in this UI. The only buying
   endpoint, /api/user/buy-license, buys seats of the company's plan - it takes a
   seat count and a payment, and no add-on id - so a button here would have
   nothing to call. (The endpoint prices the seats itself; that was fixed, and
   is no longer the reason.) */
export const canPurchaseHere = (): boolean => false;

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
