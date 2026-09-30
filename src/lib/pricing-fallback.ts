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

/* Which pacing a rung may switch on, as the campaign flags on a real record. */
const DIALER_FLAGS: Record<number, Record<string, boolean>> = {
  1: { POWER_DIALER: true, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false },
  2: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: false },
  3: { POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: true },
};

/** A second line under the blurb while a line is catalogue-only. */
export const CATALOGUE_NOTE: Partial<Record<ProductLine, string>> = {
  SELL: 'Priced on your volume. Tell us your list size and how many agents, and we quote the seat.',
};

export const catalogueCards = (line: ProductLine): PricingPlan[] => {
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
  const extra = (Object.keys(CATALOGUE_FOR) as ProductLine[]).flatMap((line) =>
    shown.some((p) => productOf(p) === line) ? [] : catalogueCards(line),
  );
  return [...list, ...extra];
};

/** True when everything the page shows for this line came from the catalogue. */
export const isCatalogueOnly = (plans: PricingPlan[] | null | undefined, line: ProductLine): boolean => {
  const mine = (plans || []).filter((p) => shownOnPricing(p) && productOf(p) === line);
  return mine.length > 0 && mine.every((p) => p.catalogue_only);
};
