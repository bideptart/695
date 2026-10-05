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
  groupByLine,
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
import { DERIVED_FOOTNOTE } from "../PlanPicker/PlanBadges";
import { AddonsCell, CompaniesCell, EditButton, PriceCell, QuietTags, SeatsCell, StateCell } from "./PlanListParts";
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

/* A filter. Its label is read out and not drawn: the first option says what
   the box filters ("Any status", "Pricing page: shown or not"), so the row of
   filters is one line high and the list below it has the room. */
const FilterSelect = ({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) => (
  <label className="flex min-w-[8.5rem] flex-1 sm:flex-none">
    <span className="sr-only">{label}</span>
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={`w-full rounded-lg border bg-white px-2 py-1.5 text-[13px]! text-grey-900 focus:border-primary focus:outline-none ${value === "all" ? "border-grey-400" : "border-primary"}`}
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
  const groups = useMemo(() => groupByLine(listed), [listed]);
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

  const columns = 5 + (showCompanies ? 1 : 0) + (showAddons ? 1 : 0);
  const canEdit = (plan: PlanState) => rowActionsFor(plan).some((action) => action.kind === "edit");
  const openDetails = (plan: PlanState) => navigate(`/company-plan-details/${plan.uuid}`, { state: { planData: plan.row } });

  return (
    <>
      {/* ONE SCROLLER. From 1024 px the list scrolls in its own box (its
          header row and the plan's name in place) and the page does not;
          below, the plans are cards and the page itself scrolls. */}
      <section className="flex h-full w-full min-w-0 flex-col overflow-y-auto bg-white lg:overflow-hidden" data-testid="plans">
        {/* ONE LINE above the list: the two views, what the screen is, the
            totals and the two buttons. (They were three blocks one under the
            other, and on a laptop the list was left room for four plans.) */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3 sm:px-4">
          <div role="tablist" aria-label="Plans view" className="flex shrink-0 gap-1 rounded-lg bg-grey-300 p-1">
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
                className={`rounded-md px-2.5 py-1 text-[13px]! font-semibold ${view === key ? "bg-white text-secondary shadow-sm" : "text-grey-800 hover:text-secondary"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="hidden min-w-[11rem] flex-1 text-[12px]! leading-4 text-grey-700 xl:block">What companies are sold, and what the pricing page prints.</p>
          {status === "ready" ? (
            <p className="text-[12px]! leading-4 text-grey-800">
              <span className="font-semibold text-secondary">{totals.all}</span> plan{totals.all === 1 ? "" : "s"} · <span className="font-semibold text-secondary">{totals.active}</span> active ·{" "}
              <span className="font-semibold text-secondary">{totals.deactivated}</span> deactivated · <span className="font-semibold text-secondary">{totals.shown}</span> on the pricing page
              {anyDerived ? " *" : ""}
              {view === "all" && filtersAreSet(filters) ? <span className="font-semibold text-secondary">{` · ${listed.length} of ${plans.length} listed`}</span> : null}
            </p>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={refetch}
              disabled={isFetching}
              className="rounded-lg border border-grey-400 bg-white px-2.5 py-1.5 text-[13px]! font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-wait disabled:opacity-60"
            >
              {isFetching ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={() => openForm(null)} className="rounded-lg border border-primary bg-primary px-2.5 py-1.5 text-[13px]! font-semibold text-white hover:bg-primary/90">
              Add plan
            </button>
          </div>
        </header>

        {view === "all" ? (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pt-2 sm:px-4">
              <label className="flex min-w-[10rem] flex-[2]">
                <span className="sr-only">Find</span>
                <input
                  type="search"
                  value={filters.search}
                  onChange={(event) => set({ search: event.target.value })}
                  placeholder="Find: plan name, rung or product line"
                  className="w-full rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-[13px]! text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none"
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
                  { value: "all", label: "Pricing page: any" },
                  { value: "shown", label: "On the pricing page" },
                  { value: "not-shown", label: "Not shown" },
                ]}
              />
              <FilterSelect
                label="Product line"
                value={filters.line}
                onChange={(value) => set({ line: value })}
                options={[{ value: "all", label: "Any product line" }, ...PRODUCT_LINES.map((line) => ({ value: line.key, label: line.label }))]}
              />
              <FilterSelect
                label="Fax rate card"
                value={filters.fax}
                onChange={(value) => set({ fax: value as PlanFilters["fax"] })}
                options={[
                  { value: "all", label: "Fax rate card: any" },
                  { value: "with", label: "Has a fax rate card" },
                  { value: "without", label: "Has no fax rate card" },
                ]}
              />
              {filtersAreSet(filters) ? (
                <button type="button" onClick={() => setFilters(NO_FILTERS)} className="rounded-lg px-2 py-1.5 text-[13px]! font-semibold text-primary hover:bg-primary/10">
                  Clear filters
                </button>
              ) : null}
            </div>

            {/* The list. From 1024 px a table, a product line at a time (the
                line said once, above its plans), that scrolls in its own box
                with its header row in place - and the plan's name and its
                actions held at the two edges should it be wider than the box.
                Below, a card per plan under its line, and the page scrolls. */}
            <div className="relative mx-3 mt-2 mb-3 sm:mx-4 lg:min-h-0 lg:flex-1 lg:overflow-auto lg:rounded-xl lg:border lg:border-[#e4e9f1]">
              {state ?? (
                <>
                  <div className="flex flex-col gap-4 lg:hidden" data-testid="plan-cards">
                    {listed.length === 0 ? <p className="rounded-xl border border-dashed border-grey-400 px-3 py-10 text-center text-sm text-grey-700">No plan matches these filters.</p> : null}
                    {groups.map((group) => (
                      <section key={group.line.key} aria-label={`${group.line.label} plans`} className="flex flex-col gap-2">
                        <h2 className="text-[13px]! font-semibold uppercase tracking-[0.06em] text-grey-700">
                          {group.line.label}
                          <span className="font-normal normal-case tracking-normal">{` · ${group.plans.length} plan${group.plans.length === 1 ? "" : "s"}`}</span>
                        </h2>
                        <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" aria-label={`${group.line.label}: plans, in the pricing page's order`}>
                          {group.plans.map((plan) => (
                            <li
                              key={plan.uuid}
                              data-plan-row
                              className={`flex min-w-0 flex-col gap-3 rounded-2xl border p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${plan.active ? "border-[#e4e9f1] bg-white" : "border-[#f3d9d6] bg-[#fffafa]"}`}
                            >
                              <div className="flex min-w-0 items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <button type="button" onClick={() => openDetails(plan)} className="block max-w-full break-words text-left text-[15px] font-semibold leading-5 text-secondary hover:text-primary-500 hover:underline">
                                    {plan.name}
                                  </button>
                                  <span className="block text-[12px] leading-4 text-grey-700">{[plan.line.label, plan.tier, plan.modelLabel].filter(Boolean).join(" · ")}</span>
                                </div>
                                <span className="flex shrink-0 items-center gap-1.5">
                                  {canEdit(plan) ? <EditButton plan={plan} onEdit={() => openForm(plan)} /> : null}
                                  <RowMenu variant="icon" label={`Actions for ${plan.name}`} actions={menuFor(plan)} />
                                </span>
                              </div>
                              <StateCell plan={plan} />
                              <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5">
                                <div className="col-span-2 min-w-0">
                                  <PriceCell plan={plan} />
                                </div>
                                <div className="min-w-0">
                                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">Seats</span>
                                  <SeatsCell plan={plan} />
                                </div>
                                {showCompanies ? (
                                  <div className="min-w-0">
                                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">Companies</span>
                                    <CompaniesCell plan={plan} />
                                  </div>
                                ) : null}
                                {showAddons ? (
                                  <div className="col-span-2 min-w-0">
                                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">Add-ons</span>
                                    <AddonsCell plan={plan} />
                                  </div>
                                ) : null}
                              </div>
                              <QuietTags plan={plan} />
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>

                  <table className="hidden w-full min-w-[56rem] border-separate border-spacing-0 text-sm lg:table [&_td]:whitespace-normal! [&_th]:whitespace-normal!">
                    <caption className="sr-only">Plans, in the pricing page's order</caption>
                    <thead className="sticky top-0 z-10 bg-[#f8fafc] text-left text-[11.5px] uppercase tracking-[0.05em] text-grey-700">
                      <tr>
                        <th scope="col" title="In the pricing page's order: a product line at a time, by rung" className="sticky left-0 z-[1] border-b border-[#e4e9f1] bg-[#f8fafc] px-3 py-2 font-semibold">
                          Plan
                        </th>
                        <th scope="col" className="w-[13rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Status</th>
                        <th scope="col" className="w-[13rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Price</th>
                        <th scope="col" className="w-[7.5rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Seats</th>
                        {showCompanies ? <th scope="col" className="w-[8rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Companies</th> : null}
                        {showAddons ? <th scope="col" className="w-[11rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Add-ons</th> : null}
                        <th scope="col" className="sticky right-0 z-[1] w-[5.5rem] border-b border-[#e4e9f1] bg-[#f8fafc] px-3 py-2 text-right font-semibold">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    {listed.length === 0 ? (
                      <tbody>
                        <tr>
                          <td colSpan={columns} className="px-3 py-10 text-center text-sm text-grey-700">
                            No plan matches these filters.
                          </td>
                        </tr>
                      </tbody>
                    ) : null}
                    {groups.map((group) => (
                      <tbody key={group.line.key}>
                        <tr>
                          <th scope="colgroup" colSpan={columns} className="border-b border-[#e4e9f1] bg-[#f4f7fb] px-3 py-1.5 text-left text-[12px] font-semibold leading-4 text-secondary">
                            <span className="sticky left-3 inline-block">
                              {group.line.label}
                              <span className="font-normal text-grey-700">{` · ${group.plans.length} plan${group.plans.length === 1 ? "" : "s"}`}</span>
                            </span>
                          </th>
                        </tr>
                        {group.plans.map((plan) => {
                          const surface = plan.active ? "bg-white group-hover:bg-[#f8fbfd]" : "bg-[#fffafa] group-hover:bg-[#fdf3f2]";
                          const cell = `border-b border-[#eef1f5] px-2 py-2.5 align-top ${surface}`;
                          return (
                            <tr key={plan.uuid} data-plan-row className="group">
                              <th scope="row" className={`sticky left-0 z-[1] min-w-[13rem] max-w-[18rem] border-b border-[#eef1f5] px-3 py-2.5 text-left align-top font-normal ${surface}`}>
                                <button
                                  type="button"
                                  onClick={() => openDetails(plan)}
                                  className="block max-w-full whitespace-normal break-words text-left text-[14px] font-semibold leading-5 text-secondary hover:text-primary-500 hover:underline"
                                  title="Open this plan's details"
                                >
                                  {plan.name}
                                </button>
                                <span className="mb-1.5 block text-[12px] leading-4 text-grey-700">{[plan.tier, plan.modelLabel].filter(Boolean).join(" · ")}</span>
                                <QuietTags plan={plan} />
                              </th>
                              <td className={cell}>
                                <StateCell plan={plan} />
                              </td>
                              <td className={cell}>
                                <PriceCell plan={plan} />
                              </td>
                              <td className={cell}>
                                <SeatsCell plan={plan} />
                              </td>
                              {showCompanies ? (
                                <td className={cell}>
                                  <CompaniesCell plan={plan} />
                                </td>
                              ) : null}
                              {showAddons ? (
                                <td className={cell}>
                                  <AddonsCell plan={plan} />
                                </td>
                              ) : null}
                              <td className={`sticky right-0 z-[1] border-b border-[#eef1f5] px-3 py-2.5 text-right align-top ${surface}`}>
                                <span className="inline-flex items-center gap-1.5">
                                  {canEdit(plan) ? <EditButton plan={plan} onEdit={() => openForm(plan)} /> : null}
                                  <RowMenu variant="icon" label={`Actions for ${plan.name}`} actions={menuFor(plan)} />
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    ))}
                  </table>
                </>
              )}
            </div>
            {anyDerived || (status === "ready" && !showCompanies) ? (
              <div className="-mt-1 shrink-0 px-3 pb-2 text-[12px] text-grey-700 sm:px-4">
                {anyDerived ? <p className="text-[12px]!">{DERIVED_FOOTNOTE}</p> : null}
                {status === "ready" && !showCompanies ? <p className="text-[12px]!">How many companies are on each plan, and how each plan sells each add-on, are not shown: this server does not send them yet.</p> : null}
              </div>
            ) : null}
          </>
        ) : (
          <div className="mx-3 mt-2 mb-3 sm:mx-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{state ?? <PricingPageView plans={plans} onEdit={(plan) => openForm(plan)} />}</div>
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
