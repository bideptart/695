/* The public pricing page's decisions, kept away from the markup so they can be
   tested without a browser (tests/pricing-cards-test.cjs).

   The cards are built from the live plan records (/api/plan/list), never from
   a hand-typed table, so what a visitor sees is what checkout charges. When a
   record carries a price that cannot be right (a year cheaper than a month, a
   "discount" above the list price, nothing at all) the card says "Let's talk"
   instead of printing a number nobody will honour. */

export type Cycle = 'MONTHLY' | 'YEARLY';

/* ---------------------------------------------------------------------------
   Product lines.

   A plan belongs to one of four ladders. The words below are the only words a
   visitor ever sees for them; the enum values are the database's. A record
   written before the columns existed has no product_line, so it falls into
   Business phone, which is where every plan we sell today lives.
   --------------------------------------------------------------------------- */
/* Four tabs are sold: Business phone, Sell, Support and AI agents.
   CX is the Support ladder. SUPPORT is the older Contact centre ladder, which
   is still a real product line - companies are on those records and renew on
   them - but it is no longer merchandised, so it stays in the type and out of
   PRODUCT_ORDER. Keeping it a separate line rather than renaming CX is what
   stops a record moving between them and changing what a customer is on. */
export type ProductLine = 'BUSINESS' | 'CX' | 'SUPPORT' | 'SELL' | 'AI';
export type BillingModel = 'PER_SEAT' | 'POOL' | 'QUOTE';

/* Every product line we sell, in order. This is the in-app list: the billing
   plan comparison and product-plans-live.ts both walk it, so a line dropped
   here disappears from the screens the customers already on it use. Contact
   centre stays for exactly that reason. */
export const PRODUCT_ORDER: ProductLine[] = ['BUSINESS', 'SELL', 'CX', 'SUPPORT', 'AI'];

/* The public pricing page's tab strip, which is a merchandising decision and
   not the same question as "what do we sell". Four tabs: Business phone,
   Sell, Support and AI agents. Contact centre is deliberately absent - it is
   still sold and still renews, but the Support ladder is what the page leads
   with, and two contact-centre tabs at different prices only confuses a
   visitor. Taking a line out here changes no record and nothing in-app. */
export const PRICING_TABS: ProductLine[] = ['BUSINESS', 'SELL', 'CX', 'AI'];

export const PRODUCT_NAME: Record<ProductLine, string> = {
  BUSINESS: 'Business phone',
  CX: 'Support',
  SUPPORT: 'Contact centre',
  SELL: 'Sell',
  AI: 'AI agents',
};

/* One plain line under the tab strip, so a visitor who lands on a tab knows
   what they are looking at before they read four prices. */
export const PRODUCT_BLURB: Record<ProductLine, string> = {
  BUSINESS: 'Calls, texts and meetings for the whole company, on any device.',
  CX: 'A contact centre for a team whose job is answering customers, with an AI chat agent from Advanced up.',
  SUPPORT: 'Queues, routing and live coaching for a team that answers customers.',
  SELL: 'Outbound calling campaigns for a sales team, from preview to predictive dialling.',
  /* Chat only, on purpose. The voice half of this product has not carried a
     call since 26 August and the switch it needs has no credentials on the
     host, so "answers calls" is a sentence we cannot stand behind today. The
     moment the voice runtime is provably back, the missing clause goes back
     in here and the `ai.VOICE` row in the comparison is flipped on in the
     record - one word here, one flag there, no new mechanism. */
  AI: 'An agent that answers your web chat on its own, from your own documents, and hands over to a person when it should.',
};

/* A second line under the blurb, where a product is sold in a way the price
   block cannot explain on its own. Only the AI line has one: it is the only
   category with no list price, so the page has to say what replaces one
   before a visitor decides we are hiding something. */
export const PRODUCT_NOTE: Partial<Record<ProductLine, string>> = {
  AI: 'Priced on a quote. We agree the minutes and replies included up front, and past them the meter charges the rate in your contract.',
};

export const PRODUCT_SLUG: Record<ProductLine, string> = {
  BUSINESS: 'business-phone',
  CX: 'support',
  SUPPORT: 'contact-centre',
  SELL: 'sell',
  AI: 'ai-agent',
};

const SLUG_TO_PRODUCT: Record<string, ProductLine> = (() => {
  const out: Record<string, ProductLine> = {};
  for (const p of PRODUCT_ORDER) {
    out[PRODUCT_SLUG[p]] = p;
    out[p.toLowerCase()] = p;
  }
  /* Kind to a link written with the American spelling or a stray underscore. */
  out['contact-center'] = 'SUPPORT';
  /* The Sell tab was 'sales-dialer' until 23 Sep; old links still land. */
  out['sales-dialer'] = 'SELL';
  out['support'] = 'CX';
  out['business_phone'] = 'BUSINESS';
  out['sales_dialer'] = 'SELL';
  out['ai_agent'] = 'AI';
  return out;
})();

export const productFromSlug = (slug: string | null | undefined): ProductLine | null =>
  (slug ? SLUG_TO_PRODUCT[String(slug).trim().toLowerCase()] : null) || null;

export interface PlanCost {
  type: string;
  original_price?: number | string | null;
  discount_price?: number | string | null;
  discount_enabled?: boolean | null;
  discount?: number | string | null;
}

export interface PricingPlan {
  uuid: string;
  plan_name: string;
  description?: string | null;
  licenses?: number | null;
  trial_period?: number | null;
  free_calls?: number | string | null;
  free_sms?: number | string | null;
  free_storage?: number | string | null;
  did_count?: number | string | null;
  credits?: number | string | null;
  did_number_type?: string[] | null;
  call_countries?: { country_name?: string; country_code_iso2?: string }[] | null;
  cost?: PlanCost[] | null;
  /* Pricing-page controls set in super-admin (all optional on older records). */
  show_on_pricing?: number | boolean | null;
  /* 'A' for a live plan. Read only by the rung check at the foot of this file;
     the cards themselves never see a retired plan, because the list endpoint
     does not return one. */
  status?: string | null;
  sort_order?: number | string | null;
  is_popular?: number | boolean | null;
  trial_requires_card?: 'Y' | 'N' | null;
  pricing_bullets?: string[] | null;
  /* Built from the catalogue for a line with no purchasable record yet: sold
     on a quote, never with Buy now. See pricing-fallback.ts. */
  catalogue_only?: boolean;
  /* Sold through sales even though the price is printed: the card shows the
     price and offers Talk to sales instead of Buy now. The reference sells
     its upper Support rungs this way. Needs the plans.sales_led column. */
  sales_led?: number | boolean | null;
  /* The product-line columns. Absent on every record written before 15 Sep
     2026, so each one has a defined fallback rather than a crash. */
  product_line?: ProductLine | string | null;
  tier?: string | null;
  tier_rank?: number | string | null;
  billing_model?: BillingModel | string | null;
  pool_size?: number | string | null;
  min_seats?: number | string | null;
  /* Read for compare rows; not used by the cards. */
  ai_message_free_reply?: number | string | null;
  ai_call_free_minutes?: number | string | null;
  features?: { plan_features?: Record<string, unknown> | null } | null;
}

/** Which ladder a plan sits in. An unlabelled record is a business phone plan. */
export const productOf = (plan: PricingPlan): ProductLine => {
  const raw = String(plan.product_line || '').trim().toUpperCase();
  return (PRODUCT_ORDER as string[]).includes(raw) ? (raw as ProductLine) : 'BUSINESS';
};

/** How a plan is charged. An unlabelled record is charged per seat. */
export const billingModelOf = (plan: PricingPlan): BillingModel => {
  const raw = String(plan.billing_model || '').trim().toUpperCase();
  return raw === 'POOL' || raw === 'QUOTE' ? raw : 'PER_SEAT';
};

/** Listed on the page unless the admin switched it off (missing = shown). */
export const shownOnPricing = (plan: PricingPlan): boolean =>
  plan.show_on_pricing === undefined || plan.show_on_pricing === null || Number(plan.show_on_pricing) === 1 || plan.show_on_pricing === true;

/** The admin's own card lines, when any were written. */
export const adminBullets = (plan: PricingPlan): string[] =>
  Array.isArray(plan.pricing_bullets) ? plan.pricing_bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 8) : [];

/* The records store "unlimited" as a very large number. */
export const UNLIMITED_THRESHOLD = 999999;

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

export const costFor = (plan: PricingPlan, cycle: Cycle): PlanCost | null =>
  (plan.cost || []).find((c) => c && c.type === cycle) || null;

export type PriceView =
  | { kind: 'free' }
  | { kind: 'quote'; reason: string }
  | {
      kind: 'priced';
      cycle: Cycle;
      perMonth: number;
      perYear: number | null;
      listPerMonth: number | null;
      savePct: number | null;
    };

/* What the price block prints for one plan on one billing cycle. */
export const priceView = (plan: PricingPlan, cycle: Cycle): PriceView => {
  /* A quoted plan prints no number anywhere, whatever the cost rows say: the
     record may still carry a leftover figure that nobody would honour. */
  if (billingModelOf(plan) === 'QUOTE') return { kind: 'quote', reason: 'priced on a quote' };
  const monthlyCost = costFor(plan, 'MONTHLY');
  const yearlyCost = costFor(plan, 'YEARLY');
  /* The page must print the price the till takes. dist/helpers/CommonHelper.js
     getPlanCost() is the only thing that decides money, and it reads

         plan_cost_obj.discount_enabled === true ? discount_price : original_price

     for EVERY row. This used to read original_price for the month and honour a
     discount only on the year, so arming a monthly discount changed what a
     customer was charged without changing what they were shown - a 95% gap on
     Business phone Standard, whose live MONTHLY row carries discount_enabled
     true against original_price 20. The same rule now applies to both cycles,
     and the list price is carried in listPerMonth so a genuine discount reads
     as one: was $20, now $1. */
  const monthlyList = num(monthlyCost?.original_price);
  const monthlyDiscounted = monthlyCost?.discount_enabled ? num(monthlyCost?.discount_price) : null;
  const monthly = monthlyDiscounted !== null && monthlyDiscounted > 0 ? monthlyDiscounted : monthlyList;
  if (monthly === null) return { kind: 'quote', reason: 'no monthly price on the record' };
  if (monthly < 0) return { kind: 'quote', reason: 'negative monthly price' };
  if (monthlyList !== null && monthlyDiscounted !== null && monthlyDiscounted > monthlyList)
    return { kind: 'quote', reason: 'discounted month above the list month' };

  const yearList = num(yearlyCost?.original_price);
  const yearDiscounted = yearlyCost?.discount_enabled ? num(yearlyCost?.discount_price) : null;
  const yearTotal = yearDiscounted !== null && yearDiscounted > 0 ? yearDiscounted : yearList;

  if (monthly === 0 && (yearTotal === null || yearTotal === 0)) return { kind: 'free' };
  if (monthly === 0) return { kind: 'quote', reason: 'free month with a paid year' };
  if (yearList !== null && yearList > 0) {
    if (yearDiscounted !== null && yearDiscounted > yearList)
      return { kind: 'quote', reason: 'discounted year above the list year' };
    if (yearList < monthly) return { kind: 'quote', reason: 'a year cheaper than a month' };
  }
  /* The same test on the price actually charged. The live Ultimate record
     carries a $24 list year with a $1 discounted year against a $2 month; left
     alone the page offered the plan at eight cents a user a month and put
     "Save up to 96%" beside the billing switch. A year that costs less than a
     single month of the same plan is a mistyped record, not an offer. */
  if (yearTotal !== null && yearTotal > 0 && yearTotal < monthly)
    return { kind: 'quote', reason: 'the year charged is cheaper than a month' };

  if (cycle === 'YEARLY' && yearTotal !== null && yearTotal > 0) {
    const perMonth = round2(yearTotal / 12);
    const savePct = perMonth < monthly ? Math.round((1 - perMonth / monthly) * 100) : 0;
    return {
      kind: 'priced',
      cycle: 'YEARLY',
      perMonth,
      perYear: yearTotal,
      listPerMonth: savePct > 0 ? monthly : null,
      savePct: savePct > 0 ? savePct : null,
    };
  }
  /* A discounted month shows what it costs and what it was, the way the yearly
     column already does, rather than quietly printing the lower number. */
  const monthSavePct =
    monthlyList !== null && monthlyList > 0 && monthly < monthlyList
      ? Math.round((1 - monthly / monthlyList) * 100)
      : 0;
  return {
    kind: 'priced',
    cycle: 'MONTHLY',
    perMonth: monthly,
    perYear: null,
    listPerMonth: monthSavePct > 0 ? monthlyList : null,
    savePct: monthSavePct > 0 ? monthSavePct : null,
  };
};

/* The biggest annual saving across the plans, for the "Save up to N%" pill. */
export const maxSavingPct = (plans: PricingPlan[]): number => {
  let best = 0;
  for (const p of plans) {
    const v = priceView(p, 'YEARLY');
    if (v.kind === 'priced' && v.savePct && v.savePct > best) best = v.savePct;
  }
  return best;
};

/* Whether the Monthly / Annual switch belongs above these cards at all.
 *
 * The switch changes one thing: the number in a price block. A tab whose only
 * card says "Let's talk" has no number to change, so the switch sits there
 * offering a choice that does nothing, and the "Save up to N%" pill beside it
 * has nothing to be a saving on. That is the shape the AI tab takes the day it
 * becomes a single quoted card. A free plan is in the same position - $0 is $0
 * on either cycle - so the test is for a plan that actually prints a price. */
export const showsBillingSwitch = (plans: PricingPlan[]): boolean =>
  plans.some((p) => priceView(p, 'MONTHLY').kind === 'priced');

export const money = (n: number): string =>
  Number.isInteger(n) ? `$${n.toLocaleString('en-US')}` : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const seatLine = (plan: PricingPlan): string => {
  /* A pool is not bought by the seat, so a seat ceiling would be a lie; a
     quoted plan has no ceiling to print either. */
  if (billingModelOf(plan) === 'POOL') return poolLine(plan) || 'A shared monthly allowance';
  if (billingModelOf(plan) === 'QUOTE') return 'Sized with you';
  const seats = num(plan.licenses);
  if (seats === null || seats <= 0 || seats >= UNLIMITED_THRESHOLD) return 'Unlimited seats';
  return `Up to ${seats.toLocaleString('en-US')} seat${seats === 1 ? '' : 's'}`;
};

/** The rung this plan sits on, when the record names one. */
export const tierLabel = (plan: PricingPlan): string | null => {
  const t = String(plan.tier || '').trim();
  return t || null;
};

/* The small rung label above the plan name. A ladder often names the rung and
   the plan the same thing ("Professional" / "Professional"), and printing it
   twice, once in caps, is noise rather than information. */
export const tierBadge = (plan: PricingPlan): string | null => {
  const t = tierLabel(plan);
  if (!t) return null;
  const name = String(plan.plan_name || '').trim().toLowerCase();
  const rung = t.toLowerCase();
  /* The name often already ends with the rung, because the product qualifies it
     for invoices and the admin list ("Contact centre Essentials"). On a card the
     tab already says the product, so the badge would repeat the last word. */
  return name === rung || name.endsWith(` ${rung}`) ? null : t;
};

/** How many conversations a pool plan includes each month. */
export const poolSize = (plan: PricingPlan): number | null => {
  if (billingModelOf(plan) !== 'POOL') return null;
  const n = num(plan.pool_size);
  return n !== null && n > 0 ? n : null;
};

/** What a pool plan includes, in words. Null when it is not a pool. */
export const poolLine = (plan: PricingPlan): string | null => {
  const n = poolSize(plan);
  return n === null ? null : `${n.toLocaleString('en-US')} conversation${n === 1 ? '' : 's'} a month`;
};

/** The fewest seats that can be bought, when that is more than one. */
export const minSeats = (plan: PricingPlan): number => {
  if (billingModelOf(plan) !== 'PER_SEAT') return 1;
  const n = num(plan.min_seats);
  return n !== null && n > 1 ? Math.floor(n) : 1;
};

export const minSeatsLine = (plan: PricingPlan): string | null => {
  const n = minSeats(plan);
  return n > 1 ? `From ${n.toLocaleString('en-US')} seats` : null;
};

/* The line under the price. Only a per-seat plan says "per user": a pool is
   one monthly price for the whole company however many people use it. */
export const priceCadence = (plan: PricingPlan, view: PriceView): string => {
  if (view.kind === 'quote') return 'Priced for your team, on a quote';
  const per = billingModelOf(plan) === 'PER_SEAT' ? 'per seat / month' : 'a month';
  if (view.kind === 'free') return `${per}, pay as you go`;
  return view.cycle === 'YEARLY'
    ? `${per}, billed annually (${money(view.perYear ?? 0)} a year)`
    : `${per}, billed monthly`;
};

const countryList = (plan: PricingPlan): string => {
  const names = (plan.call_countries || []).map((c) => c.country_name || c.country_code_iso2 || '').filter(Boolean);
  if (!names.length) return 'your country';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.length} countries`;
};

/* What a quoted card says, per product.
 *
 * A quoted plan has no allowances to read off, so unlike every other card on
 * this page these lines are written rather than derived - which makes them
 * the one place a pricing page can promise something the platform does not
 * do. Two rules keep them honest. Nothing here describes a capability: the
 * comparison table does that, from the records, and a bullet cannot contradict
 * a record it is not reading. And nothing here is written for a product until
 * somebody can point at the code that does it.
 *
 * BUSINESS is also the fallback, because its three lines are about how we
 * sell rather than what we sell, and so are true of any quoted plan.
 */
export const QUOTE_BULLETS: Partial<Record<ProductLine, string[]>> & { BUSINESS: string[] } = {
  BUSINESS: [
    'Everything in the plans beside it, without the seat ceiling',
    'Volume pricing, invoicing and a signed agreement',
    'A named contact for onboarding and support',
  ],
  /* The AI lines, and what each one is standing on:
       documents/FAQs/website - src/pages/admin-settings/captain/documents.tsx
         and faqs.tsx, both against the live captain-api, plus the site crawl
         at /api/ai/chat-agent/site-crawl;
       your own apps - the connector catalogue, answered live and unauthenticated
         at /captain-api/api/captain/composio/categories, wired in actions.tsx,
         tool-wizard.tsx and toolkit-detail.tsx. "each with your own account"
         rather than "works with hundreds of apps", because every one of them
         still needs its own connection before it does anything;
       minutes and replies - ai_call_free_minutes / ai_call_rate and
         ai_message_free_reply / ai_message_rate, which the server draws down
         and then charges against the wallet, refusing with 402 when it cannot.
     Deliberately absent: answering calls, Telegram, recording and transcripts,
     and the word "credits". Each of those is either a runtime we cannot prove
     is up or a meter we do not have. */
  AI: [
    'An agent set up on your own documents, FAQs and website',
    'Connected to your own business apps, each with your own account',
    'Included minutes and replies agreed up front, then metered at your contract rate',
    'Volume pricing, invoicing and a named contact for setup',
  ],
};

/* What each plan includes, read off the record; nothing is invented. */
export const bullets = (plan: PricingPlan): string[] => {
  const own = adminBullets(plan);
  if (own.length) return own;
  const model = billingModelOf(plan);
  /* The enterprise card stays quiet: a wall of ticks under "Talk to sales" is
     the one place a pricing page always overreaches. */
  if (model === 'QUOTE') return QUOTE_BULLETS[productOf(plan)] || QUOTE_BULLETS.BUSINESS;
  const out: string[] = [];
  const view = priceView(plan, 'MONTHLY');
  const pool = poolLine(plan);
  if (pool) out.push(`${pool.charAt(0).toUpperCase()}${pool.slice(1)}, shared across the company`);
  const minutes = num(plan.free_calls) ?? 0;
  const texts = num(plan.free_sms) ?? 0;
  const numbers = num(plan.did_count) ?? 0;
  const storage = num(plan.free_storage) ?? 0;
  const credit = num(plan.credits) ?? 0;
  const where = countryList(plan);
  /* Only a per-seat allowance is per user; a pool's is the company's. */
  const perUser = model === 'PER_SEAT' ? ', per seat' : '';

  if (view.kind === 'free') {
    out.push('No monthly fee, no seat charge');
    out.push(`Pay per number and per minute in ${where}`);
  } else if (minutes >= UNLIMITED_THRESHOLD) {
    out.push(`Unlimited calling in ${where}${perUser}`);
  } else if (minutes > 0) {
    out.push(`${minutes.toLocaleString('en-US')} calling minutes a month in ${where}${perUser}`);
  }
  if (texts >= UNLIMITED_THRESHOLD) out.push('Unlimited texts');
  else if (texts > 0) out.push(`${texts.toLocaleString('en-US')} texts a month${perUser}`);
  if (numbers > 0) out.push(`${numbers} phone number${numbers === 1 ? '' : 's'} included`);
  const types = (plan.did_number_type || []).map((t) => String(t).toLowerCase());
  if (types.length) out.push(`${types.map((t) => (t === 'toll free' ? 'toll-free' : t)).join(', ')} numbers`.replace(/^./, (c) => c.toUpperCase()));
  if (storage > 0) out.push(`${storage.toLocaleString('en-US')} GB recording storage`);
  if (credit > 0) out.push(`${money(credit)} calling credit to start`);
  if (view.kind !== 'free') out.push('Auto attendant, call routing, voicemail and texting');
  return out;
};

/* Only plans the admin shows, in the contract's order: product line first,
   then the rung inside that product, then the admin's own position, then
   price. A record without a position (sort_order 0, which is every record
   written before the control existed) sorts after the positioned ones rather
   than jumping to the front of them, and a plan without a usable price goes
   last of all. */
export const orderPlans = <T extends PricingPlan>(plans: T[]): T[] => {
  const pos = (p: PricingPlan): number => {
    const n = Number(p.sort_order);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const rung = (p: PricingPlan): number => {
    const n = Number(p.tier_rank);
    return Number.isFinite(n) ? n : 0;
  };
  const key = (p: PricingPlan): number => {
    const v = priceView(p, 'MONTHLY');
    if (v.kind === 'free') return 0;
    if (v.kind === 'priced') return v.perMonth;
    return Number.POSITIVE_INFINITY;
  };
  return plans.filter(shownOnPricing).sort((a, b) => {
    const la = PRODUCT_ORDER.indexOf(productOf(a));
    const lb = PRODUCT_ORDER.indexOf(productOf(b));
    if (la !== lb) return la - lb;
    const ra = rung(a);
    const rb = rung(b);
    if (ra !== rb) return ra - rb;
    const pa = pos(a);
    const pb = pos(b);
    if (pa !== pb) {
      if (pa === 0) return 1;
      if (pb === 0) return -1;
      return pa - pb;
    }
    return key(a) - key(b);
  });
};

/** The visible plans of one product, in the order the cards use. */
export const plansForProduct = <T extends PricingPlan>(plans: T[], product: ProductLine): T[] =>
  orderPlans(plans).filter((p) => productOf(p) === product);

/** The quoted top rung every ladder ends on, when the admin has not published one. */
export const enterpriseCard = (product: ProductLine): PricingPlan => ({
  uuid: `enterprise-${product.toLowerCase()}`,
  plan_name: 'Enterprise',
  description: 'For larger teams that buy on a contract rather than a card.',
  billing_model: 'QUOTE',
  product_line: product,
  licenses: null,
  cost: null,
});

/* Which ladders end on a quoted Enterprise rung. Business phone only, as the
   reference lays it out: its Sell and Support ladders stop at Premium, and
   Advanced and Premium already carry Talk to sales, so a fourth card there
   would be a second way to say the same thing. A published QUOTE plan on any
   line still shows; this only decides where one is added when none is. */
export const ENTERPRISE_LINES: ProductLine[] = ['BUSINESS'];

export const withEnterprise = <T extends PricingPlan>(shown: T[], product: ProductLine): (T | PricingPlan)[] =>
  !shown.length || !ENTERPRISE_LINES.includes(product) || shown.some((p) => billingModelOf(p) === 'QUOTE')
    ? shown
    : [...shown, enterpriseCard(product)];

/* How many columns to lay the cards out in, given how many there are and the
   most the screen can take. Five plans across a four-column grid leaves one
   card alone beside three columns of nothing; three columns of three and two
   reads far better. So: use one column per plan while they fit, and past that
   pick the width that leaves the fewest empty places in the last row. */
export const cardColumns = (count: number, max = 4): number => {
  const n = Math.max(1, Math.floor(count || 0));
  const cap = Math.max(1, Math.floor(max));
  if (n <= cap) return n;
  let best = cap;
  let waste = (cap - (n % cap)) % cap;
  for (let c = cap - 1; c >= 2; c--) {
    const w = (c - (n % c)) % c;
    if (w < waste) {
      waste = w;
      best = c;
    }
  }
  return best;
};

/** The tabs to draw: only products that actually have a plan to show. */
/* The tabs this catalogue can actually fill. Support (CX) takes over from
   Contact centre only once it has a visible plan of its own: until then the
   Contact centre ladder keeps the slot, so taking the old line off the page
   can never leave a new company with nothing to buy. Creating the Support
   records flips it; no deploy is needed for that. */
/* Tabs that sell on a conversation rather than a price list: no plan cards,
   no billing switch and no comparison table, just the feature band and a way
   to talk to sales. The AI agent line is sold on a quote - its note says so -
   and printing two "Buy now" prices directly under that sentence contradicted
   it, and put voice on sale at a fixed price while the voice runtime has not
   carried a call since August. This was live until 23 Sep and was dropped by
   a deploy that should not have touched it. */
const NO_PRICE_LIST: ProductLine[] = ['AI'];

/** Does this tab show plan cards and the feature comparison? */
export const showsPriceList = (product: ProductLine): boolean => !NO_PRICE_LIST.includes(product);

/* The tabs the public page offers, in order. Contact centre is not one of
   them and never stands in for Support: new companies buy Support, while the
   companies already on Contact centre keep it - their plan is on their
   company record, renews on its own snapshot, and every in-app screen walks
   PRODUCT_ORDER, which still carries it. */
export const pricingTabsFor = (_plans: PricingPlan[] = []): ProductLine[] => [...PRICING_TABS];

export const visibleProducts = (plans: PricingPlan[]): ProductLine[] => {
  const shown = (plans || []).filter(shownOnPricing);
  return pricingTabsFor(plans).filter((p) => shown.some((plan) => productOf(plan) === p));
};

/* Which tab a URL opens.
     ?product=contact-centre   - the named tab, when it has a plan
     ?planId=<uuid>            - the tab that plan lives in, so an old deep
                                 link into one plan still lands on it
   and Business phone otherwise. Falls back to the first tab that exists when
   the page has nothing under Business phone. */
/* The public page names four tabs the way the reference does: Business phone,
   Sell, Support, AI agents. The Support slot is filled by the Support (CX)
   ladder, or by Contact centre until that ladder has a plan - either way the
   tab is called Support and its link is ?product=support. In-app screens keep
   PRODUCT_NAME, so a company on Contact centre still sees Contact centre. */
export const publicTabName = (line: ProductLine): string =>
  line === 'CX' || line === 'SUPPORT' ? 'Support' : PRODUCT_NAME[line];

export const publicTabSlug = (line: ProductLine): string => (line === 'SUPPORT' ? 'support' : PRODUCT_SLUG[line]);

/** A card's heading on the public page: the tab's name and the rung. A plan
    with no rung (the synthesised Enterprise card) keeps its own name. */
export const cardTitle = (plan: PricingPlan): string =>
  plan.tier ? `${publicTabName(productOf(plan))} ${plan.tier}` : plan.plan_name;

export const initialProduct = (
  productParam: string | null | undefined,
  planIdParam: string | null | undefined,
  plans: PricingPlan[],
): ProductLine => {
  const available = visibleProducts(plans);
  let asked = productFromSlug(productParam);
  /* An old ?product=contact-centre link lands on Support, its successor. */
  if (asked === 'SUPPORT' && !available.includes('SUPPORT') && available.includes('CX')) asked = 'CX';
  if (asked && (!available.length || available.includes(asked))) return asked;
  if (planIdParam) {
    const plan = plans.filter(shownOnPricing).find((p) => p.uuid === planIdParam);
    if (plan) {
      const via = productOf(plan);
      if (available.includes(via)) return via;
      if (via === 'SUPPORT' && available.includes('CX')) return 'CX';
    }
  }
  if (!available.length || available.includes('BUSINESS')) return 'BUSINESS';
  return available[0];
};

/* The card that gets the "Most popular" badge: the priced plan with the longest
   free trial, since that is the one the funnel is built around; failing that
   the dearest priced plan. */
export const popularUuid = (plans: PricingPlan[]): string | null => {
  const flagged = plans.find((p) => Number(p.is_popular) === 1 || p.is_popular === true);
  if (flagged) return flagged.uuid;
  const priced = plans.filter((p) => priceView(p, 'MONTHLY').kind === 'priced');
  if (!priced.length) return null;
  const withTrial = priced.filter((p) => (num(p.trial_period) ?? 0) > 0);
  const pool = withTrial.length ? withTrial : priced;
  return pool.reduce((best, p) => {
    const t = num(p.trial_period) ?? 0;
    const bt = num(best.trial_period) ?? 0;
    if (t !== bt) return t > bt ? p : best;
    const pv = priceView(p, 'MONTHLY');
    const bv = priceView(best, 'MONTHLY');
    return pv.kind === 'priced' && bv.kind === 'priced' && pv.perMonth > bv.perMonth ? p : best;
  }).uuid;
};

export const trialDays = (plan: PricingPlan): number => Math.max(0, Math.floor(num(plan.trial_period) ?? 0));

/* Which sign-up a button opens. The new flow is the default; the old one stays
   reachable as a backup by setting localStorage.signup_v2 = 'off' (and 'on'
   forces the new one whatever the default is). */
export const signupBase = (stored: string | null | undefined, newFlowByDefault: boolean): string => {
  if (stored === 'on') return '/get-started';
  if (stored === 'off') return '/sign-up';
  return newFlowByDefault ? '/get-started' : '/sign-up';
};

/* ---------------------------------------------------------------------------
   Two plans on the same rung.
   --------------------------------------------------------------------------- */

/** Live, as the platform means it. A record with no status column is live. */
export const planIsActive = (plan: PricingPlan): boolean =>
  String(plan.status ?? 'A').trim().toUpperCase() === 'A';

export interface RungCollision {
  product: ProductLine;
  rank: number;
  plans: { uuid: string; name: string }[];
}

/* Where two plans are sitting on the same rung of the same ladder.
 *
 * The server already refuses to SAVE a plan onto a rung another plan holds —
 * same product line, same tier_rank, both active, both shown. But that guard
 * runs on write, so it only ever protects the admin form. It cannot see a
 * collision that predates it, one made straight in the database, or one
 * created by revealing a hidden plan through anything but the form. Today the
 * business ladder has exactly that shape waiting: two plans are both written
 * down at rank 3, and only the fact that one of them is hidden keeps them
 * apart. Unhide it and the ladder has two third rungs — an order the page
 * settles by price, silently, rather than by anybody's decision.
 *
 * So this asks the same question on READ, over the rows the page is about to
 * draw. It is deliberately a little wider than the server's test: a record
 * with no show_on_pricing column at all — every record written before that
 * control existed — counts as hidden to the server's `|| 0` and as VISIBLE to
 * this page's `shownOnPricing`. The pair a visitor can actually see is the
 * pair that matters on a pricing page, so this counts what the visitor gets,
 * which catches every collision the server would catch and one class it
 * would not.
 *
 * Reported, never repaired. Which of two plans should move is a commercial
 * decision, and a page that quietly dropped one of them would hide the very
 * problem this was written to surface. */
export const rungCollisions = (plans: PricingPlan[]): RungCollision[] => {
  const buckets = new Map<string, RungCollision>();
  for (const plan of plans || []) {
    if (!plan || !plan.uuid) continue;
    if (!planIsActive(plan) || !shownOnPricing(plan)) continue;
    const product = productOf(plan);
    const n = Number(plan.tier_rank);
    const rank = Number.isFinite(n) ? Math.floor(n) : 0;
    const key = `${product}#${rank}`;
    const bucket = buckets.get(key) || { product, rank, plans: [] };
    bucket.plans.push({ uuid: plan.uuid, name: String(plan.plan_name || '').trim() });
    buckets.set(key, bucket);
  }
  return [...buckets.values()]
    .filter((b) => b.plans.length > 1)
    .sort(
      (a, b) =>
        PRODUCT_ORDER.indexOf(a.product) - PRODUCT_ORDER.indexOf(b.product) || a.rank - b.rank,
    );
};

/* One collision, in the words an admin would use to fix it. */
export const describeRungCollision = (clash: RungCollision): string =>
  `${clash.plans.map((p) => `"${p.name}"`).join(' and ')} are both at position ${clash.rank} in the ${PRODUCT_NAME[clash.product]} line. Give one of them a different tier rank.`;

export const signupHref = (base: string, planUuid: string, isTrial: boolean): string =>
  `${base}?planId=${encodeURIComponent(planUuid)}&isTrial=${isTrial ? 'true' : 'false'}`;

/* The custom / enterprise conversation has no self-serve checkout: it goes to
   the sales form, which lives in the older sign-up. */
export const TALK_TO_SALES_PATH = '/sign-up?planId=custom&isTrial=false';

export type Cta = { label: string; href: string };
/* A TINYINT, a boolean or a string, depending on the driver and the path. */
const salesLed = (v: unknown): boolean => v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true';

export const ctasFor = (plan: PricingPlan, cycle: Cycle, base: string): { primary: Cta; trial: Cta | null; note: string | null } => {
  const view = priceView(plan, cycle);
  if (view.kind === 'quote') return { primary: { label: 'Talk to sales', href: TALK_TO_SALES_PATH }, trial: null, note: null };
  /* A price with no record behind it, or a rung the admin sells through sales:
     the price stays on the card, the button is Talk to sales. */
  if (plan.catalogue_only || salesLed(plan.sales_led)) return { primary: { label: 'Talk to sales', href: TALK_TO_SALES_PATH }, trial: null, note: null };
  const days = trialDays(plan);
  const trial = days > 0 ? { label: `Try free for ${days} days`, href: signupHref(base, plan.uuid, true) } : null;
  if (view.kind === 'free') return { primary: { label: 'Get started', href: signupHref(base, plan.uuid, false) }, trial, note: null };
  return { primary: { label: 'Buy now', href: signupHref(base, plan.uuid, false) }, trial, note: trial ? null : 'No free trial on this plan.' };
};
