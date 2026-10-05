/* What the Plans list and the Pricing page view say about a plan, beyond
 * lib/planState: where it stands on the pricing page in one line, what a
 * discount or a year saves, and a card's place in plain words.
 *
 * All of it is arithmetic on figures the plan already carries (planState's
 * PriceFigure); nothing is made up, and a figure that is not a price gets no
 * saving.
 *
 * No React and no I/O (tests/plan-words-test.cjs).
 */
import { money, type PlanState, type PriceFigure } from "../../lib/planState";

export type VisibilityTone = "shown" | "warn" | "off";

export interface Visibility {
  /** "On the pricing page", "On the pricing page: no price", "Not shown: hidden". */
  text: string;
  tone: VisibilityTone;
  /** The longer reason, for the tooltip. */
  title: string | null;
}

/** Where the plan stands on the public pricing page, in one line - the words the
    PricingBadge has always used, so every screen says it the same way. */
export const visibilityOf = (plan: PlanState): Visibility => {
  const { pricing } = plan;
  const title = [pricing.why ? `Not shown because ${pricing.why}.` : "", pricing.shownNote ?? "", pricing.note ?? "", plan.line.publicNote ?? ""].filter(Boolean).join(" ") || null;
  const reason = pricing.reason ? `: ${pricing.reason}` : "";
  const derived = pricing.source === "derived" ? " *" : "";
  return {
    text: `${pricing.label}${reason}${derived}`,
    tone: !pricing.shown ? "off" : pricing.shownNote ? "warn" : "shown",
    title,
  };
};

/** What a discount takes off the list price, as a whole percentage; null when there is no discount. */
export const savingOf = (figure: PriceFigure): number | null => {
  if (figure.kind !== "price" || figure.list === null || figure.list <= 0 || figure.amount >= figure.list) return null;
  const percent = Math.round(((figure.list - figure.amount) / figure.list) * 100);
  return percent > 0 ? percent : null;
};

/** A year's price a month at a time ("$13.88"), to set beside the monthly one; null with no yearly price. */
export const perMonthOf = (annual: PriceFigure): string | null => (annual.kind === "price" ? money(Math.round((annual.amount / 12) * 100) / 100) : null);

/** What paying by the year saves against twelve monthly payments, as a percentage; null when it saves nothing or a figure is missing. */
export const yearSavingOf = (monthly: PriceFigure, annual: PriceFigure): number | null => {
  if (monthly.kind !== "price" || annual.kind !== "price" || monthly.amount <= 0) return null;
  const twelve = monthly.amount * 12;
  const percent = Math.round(((twelve - annual.amount) / twelve) * 100);
  return percent > 0 ? percent : null;
};

/** 1st, 2nd, 3rd, 4th ... 11th, 12th, 13th, 21st. */
export const ordinal = (n: number): string => {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** The plan's place on its line's cards, and how the form orders it, in words. */
export const placeWords = (place: number, plan: Pick<PlanState, "tierRank" | "sortOrder">): { card: string; order: string } => ({
  card: `${ordinal(place)} card`,
  order: [plan.tierRank ? `Tier step ${plan.tierRank}` : "", plan.sortOrder ? `page order ${plan.sortOrder}` : ""].filter(Boolean).join(" · "),
});

/** The quiet facts under a plan's name: fax rate card, trial, sold by sales, default. */
export const quietTagsOf = (plan: PlanState): { text: string; warn: boolean; title?: string }[] =>
  [
    { text: plan.faxLabel, warn: !plan.hasFaxRates },
    plan.trialDays ? { text: `${plan.trialDays}-day trial`, warn: false } : null,
    plan.salesLed ? { text: "Sold by sales", warn: false, title: "The card prints the price and its button reads Talk to sales." } : null,
    plan.isDefault ? { text: "Default plan", warn: false } : null,
  ].filter((tag): tag is { text: string; warn: boolean; title?: string } => tag !== null);
