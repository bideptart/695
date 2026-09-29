/* The plan cards on the public pricing page, with the product tab strip and
   the billing switch above them.

   Built from the live plan records. Every decision - which tab exists, which
   plans belong in it, what the price block prints for each of the three
   billing models, which card is badged, what the buttons say and where they
   go - lives in src/lib/pricing-cards.ts and is unit-tested there. There are
   no business rules in this file: it chooses elements and class names. */
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from '@/assets/icons';
import Loader from '@/components/custom/loader';
import {
  PRODUCT_BLURB,
  PRODUCT_NOTE,
  PRODUCT_SLUG,
  cardTitle,
  publicTabName,
  billingModelOf,
  bullets,
  cardColumns,
  ctasFor,
  maxSavingPct,
  minSeatsLine,
  money,
  plansForProduct,
  popularUuid,
  priceCadence,
  priceView,
  seatLine,
  showsBillingSwitch,
  showsPriceList,
  withEnterprise,
  tierBadge,
  type Cycle,
  type PricingPlan,
  type ProductLine,
} from '@/lib/pricing-cards';
import { CATALOGUE_NOTE, hasComparison, isCatalogueOnly } from '@/lib/pricing-fallback';
import { CURRENCY_SYMBOL } from '@/lib/billing-money';

type Props = {
  plans: PricingPlan[] | undefined;
  isLoading: boolean;
  cycle: Cycle;
  onCycle: (cycle: Cycle) => void;
  product: ProductLine;
  products: ProductLine[];
  onProduct: (product: ProductLine) => void;
  signupBase: string;
  onCompare: () => void;
};

export const tabId = (p: ProductLine) => `pp-tab-${PRODUCT_SLUG[p]}`;
export const panelId = (p: ProductLine) => `pp-panel-${PRODUCT_SLUG[p]}`;

/* A row of words, one underlined. Left and Right walk it, Home and End jump
   to the ends, as a tablist is expected to. */
const ProductTabs = ({
  products,
  product,
  onProduct,
}: {
  products: ProductLine[];
  product: ProductLine;
  onProduct: (p: ProductLine) => void;
}) => {
  const move = (delta: number) => {
    const at = products.indexOf(product);
    const next = products[(at + delta + products.length) % products.length];
    if (next) {
      onProduct(next);
      document.getElementById(tabId(next))?.focus();
    }
  };
  const jump = (to: ProductLine) => {
    onProduct(to);
    document.getElementById(tabId(to))?.focus();
  };
  /* On a phone the strip scrolls sideways, so a link that opens the fourth tab
     would otherwise land with that tab off the right-hand edge. Only the strip
     moves - block:'nearest' keeps the page where it is. */
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = document.getElementById(tabId(product));
    const box = strip.current;
    if (!el || !box || box.scrollWidth <= box.clientWidth) return;
    el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
  }, [product]);
  return (
    <div className="pp-tabs-wrap">
      <div className="pp-tabs" role="tablist" aria-label="Product" ref={strip}>
        {products.map((p) => (
          <button
            key={p}
            id={tabId(p)}
            type="button"
            role="tab"
            className="pp-tab"
            aria-selected={p === product}
            aria-controls={panelId(p)}
            tabIndex={p === product ? 0 : -1}
            onClick={() => onProduct(p)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
              else if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
              else if (e.key === 'Home') { e.preventDefault(); jump(products[0]); }
              else if (e.key === 'End') { e.preventDefault(); jump(products[products.length - 1]); }
            }}
          >
            {publicTabName(p)}
          </button>
        ))}
      </div>
    </div>
  );
};

const BillingSwitch = ({ cycle, onCycle, saving }: { cycle: Cycle; onCycle: (c: Cycle) => void; saving: number }) => (
  <div className="pp-billing">
    <div className="pp-switch" role="tablist" aria-label="Billing cycle">
      {(['MONTHLY', 'YEARLY'] as Cycle[]).map((c) => (
        <button
          key={c}
          type="button"
          role="tab"
          className="pp-switch-btn"
          aria-selected={cycle === c}
          onClick={() => onCycle(c)}
        >
          {c === 'MONTHLY' ? 'Monthly' : 'Annual'}
        </button>
      ))}
    </div>
    {saving > 0 && <span className="pp-save">Save up to {saving}% paying annually</span>}
  </div>
);

const PriceBlock = ({ plan, cycle }: { plan: PricingPlan; cycle: Cycle }) => {
  const view = priceView(plan, cycle);
  const cadence = priceCadence(plan, view);
  const from = minSeatsLine(plan);
  return (
    <div className="pp-price">
      <div className="pp-amount-row">
        {view.kind === 'quote' ? (
          <span className="pp-amount pp-amount--words">Let&apos;s talk</span>
        ) : (
          <>
            <span className="pp-amount">{view.kind === 'free' ? `${CURRENCY_SYMBOL}0` : money(view.perMonth)}</span>
            {view.kind === 'priced' && view.listPerMonth !== null && (
              <span className="pp-was">
                <span className="sr-only">Usually </span>
                {money(view.listPerMonth)}
              </span>
            )}
          </>
        )}
      </div>
      <p className="pp-cadence">{cadence}</p>
      <p className="pp-minseats">{from || '\u00a0'}</p>
    </div>
  );
};

const PlanCard = ({
  plan,
  cycle,
  popular,
  signupBase,
}: {
  plan: PricingPlan;
  cycle: Cycle;
  popular: boolean;
  signupBase: string;
}) => {
  const navigate = useNavigate();
  const ctas = ctasFor(plan, cycle, signupBase);
  const points = bullets(plan);
  const quiet = billingModelOf(plan) === 'QUOTE';
  const rung = tierBadge(plan);
  return (
    <article
      className={`pp-card${popular ? ' pp-card--popular' : ''}${quiet ? ' pp-card--quiet' : ''}`}
      data-plan={plan.plan_name}
      aria-labelledby={`pp-plan-${plan.uuid}`}
    >
      <div className="pp-card-top">
        {rung && <span className="pp-tier">{rung}</span>}
        {popular && <span className="pp-badge">Most popular</span>}
      </div>
      <h2 className="pp-name" id={`pp-plan-${plan.uuid}`}>
        {cardTitle(plan)}
      </h2>
      <p className="pp-desc">{plan.description || ''}</p>
      <PriceBlock plan={plan} cycle={cycle} />
      <div className="pp-cta">
        <button
          type="button"
          className={`pp-btn ${quiet ? 'pp-btn--ghost' : 'pp-btn--primary'}`}
          onClick={() => navigate(ctas.primary.href)}
        >
          {ctas.primary.label}
        </button>
        <div className="pp-cta-slot">
          {ctas.trial ? (
            <button type="button" className="pp-btn pp-btn--ghost" onClick={() => navigate(ctas.trial!.href)}>
              {ctas.trial.label}
            </button>
          ) : ctas.note ? (
            <p className="pp-note">{ctas.note}</p>
          ) : null}
        </div>
      </div>
      <div className="pp-incl">
        <p className="pp-incl-head">{seatLine(plan)}</p>
        <ul className="pp-bullets">
          {points.map((point) => (
            <li key={point} className="pp-bullet">
              <span className="pp-check" aria-hidden="true">
                <Check />
              </span>
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
};

const PlanCards = ({
  plans,
  isLoading,
  cycle,
  onCycle,
  product,
  products,
  onProduct,
  signupBase,
  onCompare,
}: Props) => {
  const priced = showsPriceList(product);
  const catalogueOnly = isCatalogueOnly(plans, product);
  const found = plansForProduct(plans || [], product);
  /* Every priced ladder ends on a quoted rung. withEnterprise adds one only
     when the admin has not published a QUOTE plan of their own - a real
     record always wins. It was live until 23 Sep and is back. */
  const shown = priced ? withEnterprise(found, product) : found;
  const popular = popularUuid(found);
  /* `pp-grid--solo` caps the width of a one-card category - which is the shape
     a quoted AI line takes. Without it the single column is the whole page and
     a "Let's talk" panel ends up a metre wide. */
  const cols = {
    '--pp-cols-md': String(cardColumns(shown.length, 2)),
    '--pp-cols-lg': String(cardColumns(shown.length, 4)),
  } as React.CSSProperties;
  return (
    <section className="flex flex-col gap-7" aria-label="Plans">
      <div className="pp-head">
        <h1 className="pp-title">Plans for every size of team</h1>
        <p className="pp-sub">
          Start a plan free, add people as you grow, and change plan whenever you like. Prices are
          the ones checkout charges.
        </p>
      </div>
      {products.length > 1 && (
        <div className="flex flex-col items-center gap-3">
          <ProductTabs products={products} product={product} onProduct={onProduct} />
          <p className="pp-blurb">{PRODUCT_BLURB[product]}</p>
          {/* Only the quoted category carries one, and only because it is the
              one tab with no price to read. */}
          {(PRODUCT_NOTE[product] || (catalogueOnly && CATALOGUE_NOTE[product])) && (
            <p className="pp-productnote">{PRODUCT_NOTE[product] || CATALOGUE_NOTE[product]}</p>
          )}
        </div>
      )}
      {/* A Monthly / Annual switch above a tab whose only card says "Let's
          talk" changes nothing on the page, so it is not drawn. */}
      {priced && showsBillingSwitch(shown) && (
        <BillingSwitch cycle={cycle} onCycle={onCycle} saving={maxSavingPct(found)} />
      )}
      {priced && (
      <div id={panelId(product)} role="tabpanel" aria-labelledby={tabId(product)} tabIndex={-1}>
        {isLoading ? (
          <div className="flex justify-center py-16">
            <Loader variant="blue" />
          </div>
        ) : shown.length ? (
          <div className={`pp-grid${shown.length === 1 ? ' pp-grid--solo' : ''}`} style={cols}>
            {shown.map((plan) => (
              <PlanCard
                key={plan.uuid}
                plan={plan}
                cycle={cycle}
                popular={plan.uuid === popular}
                signupBase={signupBase}
              />
            ))}
          </div>
        ) : (
          <div className="pp-card text-center">
            <p className="pp-sub mx-auto">
              Plans could not be loaded. Refresh the page, or{' '}
              <button type="button" className="pp-link" onClick={onCompare}>
                see the feature comparison
              </button>
              .
            </p>
          </div>
        )}
      </div>
      )}
      {priced && hasComparison(plans, product) && (
      <p className="pp-foot">
        Prices exclude taxes and regulatory fees, added at checkout. Cancel anytime.{' '}
        <button type="button" className="pp-link" onClick={onCompare}>
          Compare every feature
        </button>
      </p>
      )}
    </section>
  );
};

export default PlanCards;
