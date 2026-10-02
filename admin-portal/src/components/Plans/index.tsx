/* Plans.
 *
 * Two views of the same plans:
 *
 *   ALL PLANS - a row per plan that says, at a glance, whether it is Active or
 *   Deactivated, whether it is on the pricing page and why not, its product
 *   line, what it costs by the month and by the year, its seats, whether it
 *   has a fax rate card - and, when the server sends them, how many companies
 *   are on it and how it sells each add-on. Filters for each of those.
 *
 *   PRICING PAGE - the plans the public page shows, laid out as it orders
 *   them, a product line at a time, with the hidden and deactivated ones
 *   listed underneath as such (PricingPageView).
 *
 * Every plan is read once (usePlans) and the filters work on what was read, so
 * a filter answers at once and the two views cannot disagree.
 *
 * ACTIVATE AND DEACTIVATE SAY WHAT THEY WILL DO FIRST - to the pricing page
 * (at once) and to the companies already on the plan (nothing: they keep it
 * and renew on it). A plan with companies on it is not offered for deletion
 * at all. The words are lib/planState's, and are tested there.
 *
 * What the screen says about a plan it gets from lib/planState, the same
 * module the plan picker uses. Plan names and every other piece of server
 * text are rendered as text.
 */
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import {
  deleteNotice,
  filtersAreSet,
  matchesFilters,
  NO_FILTERS,
  PRODUCT_LINES,
  rowActionsFor,
  statusChangeNotice,
  totalsOf,
  byPricingOrder,
  type PlanFilters,
  type PlanRowAction,
  type PlanState,
} from "@/lib/planState";
import PlanPricesTable from "./PlanPricesTable";
import PricingPageView from "./PricingPageView";
import { PLAN_STATUS } from "./constant";
import { useAllPlans } from "../PlanPicker/usePlans";
import RowMenu from "../PlanPicker/RowMenu";
import { DERIVED_FOOTNOTE, FaxBadge, PlanBadges, PriceText, PricingBadge, StatusBadge } from "../PlanPicker/PlanBadges";
import { AddPlanDrawer, deletePlan, Dialog, FeaturesForAccess, FeatureWithTrialTab, messageOf, SideDrawer, updatePlanStatus } from "../PlanPicker/typed";
import { listStateFor } from "../ListState";

/* Wide enough for the form on a desktop, never wider than the window. The
   form opens ABOVE the navigation, over a backdrop (`header: true`, as the
   company Manage drawer does): opened under it, at 1024 to 1400 pixels wide
   the navigation lay on top of the form's left edge and the controls there
   could not be clicked. */
export const PLAN_DRAWER_WIDTH = "min(calc(100vw - 1rem), 72rem)";
const SIDE_DRAWER_WIDTH = "min(calc(100vw - 1rem), 52rem)";

type View = "all" | "pricing";

const FilterSelect = ({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) => (
  <label className="flex min-w-[8.5rem] flex-1 flex-col gap-1 sm:flex-none">
    <span className="text-[11px] font-semibold uppercase tracking-wide text-grey-700">{label}</span>
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="w-full rounded-lg border border-grey-400 bg-white px-2 py-1.5 text-sm text-grey-900 focus:border-primary focus:outline-none"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  </label>
);

const Plans = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { plans, status, error, isFetching, refetch } = useAllPlans();

  const [view, setView] = useState<View>("all");
  const [filters, setFilters] = useState<PlanFilters>(NO_FILTERS);
  const [statusChange, setStatusChange] = useState<{ plan: PlanState; to: "A" | "D" } | null>(null);
  const [deleting, setDeleting] = useState<PlanState | null>(null);
  const [prices, setPrices] = useState<PlanState | null>(null);
  const [features, setFeatures] = useState<PlanState | null>(null);
  const [roles, setRoles] = useState<PlanState | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["planList"] });

  const statusMutation = useMutation({
    mutationFn: updatePlanStatus,
    onSuccess: (answer) => {
      refresh();
      showSuccessToast(messageOf(answer) || "Plan updated");
      setStatusChange(null);
    },
  });
  const deleteMutation = useMutation({
    mutationFn: deletePlan,
    onSuccess: () => {
      refresh();
      showSuccessToast("Plan deleted");
      setDeleting(null);
    },
  });

  const totals = useMemo(() => totalsOf(plans), [plans]);
  const listed = useMemo(() => plans.filter((plan) => matchesFilters(plan, filters)).sort(byPricingOrder), [plans, filters]);
  /* The two columns that only a server with the additions can fill are left
     out when no row carries them: the list says less, it does not guess. */
  const showCompanies = plans.some((plan) => plan.companies.sent);
  const showAddons = plans.some((plan) => plan.addons.status !== "absent");
  const anyDerived = plans.some((plan) => plan.pricing.source === "derived");

  const openForm = (plan: PlanState | null) => {
    dispatch(
      setOpenDrawer({
        content: <AddPlanDrawer drawerConfig={{ title: plan ? "Update plan" : "Add plan", width: PLAN_DRAWER_WIDTH }} initialData={plan ? plan.row : null} />,
        header: true,
      }),
    );
  };

  const act = (plan: PlanState, kind: PlanRowAction) => {
    if (kind === "edit") openForm(plan);
    else if (kind === "prices") setPrices(plan);
    else if (kind === "features") setFeatures(plan);
    else if (kind === "roles") setRoles(plan);
    else if (kind === "activate") setStatusChange({ plan, to: "A" });
    else if (kind === "deactivate") setStatusChange({ plan, to: "D" });
    else if (kind === "delete") setDeleting(plan);
  };

  const menuFor = (plan: PlanState) =>
    rowActionsFor(plan).map((action) => ({
      key: action.kind,
      name: action.name,
      danger: action.kind === "delete" || action.kind === "deactivate",
      onSelect: () => act(plan, action.kind),
    }));

  const set = (patch: Partial<PlanFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const notice = statusChange ? statusChangeNotice(statusChange.plan, statusChange.to) : null;
  const removal = deleting ? deleteNotice(deleting) : null;

  const state = listStateFor({
    what: "plans",
    isLoading: status === "loading",
    error: status === "failed" ? (error ?? new Error("")) : null,
    isEmpty: status === "ready" && plans.length === 0,
    onRetry: refetch,
    empty: { title: "There are no plans yet.", detail: "Add the first one with Add plan." },
  });

  const columns = 6 + (showCompanies ? 1 : 0) + (showAddons ? 1 : 0);

  return (
    <>
      <section className="flex h-full w-full min-w-0 flex-col overflow-y-auto bg-white">
        <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-4 pt-4 sm:px-5">
          <p className="min-w-[16rem] max-w-[70ch] flex-1 text-[13px] text-grey-700">
            Every price, seat ceiling and allowance here is what companies are sold and what the pricing page prints.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={refetch}
              disabled={isFetching}
              className="rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-sm font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-wait disabled:opacity-60"
            >
              {isFetching ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={() => openForm(null)} className="rounded-lg border border-primary bg-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary/90">
              Add plan
            </button>
          </div>
        </header>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 sm:px-5">
          <div role="tablist" aria-label="Plans view" className="flex gap-1 rounded-lg bg-grey-300 p-1">
            {(
              [
                ["all", "All plans"],
                ["pricing", "Pricing page"],
              ] as [View, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={`rounded-md px-3 py-1.5 text-sm font-semibold ${view === key ? "bg-white text-secondary shadow-sm" : "text-grey-800 hover:text-secondary"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {status === "ready" ? (
            <p className="text-[13px] text-grey-800">
              <span className="font-semibold text-secondary">{totals.all}</span> plan{totals.all === 1 ? "" : "s"} · <span className="font-semibold text-secondary">{totals.active}</span> active ·{" "}
              <span className="font-semibold text-secondary">{totals.deactivated}</span> deactivated · <span className="font-semibold text-secondary">{totals.shown}</span> on the pricing page
              {anyDerived ? " *" : ""}
            </p>
          ) : null}
        </div>

        {view === "all" ? (
          <>
            <div className="flex shrink-0 flex-wrap items-end gap-x-3 gap-y-2 px-4 pt-3 sm:px-5">
              <label className="flex min-w-[12rem] flex-[2] flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-grey-700">Find</span>
                <input
                  type="search"
                  value={filters.search}
                  onChange={(event) => set({ search: event.target.value })}
                  placeholder="Plan name, rung or product line"
                  className="w-full rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-sm text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none"
                />
              </label>
              <FilterSelect
                label="Status"
                value={filters.status}
                onChange={(value) => set({ status: value as PlanFilters["status"] })}
                options={[
                  { value: "all", label: "Any status" },
                  { value: "active", label: "Active" },
                  { value: "deactivated", label: "Deactivated" },
                ]}
              />
              <FilterSelect
                label="Pricing page"
                value={filters.pricing}
                onChange={(value) => set({ pricing: value as PlanFilters["pricing"] })}
                options={[
                  { value: "all", label: "Shown or not" },
                  { value: "shown", label: "On the pricing page" },
                  { value: "not-shown", label: "Not shown" },
                ]}
              />
              <FilterSelect
                label="Product line"
                value={filters.line}
                onChange={(value) => set({ line: value })}
                options={[{ value: "all", label: "Every line" }, ...PRODUCT_LINES.map((line) => ({ value: line.key, label: line.label }))]}
              />
              <FilterSelect
                label="Fax rate card"
                value={filters.fax}
                onChange={(value) => set({ fax: value as PlanFilters["fax"] })}
                options={[
                  { value: "all", label: "With or without" },
                  { value: "with", label: "Has one" },
                  { value: "without", label: "Has none" },
                ]}
              />
              {filtersAreSet(filters) ? (
                <button type="button" onClick={() => setFilters(NO_FILTERS)} className="rounded-lg px-2 py-1.5 text-sm font-semibold text-primary hover:bg-primary/10">
                  Clear filters
                </button>
              ) : null}
            </div>

            {/* The list scrolls inside this box, never the page. It lays itself
                out by the box's own width: a table when there is room for its
                columns, a card per plan when there is not. (The stylesheet sets
                every table cell not to wrap; these cells are told to.) The table
                appears only once the box is as wide as the table needs, so it
                does not scroll sideways; and should it ever have to (a longer
                word than these were measured with), the plan's name and the
                Actions button stay in place at its two edges. */}
            <div className="@container relative mx-4 mt-3 mb-1 min-h-[16rem] flex-1 overflow-auto rounded-lg border border-grey-300 sm:mx-5">
              {state ?? (
                <>
                  <ul className="flex flex-col divide-y divide-grey-300 @4xl:hidden" aria-label="Plans, in the pricing page's order">
                    {listed.length === 0 ? <li className="px-3 py-10 text-center text-sm text-grey-700">No plan matches these filters.</li> : null}
                    {listed.map((plan) => (
                      <li key={plan.uuid} className={`flex flex-col gap-2 px-3 py-3 ${plan.active ? "" : "bg-red/5"}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => navigate(`/company-plan-details/${plan.uuid}`, { state: { planData: plan.row } })}
                              className="block max-w-full break-words text-left text-sm font-semibold text-primary hover:underline"
                            >
                              {plan.name}
                            </button>
                            <p className="text-[12px] text-grey-700">{[plan.line.label, plan.tier, plan.modelLabel, plan.isDefault ? "Default plan" : ""].filter(Boolean).join(" · ")}</p>
                          </div>
                          <RowMenu label={`Actions for ${plan.name}`} actions={menuFor(plan)} />
                        </div>
                        <PlanBadges plan={plan} />
                        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[13px] @md:grid-cols-3">
                          <div>
                            <dt className="text-[11px] text-grey-700">Monthly</dt>
                            <dd>
                              <PriceText figure={plan.monthly} />
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-grey-700">Annual</dt>
                            <dd>
                              <PriceText figure={plan.annual} />
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-grey-700">Seats</dt>
                            <dd className={plan.seats.set ? "text-grey-900" : "italic text-grey-600"}>{plan.seats.text}</dd>
                          </div>
                          {showCompanies ? (
                            <div>
                              <dt className="text-[11px] text-grey-700">Companies on it</dt>
                              <dd className={plan.companies.sent && plan.companies.total !== null ? "text-grey-900" : "italic text-grey-600"}>{plan.companies.sent ? plan.companies.text : "not sent"}</dd>
                            </div>
                          ) : null}
                          {showAddons ? (
                            <div className="col-span-2">
                              <dt className="text-[11px] text-grey-700">Add-ons</dt>
                              <dd className={plan.addons.status === "sent" ? "text-grey-900" : "italic text-grey-600"}>{plan.addons.status === "absent" ? "not sent" : plan.addons.text}</dd>
                            </div>
                          ) : null}
                        </dl>
                        {plan.pricing.shownNote ? <p className="text-[11px] leading-snug text-grey-700">{plan.pricing.shownNote}</p> : null}
                        {plan.pricing.shown && plan.line.publicNote ? <p className="text-[11px] leading-snug text-grey-700">{plan.line.publicNote}</p> : null}
                      </li>
                    ))}
                  </ul>
                <table className="hidden w-full min-w-[56rem] border-collapse text-sm @4xl:table [&_td]:whitespace-normal! [&_th]:whitespace-normal!">
                  <caption className="sr-only">Plans, in the pricing page's order</caption>
                  <thead className="sticky top-0 z-10 bg-grey-100 text-left text-[12px] text-grey-800">
                    <tr>
                      <th scope="col" className="sticky left-0 z-[1] bg-grey-100 px-2 py-2 font-semibold">Plan</th>
                      <th scope="col" className="px-2 py-2 font-semibold">Status, pricing page, fax</th>
                      <th scope="col" className="px-2 py-2 font-semibold">Product line</th>
                      <th scope="col" className="px-2 py-2 font-semibold">Price</th>
                      <th scope="col" className="px-2 py-2 font-semibold">Seats</th>
                      {showCompanies ? <th scope="col" className="px-2 py-2 font-semibold">Companies on it</th> : null}
                      {showAddons ? <th scope="col" className="px-2 py-2 font-semibold">Add-ons</th> : null}
                      <th scope="col" className="sticky right-0 z-[1] bg-grey-100 px-2 py-2 text-right font-semibold">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {listed.length === 0 ? (
                      <tr>
                        <td colSpan={columns} className="px-3 py-10 text-center text-sm text-grey-700">
                          No plan matches these filters.
                        </td>
                      </tr>
                    ) : null}
                    {listed.map((plan) => (
                      <tr key={plan.uuid} className={`border-t border-grey-300 align-top ${plan.active ? "" : "bg-red/5"}`}>
                        <th scope="row" className={`sticky left-0 z-[1] w-[20%] min-w-[10rem] px-2 py-2 text-left font-normal ${plan.active ? "bg-white" : "bg-[#fdf3f2]"}`}>
                          <button
                            type="button"
                            onClick={() => navigate(`/company-plan-details/${plan.uuid}`, { state: { planData: plan.row } })}
                            className="block max-w-full whitespace-normal break-words text-left font-semibold text-primary hover:underline"
                            title="Open this plan's details"
                          >
                            {plan.name}
                          </button>
                          <span className="mt-0.5 flex flex-wrap gap-1 text-[12px] text-grey-700">
                            {plan.tier ? <span>{plan.tier}</span> : null}
                            <span>· {plan.modelLabel}</span>
                            {plan.isDefault ? <span>· Default plan</span> : null}
                            {plan.trialDays ? <span>· {plan.trialDays}-day trial</span> : null}
                            {plan.salesLed ? <span>· Sold by sales</span> : null}
                          </span>
                        </th>
                        <td className="px-2 py-2">
                          <span className="flex flex-col items-start gap-1">
                            <StatusBadge plan={plan} />
                            <PricingBadge plan={plan} />
                            <FaxBadge plan={plan} />
                          </span>
                          {plan.pricing.shownNote ? <span className="mt-1 block max-w-[14rem] text-[11px] leading-snug text-grey-700">{plan.pricing.shownNote}</span> : null}
                          {plan.pricing.shown && plan.line.publicNote ? <span className="mt-1 block max-w-[14rem] text-[11px] leading-snug text-grey-700">{plan.line.publicNote}</span> : null}
                        </td>
                        <td className="px-2 py-2 text-grey-900">{plan.line.label}</td>
                        <td className="px-2 py-2">
                          <span className="flex flex-col gap-0.5">
                            <span className="flex items-baseline gap-1.5">
                              <span className="text-[11px] text-grey-700">Monthly</span>
                              <PriceText figure={plan.monthly} />
                            </span>
                            <span className="flex flex-wrap items-baseline gap-x-1.5">
                              <span className="text-[11px] text-grey-700">Annual</span>
                              <PriceText figure={plan.annual} />
                            </span>
                          </span>
                        </td>
                        <td className="px-2 py-2">{plan.seats.set ? <span className="text-grey-900">{plan.seats.text}</span> : <span className="italic text-grey-600">{plan.seats.text}</span>}</td>
                        {showCompanies ? (
                          <td className="px-2 py-2">
                            {plan.companies.sent ? (
                              plan.companies.total === null ? (
                                <span className="italic text-grey-600">{plan.companies.text}</span>
                              ) : (
                                <span className="text-grey-900">{plan.companies.text}</span>
                              )
                            ) : (
                              <span className="italic text-grey-600">not sent</span>
                            )}
                          </td>
                        ) : null}
                        {showAddons ? (
                          <td className="min-w-[9rem] px-2 py-2 text-[13px]">
                            {plan.addons.status === "sent" ? (
                              <span className="text-grey-900">{plan.addons.text}</span>
                            ) : (
                              <span className="italic text-grey-600">{plan.addons.status === "unread" ? plan.addons.text : "not sent"}</span>
                            )}
                          </td>
                        ) : null}
                        <td className={`sticky right-0 z-[1] px-2 py-2 text-right ${plan.active ? "bg-white" : "bg-[#fdf3f2]"}`}>
                          <RowMenu label={`Actions for ${plan.name}`} actions={menuFor(plan)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </>
              )}
            </div>
            <div className="shrink-0 px-4 pb-3 text-[12px] text-grey-700 sm:px-5">
              {status === "ready" ? <p>{`${listed.length} of ${plans.length} listed, in the pricing page's order.`}</p> : null}
              {anyDerived ? <p>{DERIVED_FOOTNOTE}</p> : null}
              {status === "ready" && !showCompanies ? <p>How many companies are on each plan, and how each plan sells each add-on, are not shown: this server does not send them yet.</p> : null}
            </div>
          </>
        ) : (
          <div className="mx-4 mt-3 mb-3 min-h-[16rem] flex-1 overflow-y-auto sm:mx-5">{state ?? <PricingPageView plans={plans} onEdit={(plan) => openForm(plan)} />}</div>
        )}
      </section>

      <Dialog
        show={!!notice}
        title={notice?.title}
        mainClass="w-full max-w-xl"
        onClose={() => setStatusChange(null)}
        onSubmit={() => statusChange && statusMutation.mutate({ id: statusChange.plan.uuid, status: statusChange.to === "A" ? PLAN_STATUS.ACTIVE : PLAN_STATUS.DEACTIVE })}
        onSubmitText={statusMutation.isPending ? "Saving…" : notice?.confirm}
        isSubmitDisabled={statusMutation.isPending}
      >
        <dl className="flex flex-col gap-3">
          {notice?.lines.map((line) => (
            <div key={line.about}>
              <dt className="text-[12px] font-semibold uppercase tracking-wide text-grey-700">{line.about}</dt>
              <dd className="text-sm text-grey-900">{line.text}</dd>
            </div>
          ))}
        </dl>
      </Dialog>

      <Dialog
        show={!!removal}
        title={removal?.title}
        mainClass="w-full max-w-xl"
        onClose={() => setDeleting(null)}
        onCloseText={removal?.allowed ? "Cancel" : "Close"}
        hideSubmit={!removal?.allowed}
        onSubmit={() => deleting && deleteMutation.mutate(deleting.uuid)}
        onSubmitText={deleteMutation.isPending ? "Deleting…" : "Delete plan"}
        isSubmitDisabled={deleteMutation.isPending}
      >
        <div className="flex flex-col gap-2">
          {removal?.lines.map((line) => (
            <p key={line} className="text-sm text-grey-900">
              {line}
            </p>
          ))}
        </div>
      </Dialog>

      <Dialog show={!!prices} title={prices ? `Prices of ${prices.name}` : ""} mainClass="w-full max-w-xl" hideSubmit onCloseText="Close" onClose={() => setPrices(null)}>
        {prices ? <PlanPricesTable plan={prices} /> : null}
      </Dialog>

      {features ? (
        <SideDrawer
          isOpenProp
          isHeaderProp
          contentProp={<FeatureWithTrialTab isInputViewOnly payloadProp={features.row.features} initialData={features.row} />}
          drawerConfigProp={{ title: `Features of ${features.name}`, width: SIDE_DRAWER_WIDTH }}
          onClose={() => setFeatures(null)}
        />
      ) : null}
      {roles ? (
        <SideDrawer
          isOpenProp
          isHeaderProp
          contentProp={<FeaturesForAccess initialData={roles.row} setShowFeatures={() => setRoles(null)} />}
          drawerConfigProp={{ title: `Role access for ${roles.name}`, width: SIDE_DRAWER_WIDTH }}
          onClose={() => setRoles(null)}
        />
      ) : null}
    </>
  );
};

export default Plans;
