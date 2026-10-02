/* The plan picker: every plan, grouped by product line, each with the badges
 * and prices the Plans list shows.
 *
 * It is used two ways, and is one component so the two cannot drift:
 *
 *   to CHOOSE ONE plan (a company's plan change): each plan is a radio button,
 *   so the keyboard works the way a keyboard user expects - Tab into the
 *   group, arrows to move, Space to choose;
 *
 *   as a TABLE of plans with a control on every row (the Add-ons form: Add-on
 *   / Included / Not sold per plan), with a control per product line and one
 *   for everything listed.
 *
 * A DEACTIVATED PLAN IS NEVER CHOSEN BY ACCIDENT. Deactivated plans are left
 * out until "Show deactivated plans" is ticked, and are marked when shown. A
 * caller can name plans that must be listed whatever the tick says - the one
 * already chosen, or a plan that already has a setting - because hiding
 * something that is in force is worse than showing a retired plan.
 *
 * It lays itself out by ITS OWN width (container queries), not the window's:
 * the same picker sits in a drawer that is a third of a wide screen and in a
 * page that is all of a narrow one.
 *
 * Plan names, tiers and reasons are the server's text and are rendered as
 * text.
 */
import { ReactNode, useId, useMemo, useState } from "react";
import { groupByLine, matchesSearch, type PlanLine, type PlanState } from "@/lib/planState";
import { DERIVED_FOOTNOTE, PlanBadges, PlanPrices } from "./PlanBadges";
import { listStateFor } from "../ListState";

export interface PlanPickerProps {
  plans: PlanState[];
  status: "ready" | "loading" | "failed";
  error?: unknown;
  onRetry?: () => void;

  /* Choosing one. */
  value?: string | null;
  onChange?: (plan: PlanState) => void;

  /* A table: what stands on each row, on each product line's heading, and
     above everything listed. Each is given the plans it would act on - the
     ones listed, not the ones filtered out. */
  rowControl?: (plan: PlanState) => ReactNode;
  rowNote?: (plan: PlanState) => ReactNode;
  groupControl?: (line: PlanLine, listed: PlanState[]) => ReactNode;
  tableControl?: (listed: PlanState[]) => ReactNode;

  /* The plan the company is on now: marked, and listed whatever the filters. */
  currentUuid?: string | null;
  /* On the fax add-on's rows, a plan with no fax rate card "cannot send fax". */
  forFaxAddon?: boolean;
  /* Whether deactivated plans start listed. A table of every plan starts with
     them; choosing one plan starts without. */
  showDeactivatedAtFirst?: boolean;
  /* Plans listed whatever "Show deactivated plans" says. */
  alwaysList?: (plan: PlanState) => boolean;
  /* The words for what is being picked, for the screen reader. */
  label: string;
  /* Classes for the scrolling list: a height when it must not grow. */
  listClass?: string;
}

const PlanPicker = ({
  plans,
  status,
  error = null,
  onRetry,
  value = null,
  onChange,
  rowControl,
  rowNote,
  groupControl,
  tableControl,
  currentUuid = null,
  forFaxAddon = false,
  showDeactivatedAtFirst = false,
  alwaysList,
  label,
  listClass = "",
}: PlanPickerProps) => {
  const id = useId();
  const [search, setSearch] = useState("");
  const [showDeactivated, setShowDeactivated] = useState(showDeactivatedAtFirst);
  const choosing = typeof onChange === "function";

  const deactivated = useMemo(() => plans.filter((plan) => !plan.active), [plans]);
  const mustList = (plan: PlanState): boolean => plan.uuid === value || plan.uuid === currentUuid || (alwaysList ? alwaysList(plan) : false);
  const listed = plans.filter((plan) => (plan.active || showDeactivated || mustList(plan)) && (matchesSearch(plan, search) || plan.uuid === value));
  const groups = groupByLine(listed);
  const hiddenDeactivated = showDeactivated ? 0 : deactivated.filter((plan) => !mustList(plan)).length;
  const anyDerived = listed.some((plan) => plan.pricing.source === "derived");

  const state = listStateFor({
    what: "plans",
    isLoading: status === "loading",
    error: status === "failed" ? (error ?? new Error("")) : null,
    isEmpty: status === "ready" && plans.length === 0,
    onRetry,
    empty: { title: "There are no plans yet.", detail: "Add one on the Plans page." },
    compact: true,
  });

  return (
    <div className="@container flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex min-w-[10rem] flex-1 flex-col gap-1">
          <span className="sr-only">{`Find a plan by name, rung or product line`}</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a plan"
            disabled={status !== "ready"}
            className="w-full rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-sm text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none disabled:bg-grey-300"
          />
        </label>
        <label className={`flex items-center gap-2 text-[13px] ${deactivated.length ? "cursor-pointer text-grey-900" : "text-grey-600"}`}>
          <input
            type="checkbox"
            className="h-4 w-4 shrink-0 rounded border-grey-400 accent-primary"
            checked={showDeactivated}
            disabled={status !== "ready" || deactivated.length === 0}
            onChange={(event) => setShowDeactivated(event.target.checked)}
          />
          <span>{deactivated.length ? `Show deactivated plans (${deactivated.length})` : "No deactivated plans"}</span>
        </label>
      </div>

      {state ? (
        <div className="rounded-lg border border-grey-300 bg-white">{state}</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <p aria-live="polite" className="text-[12px] text-grey-700">
              {`${listed.length} of ${plans.length} plan${plans.length === 1 ? "" : "s"} listed`}
              {hiddenDeactivated ? ` · ${hiddenDeactivated} deactivated not listed` : ""}
            </p>
            {tableControl && listed.length ? tableControl(listed) : null}
          </div>

          <div
            role={choosing ? "radiogroup" : "group"}
            aria-label={label}
            className={`relative flex min-w-0 flex-col gap-3 rounded-lg border border-grey-300 bg-white p-2 ${listClass}`}
          >
            {groups.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-grey-700">
                No plan matches{search.trim() ? ` "${search.trim()}"` : ""}.{hiddenDeactivated ? " Deactivated plans are not listed." : ""}
              </p>
            ) : null}
            {groups.map((group) => (
              <section key={group.line.key} aria-label={group.line.label} className="min-w-0">
                <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-md bg-grey-100 px-2 py-1.5">
                  <div className="min-w-0">
                    {/* The stylesheet sizes every h4 itself; the size here has to
                        be marked important to be the one that is used. */}
                    <h4 className="text-[13px]! font-semibold text-secondary">
                      {group.line.label}
                      <span className="ml-1.5 font-normal text-grey-700">{`${group.plans.length} plan${group.plans.length === 1 ? "" : "s"}`}</span>
                    </h4>
                    {group.line.publicNote ? <p className="text-[11px] leading-snug text-grey-700">{group.line.publicNote}</p> : null}
                  </div>
                  {groupControl ? groupControl(group.line, group.plans) : null}
                </header>
                <ul className="mt-1 flex flex-col">
                  {group.plans.map((plan) => {
                    const chosen = choosing && plan.uuid === value;
                    const body = (
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                          <span className="min-w-0 break-words text-sm font-semibold text-grey-900">{plan.title}</span>
                          {plan.uuid === currentUuid ? <span className="text-[11px] font-semibold uppercase tracking-wide text-primary-900">Current plan</span> : null}
                        </span>
                        <PlanBadges plan={plan} forFaxAddon={forFaxAddon} />
                        <PlanPrices plan={plan} />
                      </span>
                    );
                    return (
                      <li key={plan.uuid} className={`border-b border-grey-300 last:border-b-0 ${plan.active ? "" : "bg-red/5"}`}>
                        {choosing ? (
                          <label className={`flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-2 hover:bg-primary/5 ${chosen ? "bg-primary/10" : ""}`}>
                            <input
                              type="radio"
                              name={`plan-picker-${id}`}
                              className="mt-1 h-4 w-4 shrink-0 accent-primary"
                              checked={chosen}
                              onChange={() => onChange(plan)}
                            />
                            {body}
                          </label>
                        ) : (
                          <div className="flex min-w-0 flex-col gap-2 px-2 py-2 @xl:flex-row @xl:items-start @xl:justify-between @xl:gap-4">
                            {body}
                            {rowControl ? <div className="min-w-0 shrink-0 @xl:max-w-[60%]">{rowControl(plan)}</div> : null}
                          </div>
                        )}
                        {rowNote ? rowNote(plan) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
          {anyDerived ? <p className="text-[11px] leading-snug text-grey-700">{DERIVED_FOOTNOTE}</p> : null}
        </>
      )}
    </div>
  );
};

export default PlanPicker;
