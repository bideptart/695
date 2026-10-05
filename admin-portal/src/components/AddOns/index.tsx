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
import { Pencil } from "lucide-react";
import { grantsLineOf, reachOf, type ReachTone } from "./addonWords";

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

/* On sale or not, and why not under it: the reason in words, the long one on hover. */
const SaleCell = ({ sale, active }: { sale: ReturnType<typeof saleOf>; active: boolean }) => (
  <span className="flex min-w-0 flex-col items-start gap-1" data-testid="addon-sale">
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-semibold leading-4 ${
        sale.onSale ? "bg-[#e7f4ef] text-[#0b6b4c]" : active ? "bg-[#fbf3e2] text-[#8a5f0b]" : "bg-[#fbeaea] text-[#9c1f15]"
      }`}
      title={sale.why ?? undefined}
    >
      <i aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${sale.onSale ? "bg-[#12805c]" : active ? "bg-[#b07d18]" : "bg-[#b42318]"}`} />
      {sale.label}
    </span>
    {sale.why ? (
      <span className="line-clamp-2 text-[12px] leading-4 text-grey-700" title={sale.why}>
        {sale.why}
      </span>
    ) : null}
  </span>
);

const REACH_TONE: Record<ReachTone, string> = {
  included: "bg-[#e7f4ef] text-[#0b6b4c]",
  own: "bg-[#eaf2ff] text-[#1f4f9c]",
  addon: "bg-[#f2f5f9] text-grey-800",
  off: "bg-[#fbeaea] text-[#9c1f15]",
  none: "bg-[#f2f5f9] text-grey-700",
};

/* Its reach over the plans: planCountsOf's words, a part each, in its colour. */
const ReachCell = ({ row, planUuids, countingNote, faxNote }: { row: Record<string, unknown>; planUuids: string[] | null; countingNote: string; faxNote: string }) => {
  const reach = reachOf(row, planUuids);
  return (
    <span className="flex min-w-0 flex-col gap-1" title={reach.text} data-testid="addon-reach">
      <span className="flex flex-wrap gap-1">
        {reach.parts.map((part) => (
          <span key={part.text} className={`whitespace-nowrap rounded px-1.5 py-px text-[11.5px] font-medium leading-4 ${REACH_TONE[part.tone]}`}>
            {part.text}
          </span>
        ))}
      </span>
      {countingNote ? <span className="text-[12px] italic leading-4 text-grey-600">{countingNote}</span> : null}
      {faxNote ? (
        <span className="text-[12px] leading-4 text-[#b42318]" title={CANNOT_SEND_FAX_WHY}>
          {faxNote}
        </span>
      ) : null}
    </span>
  );
};

/* The figures it grants ("1,000 pages / line · 100 per fax"), "not set" in words. */
const GrantsText = ({ row }: { row: Record<string, unknown> }) => {
  const line = grantsLineOf(row);
  if (!line.text) return <span className="text-[12px] text-grey-600">—</span>;
  return (
    <span className={`text-[12.5px] leading-5 ${line.missing ? "text-[#8a5f0b]" : "text-secondary"}`} title={line.title ?? undefined} data-testid="addon-grants">
      {line.text}
    </span>
  );
};

const PriceBlock = ({ price }: { price: ReturnType<typeof priceOfAddon> }) => (
  <span className="flex flex-col leading-5">
    {price.set ? <span className="text-[13px] font-semibold text-secondary tabular-nums">{price.text}</span> : <span className="text-[13px] italic text-grey-600">{`Price ${price.text}`}</span>}
    {price.fee ? <span className="text-[12px] leading-4 text-grey-700">{price.fee}</span> : null}
  </span>
);

const EditButton = ({ name, onEdit }: { name: string; onEdit: () => void }) => (
  <button
    type="button"
    onClick={onEdit}
    aria-label={`Edit ${name}`}
    title="Edit"
    className="grid h-8 w-8 place-items-center rounded-lg border border-[#dfe7f0] bg-white text-grey-800 transition-colors hover:border-primary hover:text-primary-500 focus-visible:border-primary focus-visible:outline-none motion-reduce:transition-none"
  >
    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
  </button>
);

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
      {/* ONE SCROLLER. The list: from 1024 px its own box (header row in
          place), below it cards and the page scrolls. The grid: its own box
          at every width, both ways, with its header row and first column in
          place - the page around it does not scroll. */}
      <section className={`flex h-full w-full min-w-0 flex-col overflow-y-auto bg-white ${view === "list" ? "lg:overflow-hidden" : ""}`} data-testid="addons">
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
          <p className="hidden min-w-[18rem] flex-1 text-[12px]! leading-4 text-grey-700 xl:block [@media(max-height:760px)]:hidden!">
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
          <div className="mx-3 mt-2 mb-3 flex min-h-[22rem] flex-1 flex-col sm:mx-4">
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

            {/* The list. From 1024 px a table in its own box, with its header
                row in place and the add-on's name and its actions held at the
                two edges should it be wider than the box; below, a card per
                add-on, and the page scrolls. What takes a sentence to say -
                why it does nothing, why it is not on sale - is on hover. */}
            <div className="relative mx-3 mt-2 mb-3 sm:mx-4 lg:min-h-0 lg:flex-1 lg:overflow-auto lg:rounded-xl lg:border lg:border-[#e4e9f1]">
              {state ?? (
                <>
                  <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:hidden" aria-label="Add-ons, in the order companies see them" data-testid="addon-cards">
                    {described.length === 0 ? <li className="rounded-xl border border-dashed border-grey-400 px-3 py-10 text-center text-sm text-grey-700 sm:col-span-2">No add-on matches.</li> : null}
                    {described.map((addon) => (
                      <li
                        key={addon.key}
                        data-addon-row
                        className={`flex min-w-0 flex-col gap-3 rounded-2xl border p-3.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] ${addon.active ? "border-[#e4e9f1] bg-white" : "border-[#f3d9d6] bg-[#fffafa]"}`}
                      >
                        <div className="flex min-w-0 items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="block break-words text-[15px] font-semibold leading-5 text-secondary">{addon.name}</span>
                            <code className="text-[12px] text-grey-700">{text(addon.row.addon_key)}</code>
                          </div>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <EditButton name={addon.name} onEdit={() => openForm(addon.row)} />
                            <RowMenu variant="icon" label={`Actions for ${addon.name}`} actions={addon.actions} />
                          </span>
                        </div>
                        <span className="flex flex-wrap items-start gap-2">
                          <SaleCell sale={addon.onSale} active={addon.active} />
                          <EffectBadge effect={addon.effect} />
                        </span>
                        <div className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2.5">
                          <div className="min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">Price</span>
                            <PriceBlock price={addon.price} />
                          </div>
                          <div className="min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">Grants</span>
                            <GrantsText row={addon.row} />
                          </div>
                          <div className="col-span-2 min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-grey-700">On the plans</span>
                            <ReachCell row={addon.row} planUuids={planUuids} countingNote={countingNote} faxNote={addon.faxNote} />
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <table className="hidden w-full min-w-[60rem] border-separate border-spacing-0 text-sm lg:table [&_td]:whitespace-normal! [&_th]:whitespace-normal!">
                    <caption className="sr-only">Add-ons, in the order companies see them</caption>
                    <thead className="sticky top-0 z-10 bg-[#f8fafc] text-left text-[11.5px] uppercase tracking-[0.05em] text-grey-700">
                      <tr>
                        <th scope="col" className="sticky left-0 z-[1] border-b border-[#e4e9f1] bg-[#f8fafc] px-3 py-2 font-semibold">
                          Add-on <span className="font-normal normal-case tracking-normal text-grey-700">· in the order companies see them</span>
                        </th>
                        <th scope="col" className="w-[12rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">On sale</th>
                        <th scope="col" className="w-[11rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Price</th>
                        <th scope="col" className="w-[11rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Grants</th>
                        <th scope="col" className="w-[15rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">On the plans</th>
                        <th scope="col" className="w-[5rem] border-b border-[#e4e9f1] px-2 py-2 font-semibold">Order</th>
                        <th scope="col" className="sticky right-0 z-[1] w-[5.5rem] border-b border-[#e4e9f1] bg-[#f8fafc] px-3 py-2 text-right font-semibold">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {described.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-3 py-10 text-center text-sm text-grey-700">
                            No add-on matches.
                          </td>
                        </tr>
                      ) : null}
                      {described.map((addon) => {
                        const surface = addon.active ? "bg-white group-hover:bg-[#f8fbfd]" : "bg-[#fffafa] group-hover:bg-[#fdf3f2]";
                        const cell = `border-b border-[#eef1f5] px-2 py-2.5 align-top ${surface}`;
                        return (
                          <tr key={addon.key} data-addon-row className="group">
                            <th scope="row" className={`sticky left-0 z-[1] min-w-[13rem] max-w-[20rem] border-b border-[#eef1f5] px-3 py-2.5 text-left align-top font-normal ${surface}`}>
                              <span className="block break-words text-[14px] font-semibold leading-5 text-secondary">{addon.name}</span>
                              <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <code className="text-[12px] leading-4 text-grey-700">{text(addon.row.addon_key)}</code>
                                <EffectBadge effect={addon.effect} />
                              </span>
                            </th>
                            <td className={cell}>
                              <SaleCell sale={addon.onSale} active={addon.active} />
                            </td>
                            <td className={cell}>
                              <PriceBlock price={addon.price} />
                            </td>
                            <td className={cell}>
                              <GrantsText row={addon.row} />
                            </td>
                            <td className={cell}>
                              <ReachCell row={addon.row} planUuids={planUuids} countingNote={countingNote} faxNote={addon.faxNote} />
                            </td>
                            <td className={`${cell} tabular-nums leading-5 text-grey-900`}>
                              {text(addon.row.sort_order) === "" ? <span className="italic text-grey-600">not set</span> : text(addon.row.sort_order)}
                            </td>
                            <td className={`sticky right-0 z-[1] border-b border-[#eef1f5] px-3 py-2.5 text-right align-top ${surface}`}>
                              <span className="inline-flex items-center gap-1.5">
                                <EditButton name={addon.name} onEdit={() => openForm(addon.row)} />
                                <RowMenu variant="icon" label={`Actions for ${addon.name}`} actions={addon.actions} />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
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
