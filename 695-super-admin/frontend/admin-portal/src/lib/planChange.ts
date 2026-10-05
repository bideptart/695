/* What moving a company to another plan does - said before it is done.
 *
 * The back office moves a company with `POST admin/company-ops/plan
 * { uuid, plan_uuid, licenses, reason }`. Every sentence below was read off
 * that route as it runs (default-api, Admin/CompanyOpsController.plan, 2 Oct
 * 2026) and the renewal job, and says only what they do:
 *
 *   - It is immediate. `companies.plan_uuid`, `licenses`, `plan_features` and
 *     `purchase_plan_detail` are written there and then; it is not a request
 *     held for the renewal.
 *   - Nothing is charged and nothing refunded. The end date, the status and
 *     the wallet are not touched.
 *   - The price snapshot the renewal charges is taken at the same moment:
 *     the new plan's price, as it stands that day, for the company's own
 *     billing cycle (CommonHelper.planPricing). The cycle is the company's;
 *     this route cannot change it.
 *   - `company_addons` is not touched: what the company holds, it holds, at
 *     the price on each row. At a renewal an add-on the company's plan
 *     INCLUDES is charged nothing (faxLicence.renewalRows).
 *   - `plan_features` becomes the new plan's own tree. Whether the switches of
 *     the add-ons the company holds are put back on it at once is the one
 *     thing that depends on the server: the plans-and-add-ons wiring
 *     (helpers/planWiringStore.keepHeldSwitches, installed by
 *     apply-numbers-round-3.sh) does it; the route without that wiring leaves
 *     it to the add-ons' next renewal. So the screen says "kept" only when it
 *     can tell the wiring is there (`heldSwitchesKept`), and otherwise says
 *     the weaker thing that is true either way.
 *   - A plan that is not active is refused ("That plan is not active."), as
 *     are seats outside the plan's ceiling, and a move that changes nothing.
 *   - A plan change or cancellation the company itself has waiting
 *     (`request_plans`) is not looked at and not withdrawn.
 *
 * No React and no I/O. Proved by tests/plan-change-test.cjs.
 */

import { cycleOf, priceForCycle, type PlanState } from "./planState";

export interface PlanChangeInput {
  companyName: string;
  /* The plan the company is on, when it is in the plan list. */
  current: PlanState | null;
  /* The plan chosen. */
  chosen: PlanState | null;
  /* The company's seats now, and the seats asked for. */
  currentSeats: number | null;
  seats: number;
  /* The company's billing cycle in months (`companies.plan_duration`). */
  cycleMonths: number | null;
  /* The day the plan ends and renews, as YYYY-MM-DD, when known. */
  renewsOn: string | null;
  /* True only when the server is known to put the held add-ons' switches back
     at once (see heldSwitchesKept). */
  heldSwitchesKept: boolean;
}

export interface PlanChangeEffects {
  /* What stops the change: Save is not offered. */
  blockers: string[];
  /* What the change does, a sentence per thing it touches. */
  lines: { about: string; text: string; tone?: "warning" }[];
  /* The one line of the confirm step. */
  summary: string;
}

/* ---- what is sent, and what comes back when it is refused ---------------------------- */

export interface PlanChangeBody {
  uuid: string;
  plan_uuid: string;
  /* Left out to keep the seats the company has: the server then reads them
     off the company itself. */
  licenses?: number;
  reason: string;
}

/** The body of `POST admin/company-ops/plan`. The plan's id goes in exactly
    as the plan list gave it: it is an opaque key, not a GUID to be checked or
    tidied here (lib/planState.idOf). `seats: null` keeps the company's own. */
export const planChangeBody = (input: { companyUuid: string; plan: Pick<PlanState, "uuid">; seats: number | null; reason: string }): PlanChangeBody => ({
  uuid: input.companyUuid,
  plan_uuid: input.plan.uuid,
  ...(input.seats === null ? {} : { licenses: input.seats }),
  reason: input.reason.trim(),
});

export const REFUSED_WITHOUT_A_REASON = "The server refused this change and gave no reason.";

/** What the server said when it refused, as its own sentence. The plan-change
    control shows it beside the plan, and stays open: a refusal used to be a
    toast that was gone in two seconds. Both of the API's refusal shapes are
    read - `{ message }` and `{ data: { message } }`. */
export const refusalOf = (error: unknown): { status: number | null; message: string } => {
  const response = (error as { response?: { status?: unknown; data?: { message?: unknown; data?: { message?: unknown } } } } | null | undefined)?.response;
  const said = response?.data?.data?.message ?? response?.data?.message;
  return {
    status: typeof response?.status === "number" ? response.status : null,
    message: typeof said === "string" && said.trim() !== "" ? said : REFUSED_WITHOUT_A_REASON,
  };
};

export const DEACTIVATED_REFUSED =
  "This plan is deactivated. The server moves a company only onto an active plan and answers \"That plan is not active.\" - activate the plan first.";
export const NOTHING_TO_CHANGE = "The company is already on this plan with these seats.";
export const SEATS_WHOLE = "Seats must be a whole number, at least 1.";
export const CHOOSE_A_PLAN = "Choose a plan.";

const seatsWord = (seats: number): string => `${seats} seat${seats === 1 ? "" : "s"}`;

/** Whether the plan list proves the server carries the plans-and-add-ons
    wiring. The admin plan list's `addons` (docs/BACK-OFFICE-PLANS.md) is made
    by that wiring's own helper, so a row that carries the field came from a
    server that has it - and that server's plan move keeps the switches of
    held add-ons. A list without the field proves nothing either way. */
export const heldSwitchesKept = (planRows: readonly unknown[]): boolean =>
  planRows.some((row) => row !== null && typeof row === "object" && "addons" in (row as object) && (row as { addons?: unknown }).addons !== undefined);

const ADDONS_HELD =
  "They stay held, at the price each was bought at. From the next renewal one the new plan includes costs nothing; one the new plan does not sell stays held and goes on renewing, and no more of it can be bought.";
const SWITCHES_KEPT = "Kept. The company's features become the new plan's own, and what its held add-ons switched on stays on.";
const SWITCHES_BY_RENEWAL = "The company's features become the new plan's own. A feature that a held add-on had switched on is back on by that add-on's next renewal at the latest.";
const WAITING_NOT_WITHDRAWN = "A plan change or a cancellation the company itself has scheduled for its renewal is not withdrawn by this. Plan Details shows whether one is waiting.";

/** The same, for several companies moved in one go: what holds for each of
    them. The figure each will pay depends on its own cycle and seats, so none
    is printed. */
export const bulkPlanChangeLines = (chosen: PlanState | null, switchesKept: boolean): PlanChangeEffects["lines"] => {
  if (!chosen) return [];
  const price: PlanChangeEffects["lines"][number] =
    chosen.model === "QUOTE"
      ? { about: "Price", tone: "warning", text: "This is a quoted plan: there is no price on it for a renewal to charge." }
      : { about: "Price", text: "From its next renewal each company pays the new plan's price as it stands today, for its own billing cycle and seats. Its billing cycle does not change." };
  return [
    { about: "When", text: "At once, one company after another: each is on the new plan, with its features, as soon as its turn has run. Nothing is held for a renewal." },
    { about: "Now", text: "Nothing is charged and nothing is refunded. Each company's end date, status and wallet stay as they are." },
    price,
    { about: "Add-ons they hold", text: ADDONS_HELD },
    { about: "What they switched on", text: switchesKept ? SWITCHES_KEPT : SWITCHES_BY_RENEWAL },
    { about: "A change one has waiting", text: WAITING_NOT_WITHDRAWN },
  ];
};

export const planChangeEffects = (input: PlanChangeInput): PlanChangeEffects => {
  const { chosen, current, seats, currentSeats } = input;
  const blockers: string[] = [];
  if (!chosen) return { blockers: [CHOOSE_A_PLAN], lines: [], summary: "" };

  if (!chosen.active) blockers.push(DEACTIVATED_REFUSED);
  if (!Number.isInteger(seats) || seats < 1) blockers.push(SEATS_WHOLE);
  else if (chosen.seats.cap !== null && seats > chosen.seats.cap) blockers.push(`This plan holds up to ${chosen.seats.cap} seats.`);
  const samePlan = current !== null && current.uuid === chosen.uuid;
  if (samePlan && currentSeats !== null && currentSeats === seats) blockers.push(NOTHING_TO_CHANGE);

  const lines: PlanChangeEffects["lines"] = [];
  const when = input.renewsOn ? ` on ${input.renewsOn}` : "";

  lines.push({
    about: "When",
    text: samePlan
      ? `At once: the company has ${seatsWord(seats)} as soon as you confirm. It is not held for the renewal.`
      : "At once: the company is on the new plan, with its seats and its features, as soon as you confirm. It is not held for the renewal.",
  });
  if (!samePlan && current && current.line.key !== chosen.line.key) {
    lines.push({ about: "Product line", text: `This moves the company from the ${current.line.label} line to the ${chosen.line.label} line.` });
  }
  lines.push({
    about: "Now",
    text: `Nothing is charged and nothing is refunded. The end date${input.renewsOn ? ` (${input.renewsOn})` : ""}, the status and the wallet stay as they are.`,
  });

  const cycle = cycleOf(input.cycleMonths);
  const price = priceForCycle(chosen.row, input.cycleMonths);
  const unit = chosen.model === "POOL" ? "for the pool" : "a seat";
  if (!cycle) {
    lines.push({
      about: "Price",
      text: `From its next renewal${when} the company pays the new plan's price for its own billing cycle. That cycle is not known here, so the figure cannot be shown.`,
    });
  } else if (price.kind === "price") {
    lines.push({
      about: "Price",
      text: `From its next renewal${when} the company pays the new plan's price as it stands today: ${price.text} ${unit} for ${cycle.per}${chosen.model === "POOL" ? "" : `, for ${seatsWord(seats)}`}. Its billing cycle stays ${cycle.label.toLowerCase()}; this does not change it.`,
    });
  } else if (price.kind === "free") {
    lines.push({ about: "Price", text: `The new plan is free: from its next renewal${when} the company is charged nothing for the plan. Its billing cycle stays ${cycle.label.toLowerCase()}.` });
  } else if (price.kind === "quote") {
    lines.push({
      about: "Price",
      tone: "warning",
      text: `This is a quoted plan: there is no price on it for the renewal${when} to charge. Its billing cycle stays ${cycle.label.toLowerCase()}.`,
    });
  } else {
    lines.push({
      about: "Price",
      tone: "warning",
      text: `The new plan's price for the company's billing cycle (${cycle.label.toLowerCase()}) is not set, so the renewal${when} has no price to charge for it. Set that price on the plan first.`,
    });
  }

  lines.push({ about: "Add-ons it holds", text: ADDONS_HELD });
  lines.push({ about: "What they switched on", text: input.heldSwitchesKept ? SWITCHES_KEPT : SWITCHES_BY_RENEWAL });
  lines.push({ about: "A change it has waiting", text: WAITING_NOT_WITHDRAWN });

  const summary = samePlan
    ? `Give ${input.companyName} ${seatsWord(seats)} on ${chosen.name}, at once?`
    : `Move ${input.companyName} to ${chosen.name} with ${seatsWord(seats)}, at once?`;
  return { blockers, lines, summary };
};
