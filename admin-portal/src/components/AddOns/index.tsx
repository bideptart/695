/* Add-ons.
 *
 * A row per add-on that says: what it costs, whether it is on sale and why
 * not, on how many plans it is included, sold at a plan's own price, sold at
 * its own price and not sold - and a warning when it CAN BE BOUGHT AND DOES
 * NOTHING (the server says which: `does_something: false`).
 *
 * What the list says about an add-on is lib/addonState's, tested there. The
 * counts of plans are counted against the whole plan list; until that has
 * loaded the row says so rather than invent a number of plans.
 *
 * The server never removes an add-on: its "delete" sets the same status as
 * Deactivate. So the list offers Deactivate and Activate, each saying first
 * what it will do, and no Delete that would mean something it does not do.
 *
 * A second tab, ADD-ONS BY PLAN, is the same settings the other way round:
 * every plan against every add-on in one grid, set in place (AddonsByPlan).
 * Leaving it with changes that are not saved asks first.
 *
 * Names, keys and reasons are the server's text and are rendered as text.
 */
import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setOpenDrawer } from "@/services/redux/drawerSlice";
import { showSuccessToast } from "@/Widgets/Toaster";
import { addonStatusNotice, effectOf, isFaxAddon, planCountsOf, priceOfAddon, saleOf, type AddonEffect } from "@/lib/addonState";
import { CANNOT_SEND_FAX_WHY, idOf } from "@/lib/planState";
import { mayLeave } from "@/lib/leaveGuard";
import AddonsByPlan from "./AddonsByPlan";
import UpsertAddOn from "./UpsertAddOn";
import { useAllAddons } from "./useAddons";
import { ADDON_STATUS } from "./constant";
import { useAllPlans } from "../PlanPicker/usePlans";
import RowMenu from "../PlanPicker/RowMenu";
import { Badge } from "../PlanPicker/PlanBadges";
import { changeAddonStatus, Dialog, messageOf } from "../PlanPicker/typed";
import { listStateFor } from "../ListState";

/* Never wider than the window, and opened above the navigation over a
   backdrop (`header: true`): under it, the navigation covered the form's
   left-hand fields on a laptop. */
export const ADDON_DRAWER_WIDTH = "min(calc(100vw - 1rem), 64rem)";

const text = (value: unknown): string => String(value ?? "").trim();

/* "Can be bought and does nothing" - the warning in the badge's own words,
   the sentence that explains it on hover (and, in full, on the add-on's form). */
const EffectBadge = ({ effect }: { effect: AddonEffect }) =>
  effect.warning ? (
    <span role="alert" className="inline-flex">
      <Badge tone="red" title={effect.note ?? undefined}>
        {effect.warning}
      </Badge>
    </span>
  ) : effect.note ? (
    <Badge tone="grey" title={effect.note}>
      Nothing reads it
    </Badge>
  ) : null;

const AddOns = () => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const addons = useAllAddons();
  const plans = useAllPlans();
  const [view, setView] = useState<"list" | "by-plan">("list");
  const [search, setSearch] = useState("");
  const [sale, setSale] = useState<"all" | "on" | "off">("all");
  const [statusChange, setStatusChange] = useState<{ row: Record<string, unknown>; to: "A" | "D" } | null>(null);

  const statusMutation = useMutation({
    mutationFn: changeAddonStatus,
    onSuccess: (answer) => {
      queryClient.invalidateQueries({ queryKey: ["addonList"] });
      /* How each plan sells its add-ons has changed with it. */
      queryClient.invalidateQueries({ queryKey: ["planList"] });
      showSuccessToast(messageOf(answer) || "Add-on updated");
      setStatusChange(null);
    },
  });

  const planUuids = useMemo(() => (plans.status === "ready" ? plans.plans.map((plan) => plan.uuid) : null), [plans.status, plans.plans]);
  const plansWithoutFaxRates = useMemo(() => (plans.status === "ready" ? plans.plans.filter((plan) => !plan.hasFaxRates).length : null), [plans.status, plans.plans]);

  const listed = useMemo(() => {
    const asked = search.trim().toLowerCase();
    return addons.rows.filter((row) => {
      if (asked && !text(row.name).toLowerCase().includes(asked) && !text(row.addon_key).toLowerCase().includes(asked)) return false;
      const onSale = saleOf(row).onSale;
      return sale === "all" || (sale === "on" ? onSale : !onSale);
    });
  }, [addons.rows, search, sale]);

  const openForm = (row: Record<string, unknown> | null) => {
    dispatch(
      setOpenDrawer({
        content: <UpsertAddOn key={idOf(row?.uuid) || "new"} drawerConfig={{ title: row ? "Edit add-on" : "Add add-on", width: ADDON_DRAWER_WIDTH }} initialData={row} />,
        header: true,
      }),
    );
  };

  /* What a row says, worked out once for the card and for the table row. */
  const describe = (row: Record<string, unknown>) => {
    const active = text(row.status).toUpperCase() !== "D";
    const name = text(row.name) || "Unnamed add-on";
    return {
      row,
      key: idOf(row.uuid),
      name,
      active,
      onSale: saleOf(row),
      price: priceOfAddon(row),
      counts: planCountsOf(row, planUuids),
      effect: effectOf(row),
      faxNote:
        isFaxAddon(row.addon_key) && plansWithoutFaxRates
          ? `${plansWithoutFaxRates} plan${plansWithoutFaxRates === 1 ? " has" : "s have"} no fax rate card and cannot send fax, whatever is set.`
          : "",
      actions: [
        { key: "edit", name: "Edit", onSelect: () => openForm(row) },
        active
          ? { key: "deactivate", name: "Deactivate", danger: true, onSelect: () => setStatusChange({ row, to: "D" }) }
          : { key: "activate", name: "Activate", onSelect: () => setStatusChange({ row, to: "A" }) },
      ],
    };
  };
  const described = listed.map(describe);
  const countingNote = planUuids === null ? (plans.status === "failed" ? "The plan list could not be read, so the plans are not counted." : "Counting the plans…") : "";

  const notice = statusChange ? addonStatusNotice(statusChange.row, statusChange.to) : null;
  const doesNothing = addons.rows.filter((row) => effectOf(row).warning).length;

  const state = listStateFor({
    what: "add-ons",
    isLoading: addons.status === "loading",
    error: addons.status === "failed" ? (addons.error ?? new Error("")) : null,
    isEmpty: addons.status === "ready" && addons.rows.length === 0,
    onRetry: addons.refetch,
    empty: { title: "There are no add-ons yet.", detail: "Add the first one with Add add-on." },
  });

  return (
    <>
      <section className="flex h-full w-full min-w-0 flex-col overflow-y-auto bg-white">
        {/* ONE LINE above the list: the two views, what the screen is, and the
            two buttons - so that the list has the room. */}
        <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 pt-3 sm:px-4">
          <div role="tablist" aria-label="Add-ons view" className="flex shrink-0 gap-1 rounded-lg bg-grey-300 p-1">
            {(
              [
                ["list", "Add-ons"],
                ["by-plan", "Add-ons by plan"],
              ] as ["list" | "by-plan", string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => {
                  /* Leaving the grid with unsaved cells asks first. */
                  if (view !== key && mayLeave()) setView(key);
                }}
                className={`rounded-md px-2.5 py-1 text-[13px]! font-semibold ${view === key ? "bg-white text-secondary shadow-sm" : "text-grey-800 hover:text-secondary"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="hidden min-w-[18rem] flex-1 text-[12px]! leading-4 text-grey-700 xl:block">
            What a company can buy on top of its plan. The prices and per-plan settings here are what every company's Add-ons page and the pricing page show.
          </p>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={addons.refetch}
              disabled={addons.isFetching}
              className="rounded-lg border border-grey-400 bg-white px-2.5 py-1.5 text-[13px]! font-semibold text-grey-900 hover:border-primary hover:text-primary disabled:cursor-wait disabled:opacity-60"
            >
              {addons.isFetching ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={() => openForm(null)} className="rounded-lg border border-primary bg-primary px-2.5 py-1.5 text-[13px]! font-semibold text-white hover:bg-primary/90">
              Add add-on
            </button>
          </div>
        </header>

        {view === "by-plan" ? (
          <div className="mx-3 mt-2 mb-3 flex min-h-0 flex-1 flex-col sm:mx-4">
            <AddonsByPlan />
          </div>
        ) : (
          <>
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-3 pt-2 sm:px-4">
              <label className="flex min-w-[10rem] flex-1 sm:max-w-[20rem]">
                <span className="sr-only">Find</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Find: add-on name or key"
                  className="w-full rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-[13px]! text-grey-900 placeholder:text-grey-600 placeholder:normal-case! focus:border-primary focus:outline-none"
                />
              </label>
              <label className="flex min-w-[9rem]">
                <span className="sr-only">On sale</span>
                <select
                  value={sale}
                  onChange={(event) => setSale(event.target.value as "all" | "on" | "off")}
                  className={`w-full rounded-lg border bg-white px-2 py-1.5 text-[13px]! text-grey-900 focus:border-primary focus:outline-none ${sale === "all" ? "border-grey-400" : "border-primary"}`}
                >
                  <option value="all">On sale or not</option>
                  <option value="on">On sale</option>
                  <option value="off">Not on sale</option>
                </select>
              </label>
              {addons.status === "ready" ? (
                <p className="ml-auto text-[12px]! leading-4 text-grey-800">
                  <span className="font-semibold text-secondary">{addons.rows.length}</span> add-on{addons.rows.length === 1 ? "" : "s"} · <span className="font-semibold text-secondary">{addons.rows.filter((row) => saleOf(row).onSale).length}</span> on
                  sale
                  {doesNothing ? (
                    <>
                      {" · "}
                      <span className="font-semibold text-red">{`${doesNothing} can be bought and ${doesNothing === 1 ? "does" : "do"} nothing`}</span>
                    </>
                  ) : null}
                  {` · ${listed.length} of ${addons.rows.length} listed`}
                </p>
              ) : null}
            </div>

            {/* The list scrolls inside this box, never the page, with its
                header row in place. A row is two lines: a table from a tablet
                up, a card per add-on only on a phone. What takes a sentence to
                say - why an add-on that does nothing matters, why one is not
                on sale - is on the badge that says it (hover, or the add-on's
                form), so that a laptop shows the list and not three rows. */}
            <div className="@container relative mx-3 mt-2 mb-3 min-h-[14rem] flex-1 overflow-auto rounded-lg border border-grey-300 sm:mx-4">
              {state ?? (
                <>
                  <ul className="flex flex-col divide-y divide-grey-300 @2xl:hidden" aria-label="Add-ons, in the order companies see them">
                    {described.length === 0 ? <li className="px-3 py-10 text-center text-sm text-grey-700">No add-on matches.</li> : null}
                    {described.map((addon) => (
                      <li key={addon.key} data-addon-row className={`flex flex-col gap-1 px-3 py-2 ${addon.active ? "" : "bg-red/5"}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="block break-words text-sm font-semibold text-grey-900">{addon.name}</span>
                            <code className="text-[12px] text-grey-700">{text(addon.row.addon_key)}</code>
                          </div>
                          <RowMenu label={`Actions for ${addon.name}`} actions={addon.actions} />
                        </div>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge tone={addon.onSale.onSale ? "green" : addon.active ? "amber" : "red"} title={addon.onSale.why ?? undefined}>
                            {addon.onSale.label}
                          </Badge>
                          <EffectBadge effect={addon.effect} />
                          {addon.price.set ? <span className="text-[13px] text-grey-900">{addon.price.text}</span> : <span className="text-[13px] italic text-grey-600">{`Price ${addon.price.text}`}</span>}
                          {addon.price.fee ? <span className="text-[12px] text-grey-700">{addon.price.fee}</span> : null}
                        </span>
                        <span className="text-[12px] text-grey-900">
                          <span className="text-[11px] text-grey-700">On the plans: </span>
                          {addon.counts.text}
                          {countingNote ? <span className="italic text-grey-600">{` ${countingNote}`}</span> : null}
                        </span>
                        {addon.faxNote ? <span className="text-[12px] text-red">{addon.faxNote}</span> : null}
                      </li>
                    ))}
                  </ul>
                  <table className="hidden w-full min-w-[42rem] border-collapse text-sm @2xl:table [&_td]:whitespace-normal! [&_th]:whitespace-normal!">
                    <caption className="sr-only">Add-ons, in the order companies see them</caption>
                    <thead className="sticky top-0 z-10 bg-grey-100 text-left text-[12px] text-grey-800">
                      <tr>
                        <th scope="col" className="sticky left-0 z-[1] bg-grey-100 px-2 py-1.5 font-semibold">
                          Add-on <span className="font-normal text-grey-700">· in the order companies see them</span>
                        </th>
                        <th scope="col" className="px-2 py-1.5 font-semibold">Price</th>
                        <th scope="col" className="px-2 py-1.5 font-semibold">On sale</th>
                        <th scope="col" className="px-2 py-1.5 font-semibold">On the plans</th>
                        <th scope="col" className="px-2 py-1.5 font-semibold">Position</th>
                        <th scope="col" className="sticky right-0 z-[1] bg-grey-100 px-2 py-1.5 text-right font-semibold">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {described.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-3 py-10 text-center text-sm text-grey-700">
                            No add-on matches.
                          </td>
                        </tr>
                      ) : null}
                      {described.map((addon) => (
                        <tr key={addon.key} data-addon-row className={`border-t border-grey-300 align-top ${addon.active ? "" : "bg-red/5"}`}>
                          <th scope="row" className={`sticky left-0 z-[1] min-w-[10rem] px-2 py-1 text-left font-normal @5xl:w-[30%] ${addon.active ? "bg-white" : "bg-[#fdf3f2]"}`}>
                            <span className="block break-words font-semibold leading-5 text-grey-900">{addon.name}</span>
                            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <code className="text-[12px] leading-4 text-grey-700">{text(addon.row.addon_key)}</code>
                              <EffectBadge effect={addon.effect} />
                            </span>
                          </th>
                          <td className="min-w-[8.5rem] px-2 py-1 leading-5">
                            {addon.price.set ? <span className="text-grey-900">{addon.price.text}</span> : <span className="italic text-grey-600">{addon.price.text}</span>}
                            {addon.price.fee ? <span className="block text-[12px] leading-4 text-grey-700">{addon.price.fee}</span> : null}
                          </td>
                          <td className="px-2 py-1">
                            <Badge tone={addon.onSale.onSale ? "green" : addon.active ? "amber" : "red"} title={addon.onSale.why ?? undefined}>
                              {addon.onSale.label}
                            </Badge>
                          </td>
                          <td className="px-2 py-1 text-[12px] leading-5">
                            <span className="text-grey-900">{addon.counts.text}</span>
                            {countingNote ? <span className="block italic text-grey-600">{countingNote}</span> : null}
                            {addon.faxNote ? (
                              <span className="block leading-4 text-red" title={CANNOT_SEND_FAX_WHY}>
                                {addon.faxNote}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-2 py-1 tabular-nums leading-5 text-grey-900">{text(addon.row.sort_order) === "" ? <span className="italic text-grey-600">not set</span> : text(addon.row.sort_order)}</td>
                          <td className={`sticky right-0 z-[1] px-2 py-1 text-right ${addon.active ? "bg-white" : "bg-[#fdf3f2]"}`}>
                            <RowMenu label={`Actions for ${addon.name}`} actions={addon.actions} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}
            </div>
            {addons.status === "ready" && !addons.rows.some((row) => "does_something" in row) ? (
              <div className="-mt-1 shrink-0 px-3 pb-2 sm:px-4">
                <p className="text-[12px]! text-grey-700">Whether anything on the platform reads each add-on is not shown: this server does not say yet.</p>
              </div>
            ) : null}
          </>
        )}
      </section>

      <Dialog
        show={!!notice}
        title={notice?.title}
        mainClass="w-full max-w-xl"
        onClose={() => setStatusChange(null)}
        onSubmit={() => statusChange && statusMutation.mutate({ uuid: idOf(statusChange.row.uuid), status: statusChange.to === "A" ? ADDON_STATUS.ACTIVE : ADDON_STATUS.DEACTIVE })}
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
    </>
  );
};

export default AddOns;
