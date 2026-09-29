/* Lines the pricing page must show before they have a purchasable record.

   The page is data-driven: a tab exists only when the catalogue returns a
   visible plan for it. Sell and Support have no plan records yet, so without
   this neither tab would exist. Each is built here from the same figures as
   its record files (deliverables/sell-records, deliverables/cx-records) -
   the records create-plans.sh publishes - and a test keeps the two in step.

   Placement follows the reference's categories: every rung prints its price;
   Essentials is self-serve and Advanced and Premium are sold through sales.
   That needs a record to charge the price, so until the records exist every
   rung here offers Talk to sales - a Buy now with nothing behind it would let
   the page and the till disagree. The moment a line's records are published
   they replace all of this, and their own sales_led flag gives the reference's
   layout: Buy now and Try free on Essentials, Talk to sales above it. */
import { productOf, shownOnPricing, type PricingPlan, type ProductLine } from './pricing-cards';

export interface LadderRung {
  tier: string; rank: number; seats: number; popular: boolean; salesLed: boolean;
  monthly: number; quarterly: number; sixMonth: number; yearList: number; yearCharged: number;
  description: string; bullets: string[];
}

/* Support: the reference's prices, tier for tier - $95 / $135 / $170 a seat
   monthly, $80 / $115 / $150 on the year. */
export const SUPPORT_LADDER: LadderRung[] = [
  { tier: 'Essentials', rank: 1, seats: 3, popular: false, salesLed: false, monthly: 95, quarterly: 285, sixMonth: 570, yearList: 1140, yearCharged: 960,
    description: "A contact centre for a team whose job is answering customers.",
    bullets: ["Queues, routing and a live wallboard", "Domestic calling included, with no per-minute meter", "Call recording, with retention set by your own policy", "Reports on queues, agents and outcomes", "HubSpot, Zoho and Zapier"] },
  { tier: 'Advanced', rank: 2, seats: 3, popular: true, salesLed: true, monthly: 135, quarterly: 405, sixMonth: 810, yearList: 1620, yearCharged: 1380,
    description: "Adds an AI agent on chat, so routine questions are answered before anyone queues.",
    bullets: ["Everything in Support Essentials", "An AI agent that answers web chat on its own", "Hands the conversation to a person the moment it should"] },
  { tier: 'Premium', rank: 3, seats: 5, popular: false, salesLed: true, monthly: 170, quarterly: 510, sixMonth: 1020, yearList: 2040, yearCharged: 1800,
    description: "Adds WhatsApp, Facebook, Instagram and Telegram, so every channel lands in the same queue.",
    bullets: ["Everything in Support Advanced", "WhatsApp, Facebook, Instagram and Telegram in the same queue"] },
];

/* Sell: $45 / $99 / $155 monthly, $35 / $85 / $130 on the year - under the
   reference on every rung, with 2,000 calling minutes a seat it meters. The
   rungs differ by pacing mode only, because that is all the records tell
   apart; every other campaign setting is on every rung. */
export const SELL_LADDER: LadderRung[] = [
  { tier: 'Essentials', rank: 1, seats: 3, popular: false, salesLed: false, monthly: 45, quarterly: 135, sixMonth: 270, yearList: 540, yearCharged: 420,
    description: "Preview dialling for a sales team working a list, with the compliance rules built in.",
    bullets: ["Preview campaigns, with preview and wrap-up timers", "Calling hours, do-not-call, attempt limits and consent rules", "Contact lists, groups and imports", "Call scripts, dispositions and callback scheduling", "Live campaign monitor, reports and call logs", "2,000 calling minutes included per seat"] },
  { tier: 'Advanced', rank: 2, seats: 3, popular: true, salesLed: true, monthly: 99, quarterly: 297, sixMonth: 594, yearList: 1188, yearCharged: 1020,
    description: "Adds progressive dialling, so the next call starts as soon as an agent is free.",
    bullets: ["Everything in Sell Essentials", "Progressive campaigns", "Answering machine detection"] },
  { tier: 'Premium', rank: 3, seats: 5, popular: false, salesLed: true, monthly: 155, quarterly: 465, sixMonth: 930, yearList: 1860, yearCharged: 1560,
    description: "Adds predictive dialling, paced against the abandon rate you set.",
    bullets: ["Everything in Sell Advanced", "Predictive campaigns", "An abandon-rate target that paces the dialer", "A minimum number of agents before predictive starts"] },
];

const LADDERS: Partial<Record<ProductLine, { name: string; rungs: LadderRung[]; inheritFrom: (tier: string) => (p: PricingPlan) => boolean; comparable: boolean }>> = {
  /* A Support rung inherits the flags of the Contact centre rung of the same
     name: that blob is what the platform enforces, so its comparison says
     what we have. Copied, never shared - no Contact centre record changes. */
  CX: { name: 'Support', rungs: SUPPORT_LADDER, inheritFrom: (tier) => (p) => productOf(p) === 'SUPPORT' && String(p.tier || '').toLowerCase() === tier.toLowerCase(), comparable: true },
  /* A Sell seat is built on a Business phone Pro seat, with the campaign
     module switched on; its comparison is the dialer's own rows
     (SELL_PARITY_SECTIONS), read off the flags below. */
  SELL: { name: 'Sell', rungs: SELL_LADDER, inheritFrom: () => (p) => productOf(p) === 'BUSINESS' && String(p.tier || '').toLowerCase() === 'pro', comparable: true },
};

const DIALER_FLAGS: Record<number, Record<string, boolean>> = {
  1: { POWER_DIALER: true, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false },
  2: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: false },
  3: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: true },
};

const CAMPAIGN_ACTIONS = { add: true, edit: true, view: true, pause: true, delete: true, summary: true };

const INHERITED = [
  'features', 'free_calls', 'free_sms', 'free_outbound_mms', 'free_storage', 'licenses', 'did_count',
  'ai_call_free_minutes', 'ai_message_free_reply', 'ai_call_rate', 'ai_message_rate', 'per_gb_price',
] as const;

/** A second line under the blurb while a line is shown from its ladder. */
export const CATALOGUE_NOTE: Partial<Record<ProductLine, string>> = {
  CX: 'Talk to sales to start on any Support plan. The prices shown are the prices you pay.',
  SELL: 'Talk to sales to start on any Sell plan. The prices shown are the prices you pay.',
};

export const catalogueCards = (line: ProductLine, plans: PricingPlan[] = []): PricingPlan[] => {
  const spec = LADDERS[line];
  if (!spec) return [];
  return spec.rungs.map((rung) => {
    const from = plans.find(spec.inheritFrom(rung.tier));
    const inherited: Record<string, unknown> = Object.fromEntries(
      INHERITED.filter((k) => from && (from as unknown as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, JSON.parse(JSON.stringify((from as unknown as Record<string, unknown>)[k]))]),
    );
    if (line === 'SELL') {
      const f = (inherited.features as { plan_features?: Record<string, unknown> } | undefined) || {};
      const pf = { ...(f.plan_features || {}) };
      /* The same blob the Sell records carry, actions included: the sidebar
         shows the campaign screens only where campaign.action.view is on. */
      pf.campaign = { IS_SHOW: true, access: DIALER_FLAGS[rung.rank] || DIALER_FLAGS[3], action: { ...CAMPAIGN_ACTIONS } };
      inherited.features = { ...f, plan_features: pf };
      inherited.free_calls = 2000;
    }
    return {
      ...inherited,
      uuid: `catalogue-${line.toLowerCase()}-${rung.tier.toLowerCase()}`,
      plan_name: `${spec.name} ${rung.tier}`,
      description: rung.description,
      billing_model: 'PER_SEAT',
      product_line: line,
      tier: rung.tier,
      tier_rank: rung.rank,
      min_seats: rung.seats,
      show_on_pricing: 1,
      status: 'A',
      is_popular: rung.popular ? 1 : 0,
      sales_led: rung.salesLed ? 1 : 0,
      pricing_bullets: rung.bullets,
      catalogue_only: true,
      cost: [
        { type: 'MONTHLY', original_price: rung.monthly, discount: 0, discount_price: 0, discount_enabled: false },
        { type: 'QUARTERLY', original_price: rung.quarterly, discount: 0, discount_price: 0, discount_enabled: false },
        { type: 'SIX_MONTH', original_price: rung.sixMonth, discount: 0, discount_price: 0, discount_enabled: false },
        { type: 'YEARLY', original_price: rung.yearList, discount: Math.round((1 - rung.yearCharged / rung.yearList) * 100), discount_price: rung.yearCharged, discount_enabled: true },
      ],
    } as unknown as PricingPlan;
  });
};

/** The plan list the public page renders: the records, plus a ladder for any
    line in LADDERS with no visible record of its own. Never on an empty list:
    that means the plans failed to load, and the page must say so. */
export const withCatalogueLines = (plans: PricingPlan[] | null | undefined): PricingPlan[] => {
  const list = (plans || []).filter(Boolean);
  const shown = list.filter(shownOnPricing);
  if (!shown.length) return list;
  const extra = (Object.keys(LADDERS) as ProductLine[]).flatMap((line) =>
    shown.some((p) => productOf(p) === line) ? [] : catalogueCards(line, list),
  );
  return [...list, ...extra];
};

/** True when everything the page shows for this line came from its ladder. */
export const isCatalogueOnly = (plans: PricingPlan[] | null | undefined, line: ProductLine): boolean => {
  const mine = (plans || []).filter((p) => shownOnPricing(p) && productOf(p) === line);
  return mine.length > 0 && mine.every((p) => p.catalogue_only);
};

/** Whether a line has anything honest to compare. */
export const hasComparison = (plans: PricingPlan[] | null | undefined, line: ProductLine): boolean =>
  !isCatalogueOnly(plans, line) || !!LADDERS[line]?.comparable;
