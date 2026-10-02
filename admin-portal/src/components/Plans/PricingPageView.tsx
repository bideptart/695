/* The Pricing page view: the plans the public page shows, in the order it
 * shows them, a product line at a time - and under each line, the plans on it
 * that are NOT on the page, each saying why (hidden, deactivated, no price).
 *
 * The order is the public page's own (lib/planState.byPricingOrder, which
 * follows the portal's orderPlans): the rung inside the line, then the
 * provider's position, then the price. The number on each card is its place
 * on its line.
 *
 * Two things here are the PORTAL'S decisions, not settings of a plan, and are
 * said in words beside the line they apply to: it has no tab for the Contact
 * centre line, and it prints no price on the AI agents line.
 *
 * Whether a plan is shown is the server's `on_pricing_page` when a row carries
 * it. When no row does, it is worked out from the plan's own status and
 * "Show on the pricing page" - and the view says so at the top, because that
 * cannot catch a plan the server leaves out for having no price.
 */
import { pricingPageLayout, PRICING_DERIVED_NOTE, type PlanState } from "@/lib/planState";
import { Badge, FaxBadge, PriceText, PricingBadge, StatusBadge } from "../PlanPicker/PlanBadges";

const Card = ({ plan, place, onEdit }: { plan: PlanState; place: number; onEdit: (plan: PlanState) => void }) => (
  <li className="flex min-w-0 flex-col gap-2 rounded-lg border border-grey-300 bg-white p-3">
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-grey-700">{`Card ${place}${plan.tier ? ` · ${plan.tier}` : ""}`}</p>
        <p className="break-words text-sm font-semibold text-secondary">{plan.name}</p>
      </div>
      {plan.isDefault ? null : (
        <button type="button" onClick={() => onEdit(plan)} className="shrink-0 rounded-md px-2 py-1 text-[12px] font-semibold text-primary hover:bg-primary/10" aria-label={`Edit ${plan.name}`}>
          Edit
        </button>
      )}
    </div>
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
      <div>
        <dt className="text-[11px] text-grey-700">Monthly</dt>
        <dd className="font-semibold">
          <PriceText figure={plan.monthly} />
        </dd>
      </div>
      <div>
        <dt className="text-[11px] text-grey-700">Annual</dt>
        <dd className="font-semibold">
          <PriceText figure={plan.annual} />
        </dd>
      </div>
      <div className="col-span-2">
        <dt className="text-[11px] text-grey-700">Seats</dt>
        <dd className={plan.seats.set ? "text-grey-900" : "italic text-grey-600"}>{plan.seats.text}</dd>
      </div>
    </dl>
    <div className="flex flex-wrap gap-1">
      {plan.popular ? <Badge tone="blue">Most popular</Badge> : null}
      {plan.salesLed ? <Badge tone="grey" title="The card prints the price and its button reads Talk to sales.">Sold by sales</Badge> : null}
      {plan.trialDays ? <Badge tone="grey">{`${plan.trialDays}-day trial`}</Badge> : null}
      <FaxBadge plan={plan} />
    </div>
    {plan.pricing.shownNote ? <p className="text-[12px] leading-snug text-[#8a4b00]">{plan.pricing.shownNote}</p> : null}
    <p className="text-[11px] text-grey-700">{`Position in the ladder ${plan.tierRank}${plan.sortOrder ? ` · position on the page ${plan.sortOrder}` : ""}`}</p>
  </li>
);

const PricingPageView = ({ plans, onEdit }: { plans: PlanState[]; onEdit: (plan: PlanState) => void }) => {
  const lines = pricingPageLayout(plans);
  const derived = plans.some((plan) => plan.pricing.source === "derived");
  return (
    <div className="flex flex-col gap-5">
      {derived ? (
        <p role="note" className="rounded-lg border border-orange/40 bg-orange/10 px-3 py-2 text-[13px] text-grey-900">
          {PRICING_DERIVED_NOTE}
        </p>
      ) : null}
      {lines.map(({ line, shown, notShown, clashes }) => (
        <section key={line.key} aria-label={line.label} className="rounded-xl border border-grey-300 bg-grey-100 p-3">
          <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            {/* The stylesheet sizes every heading itself; a size here has to be
                marked important to be the one that is used. */}
            <h2 className="text-[15px]! font-semibold text-secondary">{line.label}</h2>
            <p className="text-[12px] text-grey-700">{`${shown.length} on the page · ${notShown.length} not shown`}</p>
          </header>
          {line.publicNote ? (
            <p role="note" className="mt-2 rounded-lg border border-orange/40 bg-orange/10 px-3 py-2 text-[13px] text-grey-900">
              {line.publicNote}
            </p>
          ) : null}
          {clashes.map((clash) => (
            <p key={clash} role="alert" className="mt-2 rounded-lg border border-red/30 bg-red/5 px-3 py-2 text-[13px] text-red">
              {clash}
            </p>
          ))}

          {shown.length ? (
            <ol className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {shown.map((plan, index) => (
                <Card key={plan.uuid} plan={plan} place={index + 1} onEdit={onEdit} />
              ))}
            </ol>
          ) : (
            <p className="mt-3 rounded-lg border border-dashed border-grey-400 bg-white px-3 py-4 text-center text-[13px] text-grey-700">No plan on this line is on the pricing page.</p>
          )}

          {notShown.length ? (
            <div className="mt-3">
              <h3 className="text-[12px]! font-semibold uppercase tracking-wide text-grey-700">Not on the page</h3>
              <ul className="mt-1 flex flex-col divide-y divide-grey-300 rounded-lg border border-grey-300 bg-white">
                {notShown.map((plan) => (
                  <li key={plan.uuid} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
                    <span className="min-w-0 break-words text-sm font-medium text-grey-900">{plan.title}</span>
                    <span className="flex flex-wrap items-center gap-1">
                      <StatusBadge plan={plan} />
                      <PricingBadge plan={plan} />
                      {plan.isDefault ? null : (
                        <button type="button" onClick={() => onEdit(plan)} className="rounded-md px-2 py-0.5 text-[12px] font-semibold text-primary hover:bg-primary/10" aria-label={`Edit ${plan.name}`}>
                          Edit
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
};

export default PricingPageView;
