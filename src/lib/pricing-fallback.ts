/* Lines the pricing page must show before they have a purchasable record.

   The page is data-driven: a tab exists only when the catalogue returns a
   visible plan for it. Sell has none yet, so without this its tab would not
   exist at all. Here it is built from our own product catalogue
   (product-plans.ts), and sold the way that catalogue already says it is sold
   - "the seat price is quoted on your volume" - which is also how the
   reference sells it today.

   These cards are honest by construction: every bullet is a feature the
   catalogue marks live (never `build`), the card is a quote so it offers Talk
   to sales and never Buy now, and it has no uuid the sign-up flow could
   accept. The moment a real Sell record is published, it replaces all of
   this - the fallback only fills a line that has nothing. */
import { PRODUCTS } from './product-plans';
import { productOf, shownOnPricing, type PricingPlan, type ProductLine } from './pricing-cards';

const CATALOGUE_FOR: Partial<Record<ProductLine, string>> = { SELL: 'dialer' };

/* The Support ladder, priced to match the reference tier for tier: $95 / $135
   / $170 a seat monthly, $80 / $115 / $150 a seat on the year. These are the
   same figures as deliverables/cx-records/*.json, the records create-plans.sh
   will publish - a test keeps the two in step. Until those records exist
   nothing can charge these prices, so every rung offers Talk to sales. */
export const SUPPORT_LADDER = [
  { tier: 'Essentials', rank: 1, seats: 3, popular: false, monthly: 95, quarterly: 285, sixMonth: 570, yearList: 1140, yearCharged: 960,
    description: "A contact centre for a team whose job is answering customers.",
    bullets: ["Queues, routing and a live wallboard", "Domestic calling included - no per-minute meter", "Call recording, with retention set by your own policy", "Reports on queues, agents and outcomes", "HubSpot, Zoho and Zapier"] },
  { tier: 'Advanced', rank: 2, seats: 3, popular: true, monthly: 135, quarterly: 405, sixMonth: 810, yearList: 1620, yearCharged: 1380,
    description: "Adds an AI agent on chat, so routine questions are answered before anyone queues.",
    bullets: ["Everything in Support Essentials", "An AI agent that answers web chat on its own", "Hands the conversation to a person the moment it should"] },
  { tier: 'Premium', rank: 3, seats: 5, popular: false, monthly: 170, quarterly: 510, sixMonth: 1020, yearList: 2040, yearCharged: 1800,
    description: "Adds WhatsApp, Facebook, Instagram and Telegram, so every channel lands in the same queue.",
    bullets: ["Everything in Support Advanced", "WhatsApp, Facebook, Instagram and Telegram in the same queue"] },
];

/* What a Support rung includes is read from the Contact centre record of the
   same rung: that blob is the flags the platform actually enforces, so the
   comparison under the Support tab says what we have and not what we wish we
   had. Copied, never shared - no Contact centre record is changed. */
const INHERITED_FROM_CONTACT_CENTRE = [
  'features', 'free_calls', 'free_sms', 'free_outbound_mms', 'free_storage', 'licenses', 'did_count',
  'ai_call_free_minutes', 'ai_message_free_reply', 'ai_call_rate', 'ai_message_rate', 'per_gb_price',
] as const;

const supportCards = (plans: PricingPlan[]): PricingPlan[] =>
  SUPPORT_LADDER.map((rung) => {
    const cc = plans.find((p) => productOf(p) === 'SUPPORT' && String(p.tier || '').toLowerCase() === rung.tier.toLowerCase());
    const inherited = Object.fromEntries(
      INHERITED_FROM_CONTACT_CENTRE.filter((k) => cc && (cc as unknown as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, JSON.parse(JSON.stringify((cc as unknown as Record<string, unknown>)[k]))]),
    );
    return {
      ...inherited,
      uuid: `catalogue-cx-${rung.tier.toLowerCase()}`,
      plan_name: `Support ${rung.tier}`,
      description: rung.description,
      billing_model: 'PER_SEAT',
      product_line: 'CX',
      tier: rung.tier,
      tier_rank: rung.rank,
      min_seats: rung.seats,
      show_on_pricing: 1,
      status: 'A',
      is_popular: rung.popular ? 1 : 0,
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

/* Which pacing a rung may switch on, as the campaign flags on a real record. */
const DIALER_FLAGS: Record<number, Record<string, boolean>> = {
  1: { POWER_DIALER: true, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false },
  2: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: false },
  3: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: true },
};

/** A second line under the blurb while a line is catalogue-only. */
export const CATALOGUE_NOTE: Partial<Record<ProductLine, string>> = {
  CX: 'Talk to sales to start on any Support plan. The prices shown are the prices you pay.',
  SELL: 'Priced on your volume. Tell us your list size and how many agents, and we quote the seat.',
};

export const catalogueCards = (line: ProductLine, plans: PricingPlan[] = []): PricingPlan[] => {
  if (line === 'CX') return supportCards(plans);
  const product = PRODUCTS.find((p) => p.id === CATALOGUE_FOR[line]);
  if (!product) return [];
  return product.tiers.map((tier, i) => {
    const own = tier.features.filter((f) => f.readiness === 'live').map((f) => f.label);
    return {
      uuid: `catalogue-${line.toLowerCase()}-${tier.id}`,
      plan_name: `${product.name} ${tier.name}`,
      description: tier.who,
      billing_model: 'QUOTE',
      product_line: line,
      tier: tier.name,
      tier_rank: i + 1,
      show_on_pricing: 1,
      status: 'A',
      is_popular: tier.recommended ? 1 : 0,
      pricing_bullets: tier.builtOn ? [`Everything in ${tier.builtOn}`, ...own] : own,
      licenses: null,
      cost: null,
      catalogue_only: true,
      features: { plan_features: { campaign: { IS_SHOW: true, access: DIALER_FLAGS[i + 1] || DIALER_FLAGS[3] } } },
    } as PricingPlan;
  });
};

/** The plan list the public page renders: the records, plus a catalogue line
    for any line in CATALOGUE_FOR that has no visible record of its own. */
export const withCatalogueLines = (plans: PricingPlan[] | null | undefined): PricingPlan[] => {
  const list = (plans || []).filter(Boolean);
  const shown = list.filter(shownOnPricing);
  /* Only fill a gap in a catalogue that actually arrived. An empty list means
     the plans failed to load or have not loaded yet, and the page must say so
     rather than show a line of invented cards in their place. */
  if (!shown.length) return list;
  const lines = [...(Object.keys(CATALOGUE_FOR) as ProductLine[]), 'CX' as ProductLine];
  const extra = lines.flatMap((line) => (shown.some((p) => productOf(p) === line) ? [] : catalogueCards(line, list)));
  return [...list, ...extra];
};

/** True when everything the page shows for this line came from the catalogue. */
export const isCatalogueOnly = (plans: PricingPlan[] | null | undefined, line: ProductLine): boolean => {
  const mine = (plans || []).filter((p) => shownOnPricing(p) && productOf(p) === line);
  return mine.length > 0 && mine.every((p) => p.catalogue_only);
};

/* Whether a line has anything to compare. A catalogue line built from a real
   record's flags (Support) does; one built from marketing copy alone (Sell)
   does not, and drawing a table for it would invent every cell. */
const COMPARABLE_WHEN_CATALOGUE: Partial<Record<ProductLine, boolean>> = { CX: true };
export const hasComparison = (plans: PricingPlan[] | null | undefined, line: ProductLine): boolean =>
  !isCatalogueOnly(plans, line) || !!COMPARABLE_WHEN_CATALOGUE[line];
