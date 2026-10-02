/* "This plan's add-ons", in the plan form: how THIS plan sells every add-on of
 * the catalogue, set in place.
 *
 * A row per add-on: Add-on / Included / Not sold, an optional own price for
 * "Add-on" with the add-on's own price shown beside it as what applies
 * otherwise, and - for the fax add-on on a plan with no fax rate card - the
 * "cannot send fax" mark.
 *
 * IT IS SAVED HERE, NOT WITH THE PLAN. A per-plan setting belongs to the
 * add-on (`addon_plan_overrides`) and is saved with the add-on's own upsert,
 * so this section has its own Save: one request per changed row, only for
 * rows that were changed, and each row then says what was saved or the
 * server's sentence if it was refused (useCellSaver, lib/addonGrid). Unsaved
 * rows are marked, counted beside the button, and leaving the form asks first
 * (lib/leaveGuard).
 *
 * Nothing is sent until the add-ons - and with them every stored setting -
 * have been read for this form. A plan's id is the exact string the server
 * gave: every plan can be set, whatever its id looks like, deactivated and
 * hidden ones too.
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
  type CellView,
  type Edits,
  type GridAddon,
} from "@/lib/addonGrid";
import { isFaxAddon } from "@/lib/addonState";
import { setLeaveGuard } from "@/lib/leaveGuard";
import { CANNOT_SEND_FAX, CANNOT_SEND_FAX_WHY, givenNumber, money, type PlanState } from "@/lib/planState";
import { useAllAddons } from "../AddOns/useAddons";
import { useCellSaver, type CellResult } from "../AddOns/useCellSaver";
import { failureKind, ListFailed, ListLoading, ListRefused } from "../ListState";
import OverrideControl from "../PlanPicker/OverrideControl";
import { Badge } from "../PlanPicker/PlanBadges";

/* What a cell holds, in words: the main word, and what is stored behind it. */
export const CellWords = ({ view }: { view: CellView }) => (
  <span className="flex min-w-0 flex-col">
    <span className={view.light ? "text-[13px] font-normal text-grey-700" : `text-[13px] font-semibold ${view.kind === "not-sold" ? "text-red" : view.kind === "included" ? "text-green-900" : "text-grey-900"}`}>{view.text}</span>
    <span className="text-[11px] text-grey-700">{view.setting}</span>
  </span>
);

export const CellOutcome = ({ result }: { result: CellResult | undefined }) => {
  if (!result) return null;
  if (result.status === "saving") return <span className="text-[12px] text-grey-700">Saving…</span>;
  if (result.status === "saved") return <span className="text-[12px] font-semibold text-green-900">{result.message}</span>;
  return (
    <span role="alert" className="break-words text-[12px] font-semibold text-red">
      The server refused this: {result.message} Nothing was saved for it.
    </span>
  );
};

const PlanAddonsEditor = ({ plan }: { plan: PlanState | null }) => {
  const addonsQuery = useAllAddons({ freshOnMount: true });
  const openedAt = useRef(Date.now());
  const fresh = addonsQuery.updatedAt >= openedAt.current && !addonsQuery.isFetching;
  const addons = useMemo(() => gridAddons(addonsQuery.rows), [addonsQuery.rows]);
  const [edits, setEdits] = useState<Edits>({});
  const [summary, setSummary] = useState("");
  const planUuid = plan?.uuid ?? "";
  const nameOfPlan = useCallback((uuid: string) => (uuid === planUuid && plan ? plan.name : `the plan ${uuid}`), [planUuid, plan]);
  const saver = useCellSaver(nameOfPlan);

  /* Freshly read add-ons: an edit that is now what is stored (it was saved)
     stops being one; a refused one stays as it was typed. */
  useEffect(() => {
    setEdits((current) => pruneEdits(addons, current));
  }, [addons]);

  const changed = useMemo(() => (planUuid ? changedCells(addons, [planUuid], edits) : []), [addons, planUuid, edits]);
  const problems = planUuid ? addons.filter((addon) => cellProblem(addon, planUuid, edits)).length : 0;

  /* Leaving the form asks first while a row is unsaved. */
  const count = changed.length;
  useEffect(() => {
    if (!count) return undefined;
    const remove = setLeaveGuard(() => `${count} add-on setting${count === 1 ? "" : "s"} of this plan ${count === 1 ? "is" : "are"} not saved. Leave without saving ${count === 1 ? "it" : "them"}?`);
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      remove();
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [count]);

  if (!plan) {
    return (
      <p className="text-sm text-grey-800">
        A new plan sells every add-on at the add-on's own price. Save the plan first; its add-ons can then be set here - included in it, given its own price, or not sold on it.
      </p>
    );
  }
  if (addonsQuery.status === "loading" || (addonsQuery.status === "ready" && !fresh && !addonsQuery.lastReadFailed)) return <ListLoading what="the add-ons and this plan's settings" compact />;
  if (addonsQuery.status === "failed" || addonsQuery.lastReadFailed) {
    return failureKind(addonsQuery.error) === "refused" ? <ListRefused what="add-ons" compact /> : <ListFailed what="The add-ons" error={addonsQuery.error} onRetry={addonsQuery.refetch} compact />;
  }

  const set = (addon: GridAddon, patch: Parameters<typeof setCell>[3]) => {
    saver.clear(cellKey(addon.uuid, planUuid));
    setSummary("");
    setEdits((current) => setCell(addon, planUuid, current, patch));
  };

  const save = async () => {
    setSummary("");
    const outcome = await saver.save(edits, [planUuid]);
    if (outcome.failed) setSummary(`Nothing was sent: ${outcome.failed}`);
    else setSummary(`${outcome.saved} saved${outcome.refused ? `, ${outcome.refused} refused - see ${outcome.refused === 1 ? "that row" : "those rows"}` : ""}.`);
  };

  return (
    <div className="@container flex min-w-0 flex-col gap-3">
      <ul className="flex flex-col gap-0.5 rounded-lg border border-grey-300 bg-grey-100 px-3 py-2 text-[12px] text-grey-900">
        {WHEN_IT_TAKES_EFFECT.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      {addons.length === 0 ? (
        <p className="text-sm text-grey-800">There are no add-ons in the catalogue yet. Add one on the Add-ons page.</p>
      ) : (
        <ul aria-label={`How ${plan.name} sells each add-on`} className="flex flex-col divide-y divide-grey-300 rounded-lg border border-grey-300 bg-white">
          {addons.map((addon, index) => {
            const key = cellKey(addon.uuid, planUuid);
            const value = cellValue(addon, planUuid, edits);
            const isChanged = isCellChanged(addon, planUuid, edits);
            const problem = cellProblem(addon, planUuid, edits);
            const warning = cellWarning(addon, planUuid, edits);
            const cannotFax = isFaxAddon(addon.key) && !plan.hasFaxRates && value.state !== "NOT_AVAILABLE";
            const stored = storedView(addon, planUuid);
            return (
              <li key={addon.uuid} className={`flex min-w-0 flex-col gap-2 px-3 py-3 @2xl:flex-row @2xl:items-start @2xl:gap-4 ${isChanged ? "bg-primary/5" : ""}`}>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="break-words text-sm font-semibold text-grey-900">{addon.name}</span>
                  <span className="flex flex-wrap items-center gap-1">
                    <Badge tone={addon.sale.onSale ? "green" : addon.sale.label === "Deactivated" ? "red" : "amber"} title={addon.sale.why ?? undefined}>
                      {addon.sale.label}
                    </Badge>
                    {addon.effect.warning ? (
                      <Badge tone="red" title={addon.effect.note ?? undefined}>
                        {addon.effect.warning}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="text-[12px] text-grey-700">
                    Its own price: {addon.price.set ? <span className="text-grey-900">{addon.price.text}</span> : <span className="italic">{addon.price.text}</span>}
                    {addon.price.fee ? `, ${addon.price.fee}` : ""}
                  </span>
                </div>
                <div className="flex min-w-0 flex-col gap-1.5 @2xl:w-[19rem] @2xl:shrink-0">
                  <OverrideControl
                    name={`plan-addon-${index}`}
                    label={`How ${plan.name} sells ${addon.name}`}
                    state={value.state}
                    ownPrice={value.ownPrice}
                    onState={(state) => set(addon, { state })}
                    onOwnPrice={(ownPrice) => set(addon, { ownPrice })}
                    invalid={!!problem}
                    disabled={saver.isSaving}
                    defaultPrice={addon.price.set ? `its own: ${money(givenNumber(addon.row.price) ?? 0)}` : ""}
                  />
                  <CellWords view={cellView(addon, planUuid, edits)} />
                  {isChanged ? (
                    <span className="flex flex-wrap items-center gap-x-2 text-[12px] font-semibold text-primary-900">
                      <span>{`Not saved yet - stored: ${stored.text} (${stored.setting.toLowerCase()})`}</span>
                      <button type="button" disabled={saver.isSaving} className="rounded px-1 font-semibold text-primary underline" onClick={() => setEdits((current) => revertCell(addon, planUuid, current))}>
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
                  {cannotFax ? <span className="text-[12px] text-red">{`${CANNOT_SEND_FAX}: ${CANNOT_SEND_FAX_WHY}`}</span> : null}
                  <CellOutcome result={saver.results[key]} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className={`min-w-[14rem] flex-1 text-[12px] ${count ? "font-semibold text-primary-900" : "text-grey-700"}`}>
          {count
            ? `${count} add-on setting${count === 1 ? "" : "s"} changed and not saved. They are saved here, not with the plan's own Save.`
            : summary || "Nothing here is changed. These settings are saved here, not with the plan's own Save."}
          {count && summary ? ` ${summary}` : ""}
        </p>
        <div className="flex items-center gap-2">
          {count ? (
            <button type="button" disabled={saver.isSaving} onClick={() => setEdits({})} className="rounded-lg border border-grey-400 bg-white px-3 py-1.5 text-sm font-semibold text-grey-900 hover:bg-grey-100 disabled:opacity-60">
              Discard
            </button>
          ) : null}
          <button
            type="button"
            disabled={!count || problems > 0 || saver.isSaving}
            onClick={save}
            className="rounded-lg border border-primary bg-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saver.isSaving ? "Saving…" : count ? `Save ${count} add-on setting${count === 1 ? "" : "s"}` : "Save add-on settings"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PlanAddonsEditor;
