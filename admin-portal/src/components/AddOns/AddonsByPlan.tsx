/* Add-ons by plan: one grid - every plan down the side, every add-on across
 * the top - that shows, and sets, how each plan sells each add-on.
 *
 * ROWS are all the plans, grouped by product line, each with its Active /
 * Deactivated and pricing-page badges and, when the server sends it, how many
 * companies are on it. Deactivated and hidden plans are here too, marked.
 * COLUMNS are all the add-ons, each with whether it is on sale and - where
 * the server says so - the warning that it can be bought and does nothing.
 *
 * A CELL says Included / the price it is sold at (the plan's own price, or
 * the add-on's own in a lighter weight when the plan has none) / Not sold -
 * and whether that is a stored "Add-on" setting or no setting at all - and is
 * changed in place with the same control as the add-on form's table.
 *
 * NOTHING IS SENT UNTIL IT IS ASKED FOR, AND ONLY WHAT CHANGED. The grid can
 * be edited only once the plans, the add-ons and their stored settings have
 * all been read for it; Save sends one request per changed cell
 * (useCellSaver, lib/addonGrid) and an unchanged grid sends nothing. A cell
 * the server refuses says the server's sentence and keeps its change; the
 * others are saved.
 *
 * The first column and the header row stay in place while the grid scrolls
 * inside its own box; the page itself never scrolls sideways.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cellKey,
  cellProblem,
  cellValue,
  cellView,
  cellWarning,
  changedCells,
  gridAddons,
  isCellChanged,
  pruneEdits,
  revertCell,
  setCell,
  storedView,
  WHEN_IT_TAKES_EFFECT,
  type Edits,
  type GridAddon,
} from "@/lib/addonGrid";
import { isFaxAddon } from "@/lib/addonState";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { CANNOT_SEND_FAX, CANNOT_SEND_FAX_WHY, givenNumber, groupByLine, matchesSearch, money, PRODUCT_LINES, type PlanState } from "@/lib/planState";
import { useAllPlans } from "../PlanPicker/usePlans";
import OverrideControl from "../PlanPicker/OverrideControl";
import { Badge, PricingBadge, StatusBadge } from "../PlanPicker/PlanBadges";
import { CellOutcome } from "../Plans/PlanAddonsEditor";
import type { CellView } from "@/lib/addonGrid";

/* A cell's state, readable without hovering: the words as a coloured chip
   (Included green, a price blue, Not sold red, the add-on's own price grey)
   and under it whether that is a stored setting or none at all. */
const CHIP: Record<string, string> = {
  included: "bg-[#e7f4ef] text-[#0b6b4c]",
  "not-sold": "bg-[#fbeaea] text-[#9c1f15]",
};
const GridCellWords = ({ view }: { view: CellView }) => (
  /* The chip and what it is stored as, on one line where they fit. */
  <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
    <span
      className={`max-w-full truncate rounded-md px-1.5 py-0.5 text-[12.5px] leading-4 ${
        CHIP[view.kind] ?? (view.light ? "bg-[#f2f5f9] font-normal text-grey-700" : "bg-[#eaf2ff] font-semibold text-[#1f4f9c]")
      } ${CHIP[view.kind] ? "font-semibold" : ""}`}
      title={view.text}
    >
      {view.text}
    </span>
    <span className="text-[11px] leading-4 text-grey-700">{view.setting}</span>
  </span>
);
import { failureKind, ListEmpty, ListFailed, ListLoading, ListRefused } from "../ListState";
import { useAllAddons } from "./useAddons";
import { useCellSaver } from "./useCellSaver";

const AddonsByPlan = () => {
  const plans = useAllPlans();
  const addonsQuery = useAllAddons({ freshOnMount: true });
  const openedAt = useRef(Date.now());
  const fresh = addonsQuery.updatedAt >= openedAt.current && !addonsQuery.isFetching;
  const addons = useMemo(() => gridAddons(addonsQuery.rows), [addonsQuery.rows]);

  const [edits, setEdits] = useState<Edits>({});
  const [summary, setSummary] = useState("");
  const [line, setLine] = useState("all");
  const [activeOnly, setActiveOnly] = useState(false);
  const [withCompaniesOnly, setWithCompaniesOnly] = useState(false);
  const [search, setSearch] = useState("");

  const planByUuid = useMemo(() => new Map(plans.plans.map((plan) => [plan.uuid, plan] as const)), [plans.plans]);
  const nameOfPlan = useCallback((uuid: string) => planByUuid.get(uuid)?.name ?? `a plan that is not in the plan list (${uuid})`, [planByUuid]);
  const saver = useCellSaver(nameOfPlan);

  useEffect(() => {
    setEdits((current) => pruneEdits(addons, current));
  }, [addons]);

  const allPlanUuids = useMemo(() => plans.plans.map((plan) => plan.uuid), [plans.plans]);
  const changed = useMemo(() => changedCells(addons, allPlanUuids, edits), [addons, allPlanUuids, edits]);
  const count = changed.length;
  const problems = changed.filter((cell) => {
    const addon = addons.find((candidate) => candidate.uuid === cell.addonUuid);
    return addon ? cellProblem(addon, cell.planUuid, edits) !== null : false;
  }).length;

  /* Leaving with unsaved cells asks first: closing or reloading the window,
     going to another page of the back office by a link, the browser's Back or
     signing out, or switching tab (lib/leaveGuard says who asks). */
  useLeaveGuard(count ? `${count} add-on setting${count === 1 ? " is" : "s are"} changed and not saved. Leave without saving ${count === 1 ? "it" : "them"}?` : null);

  const companiesKnown = plans.plans.some((plan) => plan.companies.sent);
  const listed = useMemo(
    () =>
      plans.plans.filter((plan) => {
        if (line !== "all" && plan.line.key !== line) return false;
        if (activeOnly && !plan.active) return false;
        if (withCompaniesOnly && companiesKnown && !(plan.companies.total !== null && plan.companies.total > 0)) return false;
        return matchesSearch(plan, search);
      }),
    [plans.plans, line, activeOnly, withCompaniesOnly, companiesKnown, search],
  );
  const groups = useMemo(() => groupByLine(listed), [listed]);
  const listedUuids = useMemo(() => new Set(listed.map((plan) => plan.uuid)), [listed]);
  const changedOutOfView = changed.filter((cell) => !listedUuids.has(cell.planUuid)).length;

  /* ---- nothing can be edited, or sent, until everything has been read ---- */
  if (plans.status === "failed") return failureKind(plans.error) === "refused" ? <ListRefused what="plans" /> : <ListFailed what="The plans" error={plans.error} onRetry={plans.refetch} />;
  if (addonsQuery.status === "failed" || addonsQuery.lastReadFailed) {
    return failureKind(addonsQuery.error) === "refused" ? <ListRefused what="add-ons" /> : <ListFailed what="The add-ons and their per-plan settings" error={addonsQuery.error} onRetry={addonsQuery.refetch} />;
  }
  if (plans.status === "loading" || addonsQuery.status === "loading" || !fresh) return <ListLoading what="every plan, every add-on and their settings" />;
  if (plans.plans.length === 0) return <ListEmpty title="There are no plans yet." detail="Add a plan on the Plans page; it then has a row here." />;
  if (addons.length === 0) return <ListEmpty title="There are no add-ons yet." detail="Add an add-on on the Add-ons tab; it then has a column here." />;

  const set = (addon: GridAddon, planUuid: string, patch: Parameters<typeof setCell>[3]) => {
    saver.clear(cellKey(addon.uuid, planUuid));
    setSummary("");
    setEdits((current) => setCell(addon, planUuid, current, patch));
  };

  const save = async () => {
    setSummary("");
    const outcome = await saver.save(edits, allPlanUuids);
    if (outcome.failed) setSummary(`Nothing was sent: ${outcome.failed}`);
    else setSummary(`${outcome.saved} saved${outcome.refused ? `, ${outcome.refused} refused - ${outcome.refused === 1 ? "that cell says" : "those cells say"} why and ${outcome.refused === 1 ? "keeps its" : "keep their"} change` : ""}.`);
  };

  const companiesWords = (plan: PlanState): string => (plan.companies.sent ? plan.companies.text : "");

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* When a change takes effect: one line, opened when wanted - the grid keeps the room. */}
      <details className="group shrink-0 rounded-lg border border-[#e4e9f1] bg-[#f8fafc] px-3 py-1.5 text-[12px] text-grey-900">
        <summary className="cursor-pointer select-none font-semibold text-grey-800 marker:text-grey-600">When a change takes effect</summary>
        <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
          {WHEN_IT_TAKES_EFFECT.map((sentence) => (
            <li key={sentence}>{sentence}</li>
          ))}
        </ul>
      </details>

      {/* The filters, what is changed and Save: one row where it fits, so the
          grid below keeps the room on a laptop's short window. */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex min-w-[10rem] flex-[2] flex-col">
          <span className="sr-only">Find a plan</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Find a plan: name, rung or product line"
            className="w-full rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-sm text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none"
          />
        </label>
        <label className="flex min-w-[9rem] flex-1 flex-col sm:flex-none">
          <span className="sr-only">Product line</span>
          <select value={line} onChange={(event) => setLine(event.target.value)} className="w-full rounded-lg border border-grey-400 bg-white px-2 py-1.5 text-sm text-grey-900 focus:border-primary focus:outline-none">
            <option value="all">Every line</option>
            {PRODUCT_LINES.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-grey-900">
          <input type="checkbox" className="h-4 w-4 shrink-0 rounded border-grey-400 accent-primary" checked={activeOnly} onChange={(event) => setActiveOnly(event.target.checked)} />
          Active plans only
        </label>
        <label className={`flex items-center gap-2 text-[13px] ${companiesKnown ? "cursor-pointer text-grey-900" : "text-grey-600"}`} title={companiesKnown ? undefined : "This server does not say how many companies are on each plan."}>
          <input
            type="checkbox"
            className="h-4 w-4 shrink-0 rounded border-grey-400 accent-primary"
            checked={withCompaniesOnly && companiesKnown}
            disabled={!companiesKnown}
            onChange={(event) => setWithCompaniesOnly(event.target.checked)}
          />
          {companiesKnown ? "Plans with companies only" : "Plans with companies only (not known on this server)"}
        </label>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-2">
        <p aria-live="polite" className={`min-w-[12rem] max-w-[34rem] text-[13px] ${count ? "font-semibold text-primary-900" : "text-grey-800"}`}>
          {count
            ? `${count} cell${count === 1 ? "" : "s"} changed and not saved${changedOutOfView ? ` (${changedOutOfView} on plans the filters are hiding)` : ""}.`
            : summary || `${listed.length} of ${plans.plans.length} plans by ${addons.length} add-on${addons.length === 1 ? "" : "s"}. Nothing is changed.`}
          {count && summary ? ` ${summary}` : ""}
        </p>
        <div className="flex items-center gap-2">
          {count ? (
            <button
              type="button"
              disabled={saver.isSaving}
              onClick={() => {
                setEdits({});
                saver.clear();
                setSummary("");
              }}
              className="rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-sm font-semibold text-grey-900 hover:bg-grey-100 disabled:opacity-60"
            >
              Discard changes
            </button>
          ) : null}
          <button
            type="button"
            disabled={!count || problems > 0 || saver.isSaving}
            onClick={save}
            className="rounded-lg border border-primary bg-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saver.isSaving ? "Saving…" : count ? `Save ${count} change${count === 1 ? "" : "s"}` : "Save changes"}
          </button>
        </div>
        </div>
      </div>

      {/* The grid scrolls here, both ways, and nowhere else. The header row
          and the first column stay put. (The stylesheet sets every table cell
          not to wrap; these are told to.) */}
      <div className="relative min-h-[16rem] flex-1 overflow-auto rounded-xl border border-[#e4e9f1]">
        <table className="border-separate border-spacing-0 text-sm [&_td]:whitespace-normal! [&_th]:whitespace-normal!">
          <caption className="sr-only">How each plan sells each add-on</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 top-0 z-30 w-[9rem] min-w-[9rem] max-w-[9rem] border-b border-r border-grey-300 bg-grey-100 px-2 py-2 text-left align-bottom text-[12px] font-semibold text-grey-800 sm:w-[15rem] sm:min-w-[15rem] sm:max-w-[15rem] sm:px-3">
                Plan
              </th>
              {addons.map((addon) => (
                <th key={addon.uuid} scope="col" className="sticky top-0 z-20 w-[14rem] min-w-[14rem] border-b border-r border-grey-300 bg-grey-100 px-3 py-2 text-left align-top font-normal last:border-r-0">
                  <span className="block break-words text-[13px] font-semibold text-grey-900">{addon.name}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1">
                    <Badge tone={addon.sale.onSale ? "green" : addon.sale.label === "Deactivated" ? "red" : "amber"} title={addon.sale.why ?? undefined}>
                      {addon.sale.onSale ? "On sale" : `Not on sale: ${addon.sale.label === "Deactivated" ? "deactivated" : "not sold here"}`}
                    </Badge>
                    {addon.effect.warning ? (
                      <Badge tone="red" title={addon.effect.note ?? undefined}>
                        {addon.effect.warning}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="mt-1 block text-[12px] text-grey-700">
                    {addon.price.set ? addon.price.text : <span className="italic">Price not set</span>}
                    {addon.price.fee ? `, ${addon.price.fee}` : ""}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          {listed.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={addons.length + 1} className="px-3 py-10 text-center text-sm text-grey-700">
                  No plan matches these filters.
                </td>
              </tr>
            </tbody>
          ) : null}
          {groups.map((group) => (
            <tbody key={group.line.key}>
              <tr>
                <th scope="colgroup" colSpan={addons.length + 1} className="border-b border-grey-300 bg-grey-300 p-0 text-left">
                  <span className="sticky left-0 inline-block px-2 py-1.5 text-[12px] font-semibold text-secondary sm:px-3">
                    {group.line.label}
                    <span className="ml-1.5 font-normal text-grey-800">{`${group.plans.length} plan${group.plans.length === 1 ? "" : "s"}`}</span>
                  </span>
                </th>
              </tr>
              {group.plans.map((plan) => (
                <tr key={plan.uuid}>
                  <th scope="row" className={`sticky left-0 z-10 w-[9rem] min-w-[9rem] max-w-[9rem] border-b border-r border-grey-300 px-2 py-2 text-left align-top font-normal sm:w-[15rem] sm:min-w-[15rem] sm:max-w-[15rem] sm:px-3 ${plan.active ? "bg-white" : "bg-[#fdf3f2]"}`}>
                    <span className="block break-words text-[13px] font-semibold text-grey-900">{plan.title}</span>
                    <span className="mt-1 flex flex-wrap gap-1">
                      <StatusBadge plan={plan} />
                      <PricingBadge plan={plan} />
                    </span>
                    {companiesWords(plan) ? <span className={`mt-1 block text-[12px] ${plan.companies.total === null ? "italic text-grey-600" : "text-grey-800"}`}>{companiesWords(plan)}</span> : null}
                  </th>
                  {addons.map((addon, column) => {
                    const key = cellKey(addon.uuid, plan.uuid);
                    const value = cellValue(addon, plan.uuid, edits);
                    const isChanged = isCellChanged(addon, plan.uuid, edits);
                    const problem = cellProblem(addon, plan.uuid, edits);
                    const warning = cellWarning(addon, plan.uuid, edits);
                    const cannotFax = isFaxAddon(addon.key) && !plan.hasFaxRates && value.state !== "NOT_AVAILABLE";
                    const own = givenNumber(addon.row.price);
                    const stored = storedView(addon, plan.uuid);
                    return (
                      <td key={addon.uuid} className={`w-[14rem] min-w-[14rem] border-b border-r border-grey-300 px-2.5 py-1.5 align-top last:border-r-0 ${isChanged ? "bg-primary/10" : plan.active ? "" : "bg-red/5"}`}>
                        <span className="flex min-w-0 flex-col gap-1">
                          <GridCellWords view={cellView(addon, plan.uuid, edits)} />
                          <OverrideControl
                            name={`grid-${column}-${plan.uuid}`}
                            label={`How ${plan.name} sells ${addon.name}`}
                            state={value.state}
                            ownPrice={value.ownPrice}
                            onState={(state) => set(addon, plan.uuid, { state })}
                            onOwnPrice={(ownPrice) => set(addon, plan.uuid, { ownPrice })}
                            invalid={!!problem}
                            disabled={saver.isSaving}
                            defaultPrice={addon.price.set && own !== null ? `its own: ${money(own)}` : ""}
                            compact
                          />
                          {isChanged ? (
                            <span className="flex flex-wrap items-center gap-x-2 text-[12px] font-semibold text-primary-900">
                              <span>{`Not saved - stored: ${stored.text} (${stored.setting.toLowerCase()})`}</span>
                              <button type="button" disabled={saver.isSaving} className="rounded px-1 font-semibold text-primary underline" onClick={() => setEdits((current) => revertCell(addon, plan.uuid, current))}>
                                Undo
                              </button>
                            </span>
                          ) : null}
                          {problem ? (
                            <span role="alert" className="text-[12px] text-red">
                              {problem}
                            </span>
                          ) : null}
                          {warning ? <span className="text-[12px] text-[#8a4b00]">{warning}</span> : null}
                          {cannotFax ? (
                            <span className="text-[12px] font-semibold text-red" title={CANNOT_SEND_FAX_WHY}>
                              {CANNOT_SEND_FAX}: no fax rate card
                            </span>
                          ) : null}
                          <CellOutcome result={saver.results[key]} />
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  );
};

export default AddonsByPlan;
