/* The in-app catalogue, built from the live plan records.
 *
 * There were two catalogues on this platform and they disagreed. The public
 * /pricing page reads the plan records (GET /api/plan/list), which is what
 * checkout charges against; the in-app "Plans & pricing" screen read a
 * hand-written file, `product-plans.ts`, whose products, tiers and prices were
 * its own. A customer sitting inside the product, looking at a tier they
 * cannot buy, is a worse failure than an out-of-date marketing page: they are
 * one click from Change plan, where the tier is not there.
 *
 * The reconciliation runs one way: **facts from the database, prose from the
 * file.**
 *
 *   - Which products exist, which tiers are in them, what order they are in,
 *     what they cost monthly and yearly, how few seats you may buy, which one
 *     is badged — all read off the record, through the same pure helpers the
 *     public page uses (`pricing-cards.ts`), so the two pages cannot drift.
 *   - The editorial writing in `product-plans.ts` survives: the one-sentence
 *     "who this is for", and the feature lines with their `live` / `build`
 *     readiness. That readiness is the honest part of that file and the part
 *     worth keeping — it is the only place this product tells a customer that
 *     a line they are about to budget around has not landed yet.
 *
 * The two are joined on (product line, tier name), because the records carry
 * the catalogue's own tier names. Where a record has no prose written about it
 * — a new rung, or a plan seeded before anybody wrote about it — the lines are
 * read off the record instead with the same `bullets()` helper the public
 * cards use. Nothing is invented there, and nothing read off a record is ever
 * marked "Coming": a plan record states what an account gets today; it has no
 * column that means "being built", so a readiness claim derived from one would
 * be a claim nobody made, which is the exact dishonesty the readiness flag
 * exists to prevent.
 */

import {
  PRODUCTS,
  type PlanFeature,
  type Product,
  type ProductTier,
} from './product-plans';
import {
  PRODUCT_BLURB,
  PRODUCT_NAME,
  PRODUCT_ORDER,
  PRODUCT_SLUG,
  billingModelOf,
  bullets,
  minSeats,
  plansForProduct,
  poolLine,
  poolSize,
  priceView,
  tierLabel,
  type PricingPlan,
  type ProductLine,
} from './pricing-cards';

/* ------------------------------------------------------------------ */
/* Reading the records                                                 */

/* `useGetPlans()` hands back whatever the API returned, so the rows arrive
   untyped. Anything without a uuid is not a plan and is dropped rather than
   crashing a billing screen. */
const asPlans = (rows: unknown[]): PricingPlan[] =>
  (Array.isArray(rows) ? rows : []).filter(
    (row): row is PricingPlan =>
      !!row &&
      typeof row === 'object' &&
      typeof (row as PricingPlan).uuid === 'string' &&
      !!(row as PricingPlan).uuid,
  );

/* What the record says a month costs. `null` where the plan is quoted — a
   quoted plan has no price to print, whatever leftover figures its cost rows
   still carry (the live Enterprise record carries three). A free plan is 0,
   which is a fact, not a missing answer. */
const monthlyOf = (plan: PricingPlan): number | null => {
  const view = priceView(plan, 'MONTHLY');
  if (view.kind === 'free') return 0;
  return view.kind === 'priced' ? view.perMonth : null;
};

/* What a year actually costs on this plan, from the record's own yearly row —
   the discounted figure where the record discounts it. Never monthly × 12 ×
   an assumed percentage: the assumption is the thing that drifts, and a plan
   whose yearly row is not discounted at all would be advertised with a saving
   it does not give.

   `null` means the record offers no yearly price; that is different from
   `undefined`, which means this tier did not come from a record at all. */
const annualOf = (plan: PricingPlan): number | null => {
  const view = priceView(plan, 'YEARLY');
  if (view.kind !== 'priced') return null;
  return view.cycle === 'YEARLY' && view.perYear !== null && view.perYear > 0 ? view.perYear : null;
};

/* The fewest seats that can be bought.
 *
 * `minSeats()` is the shared rule and answers for almost everything. It
 * returns 1 for anything not sold by the seat, which is right on the public
 * page — a quoted card there prints no figures at all — but loses a real fact
 * here, where the card does say "From N seats" and a quoted tier can have a
 * 25-seat floor. So a quote reads its own column; a pool keeps the shared
 * answer, because a pool has no seats to have a minimum of. */
const minimumSeatsOf = (plan: PricingPlan): number => {
  if (billingModelOf(plan) !== 'QUOTE') return minSeats(plan);
  const n = Number(plan.min_seats);
  return Number.isFinite(n) && n > 1 ? Math.floor(n) : 1;
};

/* The record's own badge. Deliberately the flag and nothing else: the public
   page's `popularUuid()` falls back to a heuristic (longest free trial) when
   nobody has set the flag, which is right for a shop window that must badge
   something, and wrong here — inside the product, "most chosen" should be a
   claim somebody made on purpose. */
const flaggedPopular = (plan: PricingPlan): boolean =>
  Number(plan.is_popular) === 1 || plan.is_popular === true;

/* ------------------------------------------------------------------ */
/* Matching a record to the prose written about it                     */

/* Which editorial product covers which ladder. The records carry the
   catalogue's own product lines, so all four join. */
const EDITORIAL_FOR_LINE: Record<ProductLine, string> = {
  BUSINESS: 'business-phone',
  /* No editorial catalogue entry of its own yet: the Support ladder's prose
     comes from the plan records, which is where its bullets are written. */
  CX: 'contact-centre',
  SUPPORT: 'contact-centre',
  SELL: 'dialer',
  AI: 'ai-agent',
};

const editorialProduct = (line: ProductLine): Product | undefined =>
  PRODUCTS.find((p) => p.id === EDITORIAL_FOR_LINE[line]);

const lower = (s: string | null | undefined): string => String(s || '').trim().toLowerCase();

/* The editorial tier whose prose belongs to this record, or null.
 *
 * The join is the tier name, exactly, inside the tier's own product — the
 * records are written to carry the catalogue's tier names, so an exact match
 * is a real match and a near-match is not one. A record with no prose (a rung
 * nobody has written about yet — the free Basic plan is one) falls through and
 * gets its lines from the record instead.
 *
 * `used` stops one piece of prose being attached to two different tiers, which
 * would put the same "who this is for" sentence on two cards side by side.
 *
 * A rung that has been renamed lists the name it used to go by in
 * `alsoKnownAs`, and a record still carrying the old name matches on that.
 * Renaming a rung in this catalogue and renaming it in the database are two
 * separate acts on two separate days; the card would otherwise lose every
 * written line in the gap between them, which is the worst possible moment for
 * a pricing page to go quiet.
 *
 * An old name never takes a rung that another record on this ladder claims by
 * its current name — `claimed` is every name the line's records go by, and it
 * is what makes that true whatever order the records come in. Without it the
 * first record to be read wins, so a half-finished rename could hand one
 * rung's writing to the record beneath it, which is worse than no writing at
 * all: a card that is confidently wrong rather than visibly thin. */
const proseFor = (
  line: ProductLine,
  plan: PricingPlan,
  used: Set<string>,
  claimed: Set<string>,
): ProductTier | null => {
  const product = editorialProduct(line);
  if (!product) return null;
  /* Three spellings of the same rung, tried in order of how certain each one
     is: the `tier` column where the record fills it in; then the plan's own
     name, for a record written before that column existed; then the plan name
     with the product name taken off the front, because the naming convention
     on every ladder here is "product name + rung" and a record whose tier
     column is blank still carries its rung as the tail of "Business phone Pro".

     That third attempt is not a nicety. This join is all or nothing - a rung
     that fails to match keeps its price and loses every written line at once,
     falling back to the two or three bullets that can be read off the record
     and an empty "who". So one blank column in the database would strip the
     editorial out of an entire product line, and nothing on the resulting page
     would look broken enough for anybody to report it.

     Every spelling is tried against the tiers' CURRENT names first, and only
     then against retired ones. A retired name never takes a rung that another
     record claims by its current name, which is what `claimed` is for: during
     a rename the catalogue and the database disagree for a while, and the
     record that is right must win. */
  const prefix = lower(PRODUCT_NAME[line]);
  const planName = lower(plan.plan_name);
  const candidates = [
    lower(tierLabel(plan)),
    planName,
    planName.startsWith(`${prefix} `) ? planName.slice(prefix.length + 1) : '',
  ].filter(Boolean);
  if (!candidates.length) return null;
  const free = (t: ProductTier): boolean => !used.has(t.id);
  for (const name of candidates) {
    const hit = product.tiers.find((t) => free(t) && lower(t.name) === name);
    if (hit) return hit;
  }
  for (const name of candidates) {
    const hit = product.tiers.find(
      (t) =>
        free(t) &&
        !claimed.has(lower(t.name)) &&
        (t.alsoKnownAs || []).some((old) => lower(old) === name),
    );
    if (hit) return hit;
  }
  return null;
};

/* ------------------------------------------------------------------ */
/* Feature lines                                                       */

/* Lines read off the record, for a rung nobody has written prose about.
 *
 * `bullets()` is the public page's reader: allowances, included numbers,
 * storage, starting credit, the pool size, and for a quoted plan the three
 * commercial lines it prints instead of a wall of ticks. Every one of those is
 * a statement about what the account gets the moment it is bought, so every
 * one of them is `live`. Nothing here can be marked "Coming" — see the note at
 * the top of this file. */
const featuresFromRecord = (plan: PricingPlan): PlanFeature[] =>
  bullets(plan).map((label) => ({ label, readiness: 'live' as const }));

/* ------------------------------------------------------------------ */
/* Building the catalogue                                              */

/* Said on a product whose every rung is a conversation pool, where the
   editorial file has nothing to say about it. Read off `billing_model`, so it
   appears only where the records really are sold that way. */
const POOL_PRODUCT_NOTE =
  'Each plan here is a pool of conversations for the whole company, not a seat somebody sits in. The size is how many conversations are included each month.';

export const productsFromPlans = (rows: unknown[]): Product[] => {
  const plans = asPlans(rows);
  const out: Product[] = [];

  for (const line of PRODUCT_ORDER) {
    /* Already filtered to what the admin shows, and already in the contract's
       order: product line, then rung, then the admin's position, then price. */
    const forLine = plansForProduct(plans, line);
    if (!forLine.length) continue;

    const editorial = editorialProduct(line);
    const used = new Set<string>();
    /* Every rung name these records go by, so a retired name cannot take a
       rung one of them still claims outright. Read before the loop, because
       the record that would lose out may be the one read last. */
    const claimed = new Set<string>(
      forLine.map((p) => lower(tierLabel(p)) || lower(p.plan_name)).filter(Boolean),
    );
    const tiers: ProductTier[] = [];

    for (const plan of forLine) {
      const prose = proseFor(line, plan, used, claimed);
      if (prose) used.add(prose.id);

      const name = tierLabel(plan) || String(plan.plan_name || '').trim();
      const pool = poolSize(plan);
      const description = String(plan.description || '').trim();

      /* "Everything in X, plus:" is said only where the editorial file said
         this rung inherits the one beneath it — the records carry a ladder
         position, not a promise that a rung contains the one below it, and
         inventing that promise would be inventing a feature. Where the file
         names a rung inside this same product, the NAME is taken from the live
         ladder instead of the file, so the sentence always points at a tier
         the customer can see on this page; a cross-product reference
         ("Business phone Pro") is left as written. */
      let builtOn: string | undefined;
      if (prose?.builtOn) {
        const withinProduct = (editorial?.tiers || []).some(
          (t) => lower(t.name) === lower(prose.builtOn),
        );
        builtOn = withinProduct
          ? tiers.length
            ? tiers[tiers.length - 1].name
            : undefined
          : prose.builtOn;
      }

      tiers.push({
        id: plan.uuid,
        name,
        monthlyPerSeat: monthlyOf(plan),
        annualPrice: annualOf(plan),
        minimumSeats: minimumSeatsOf(plan),
        who: prose?.who || description || poolLine(plan) || '',
        ...(builtOn ? { builtOn } : {}),
        features: prose ? prose.features : featuresFromRecord(plan),
        ...(pool ? { poolSize: pool } : {}),
        ...(flaggedPopular(plan) ? { recommended: true } : {}),
      });
    }

    const everyTierIsAPool = tiers.length > 0 && tiers.every((t) => !!t.poolSize);

    out.push({
      id: PRODUCT_SLUG[line],
      name: PRODUCT_NAME[line],
      summary: editorial?.summary || PRODUCT_BLURB[line],
      ...(editorial?.note
        ? { note: editorial.note }
        : everyTierIsAPool
          ? { note: POOL_PRODUCT_NOTE }
          : {}),
      ...(editorial?.usage ? { usage: editorial.usage } : {}),
      ...(editorial?.includedMinutesPerSeat
        ? { includedMinutesPerSeat: editorial.includedMinutesPerSeat }
        : {}),
      tiers,
    });
  }

  return out;
};

/* ------------------------------------------------------------------ */
/* When there is no price list to build from                           */

/* The screen used to fall back to the hand-written catalogue in
 * `product-plans.ts` - its tiers and ITS PRICES - whenever the plan records
 * were on their way, could not be read, or held nothing to show, under the
 * words "these are our standard published prices". Those figures are typed
 * into the portal. A price changed in the back office, a plan taken off sale
 * or a line hidden from the price list went on being shown, at the old figure,
 * with a "Choose" button under it - on exactly the occasions nobody could
 * check it against the records.
 *
 * Plans and their prices live in the database and reach the portal from the
 * server. With no list from the server the screen says so in words; none of
 * these sentences carries a figure, and the test reads them to make sure.
 */
export const PRICE_LIST_LOADING_TEXT = 'Reading the current price list…';
export const PRICE_LIST_NOT_SENT_TEXT =
  'The price list could not be read just now, so no plans and no prices are shown. Nothing about your plan has changed. Reload the page to try again.';
export const PRICE_LIST_NONE_TEXT = 'No plans are on the price list for this account just now.';

/**
 * The sentence to show in place of the plans, or null when there are plans to
 * show. `count` is how many products the records built; `pending` is true
 * while the request is on its way, `failed` when it did not come back.
 */
export const priceListWords = ({
  count,
  pending = false,
  failed = false,
}: {
  count: number;
  pending?: boolean;
  failed?: boolean;
}): string | null => {
  if (count > 0) return null;
  if (pending) return PRICE_LIST_LOADING_TEXT;
  return failed ? PRICE_LIST_NOT_SENT_TEXT : PRICE_LIST_NONE_TEXT;
};

/* ------------------------------------------------------------------ */
/* What paying yearly is actually worth                                */

/* The best saving any tier of this product offers for paying yearly, as a
   whole percent, from the real figures on the records rather than a flat
   assumed discount. Zero where the product has no yearly offer at all, so the
   control on that tab can say "Yearly" and promise nothing. */
export const annualSavingPct = (product: Product | null | undefined): number => {
  let best = 0;
  for (const tier of product?.tiers || []) {
    const monthly = tier.monthlyPerSeat;
    const year = tier.annualPrice;
    if (monthly === null || monthly <= 0) continue;
    if (year === null || year === undefined || year <= 0) continue;
    const perMonth = year / 12;
    if (perMonth >= monthly) continue;
    const pct = Math.round((1 - perMonth / monthly) * 100);
    if (pct > best) best = pct;
  }
  return best;
};

/* What a year costs on this tier, for the screen.
 *
 * A tier built from a record carries the record's own figure, including a
 * deliberate `null` where the record offers no year at all. A tier from the
 * static fallback catalogue carries nothing, and only then does the old flat
 * discount apply — which is the honest reading of that file, since a flat
 * percentage is exactly what it always was. */
export const tierAnnual = (
  tier: ProductTier,
  flatDiscount: (monthly: number | null) => number | null,
): number | null =>
  tier.annualPrice === undefined ? flatDiscount(tier.monthlyPerSeat) : tier.annualPrice;
