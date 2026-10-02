/* The badges a plan wears, wherever it is drawn: on the Plans list, in the
 * Pricing page view, in the plan picker. One component, fed by one module
 * (lib/planState), so a plan cannot be "Active" on one screen and something
 * else on another.
 *
 * Every badge says its state in words - colour only repeats it - and the
 * longer explanation is a `title`, so it is there on hover and for a screen
 * reader without widening a narrow drawer.
 */
import { ReactNode } from "react";
import { CANNOT_SEND_FAX, CANNOT_SEND_FAX_WHY, money, type PlanState, type PriceFigure } from "@/lib/planState";

export type Tone = "green" | "grey" | "red" | "amber" | "blue";

const TONES: Record<Tone, string> = {
  green: "bg-green/10 text-green-900",
  grey: "bg-grey-300 text-grey-800",
  red: "bg-red/10 text-red",
  amber: "bg-orange/15 text-[#8a4b00]",
  blue: "bg-primary/10 text-primary-900",
};

export const Badge = ({ tone = "grey", title, children }: { tone?: Tone; title?: string; children: ReactNode }) => (
  <span title={title} className={`inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ${TONES[tone]}`}>
    <span className="truncate">{children}</span>
  </span>
);

export const StatusBadge = ({ plan }: { plan: PlanState }) => <Badge tone={plan.active ? "green" : "red"}>{plan.statusLabel}</Badge>;

/** "On the pricing page", or "Not shown" and why. A plan the server shows
    WITHOUT a price says so too: its card on the page reads "Let's talk". */
export const PricingBadge = ({ plan, withReason = true }: { plan: PlanState; withReason?: boolean }) => {
  const { pricing } = plan;
  const title = [pricing.why ? `Not shown because ${pricing.why}.` : "", pricing.shownNote ?? "", pricing.note ?? "", plan.line.publicNote ?? ""].filter(Boolean).join(" ");
  return (
    <Badge tone={pricing.shown && !pricing.shownNote ? "blue" : "amber"} title={title || undefined}>
      {pricing.label}
      {withReason && pricing.reason ? `: ${pricing.reason}` : ""}
      {pricing.source === "derived" ? " *" : ""}
    </Badge>
  );
};

export const LineBadge = ({ plan }: { plan: PlanState }) => (
  <Badge tone="grey" title={plan.line.publicNote ?? undefined}>
    {plan.line.label}
  </Badge>
);

/** The fax rate card. On the fax add-on's own rows a plan without one cannot
    be sold fax at all, and says so. */
export const FaxBadge = ({ plan, forFaxAddon = false }: { plan: PlanState; forFaxAddon?: boolean }) => {
  if (plan.hasFaxRates) return <Badge tone="grey">{plan.faxLabel}</Badge>;
  if (forFaxAddon) {
    return (
      <Badge tone="red" title={CANNOT_SEND_FAX_WHY}>
        {CANNOT_SEND_FAX}
      </Badge>
    );
  }
  return <Badge tone="amber">{plan.faxLabel}</Badge>;
};

/** Every badge of a plan, on one wrapping line. */
export const PlanBadges = ({ plan, forFaxAddon = false, showLine = false }: { plan: PlanState; forFaxAddon?: boolean; showLine?: boolean }) => (
  <span className="flex flex-wrap items-center gap-1">
    <StatusBadge plan={plan} />
    <PricingBadge plan={plan} />
    {showLine ? <LineBadge plan={plan} /> : null}
    <FaxBadge plan={plan} forFaxAddon={forFaxAddon} />
    {plan.salesLed ? <Badge tone="grey">Sold by sales</Badge> : null}
    {plan.trialDays ? <Badge tone="grey">{`${plan.trialDays}-day trial`}</Badge> : null}
  </span>
);

/** A price, or the words that stand where one would be. */
export const PriceText = ({ figure, unit = "" }: { figure: PriceFigure; unit?: string }) => {
  if (figure.kind === "price") {
    return (
      <span className="whitespace-nowrap tabular-nums text-grey-900">
        {figure.text}
        {figure.list !== null ? <span className="ml-1 text-[11px] text-grey-600 line-through">{money(figure.list)}</span> : null}
        {unit ? <span className="ml-1 text-[11px] font-normal text-grey-600">{unit}</span> : null}
      </span>
    );
  }
  if (figure.kind === "free") return <span className="whitespace-nowrap text-grey-900">{figure.text}</span>;
  return <span className="whitespace-nowrap italic text-grey-600">{figure.text}</span>;
};

/** "Monthly $18.00 · Annual $216.00", for a row that has no columns. */
export const PlanPrices = ({ plan }: { plan: PlanState }) => (
  <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[12px] text-grey-700">
    <span>
      Monthly <PriceText figure={plan.monthly} />
    </span>
    <span>
      Annual <PriceText figure={plan.annual} />
    </span>
  </span>
);

export const DERIVED_FOOTNOTE = "* worked out here from the plan's own status and its \"Show on the pricing page\" setting; the server did not say.";
