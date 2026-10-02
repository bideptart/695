/* Saves the cells of the add-ons-by-plan model that were changed - one
 * request per changed cell, and nothing for a cell that was not.
 *
 * There is no server call for one cell: a per-plan setting is saved with its
 * add-on's own upsert, which replaces the add-on's whole set of settings. So
 * before anything is sent the add-ons are read again, and each request is the
 * add-on as it is stored NOW with the one plan's setting changed
 * (lib/addonGrid.cellSave); the next cell of the same add-on starts from what
 * that request left. A cell the server refuses is reported with the server's
 * own sentence and does not stop, or ride along with, the others.
 *
 * When it is done the add-on list and the plan list are read again, so every
 * screen shows what is now stored.
 */
import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { cellSave, changedCells, changeWords, gridAddons, type Edits } from "@/lib/addonGrid";
import { upsertRefusal } from "@/lib/addonState";
import type { StoredOverride } from "@/lib/addonPlanTable";
import { upsertAddon } from "../PlanPicker/typed";
import { failureMessage } from "../ListState";
import { ALL_ADDONS_KEY, fetchAllAddons } from "./useAddons";

export interface CellResult {
  status: "saving" | "saved" | "refused";
  /* "Saved: Included -> Not sold", or the server's sentence. */
  message: string;
}

export interface SaveOutcome {
  saved: number;
  refused: number;
  /* Set when nothing could be sent at all: the add-ons could not be read. */
  failed: string | null;
}

export const useCellSaver = (nameOfPlan: (planUuid: string) => string) => {
  const queryClient = useQueryClient();
  const [results, setResults] = useState<Record<string, CellResult>>({});
  const [isSaving, setIsSaving] = useState(false);

  const clear = useCallback((key?: string) => {
    setResults((current) => {
      if (key === undefined) return {};
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  const save = useCallback(
    async (edits: Edits, planUuids: readonly string[]): Promise<SaveOutcome> => {
      setIsSaving(true);
      let saved = 0;
      let refused = 0;
      try {
        /* What is stored now - not what the screen was drawn from. */
        let rows: Record<string, unknown>[];
        try {
          rows = await queryClient.fetchQuery({ queryKey: ALL_ADDONS_KEY, queryFn: fetchAllAddons, staleTime: 0 });
        } catch (error) {
          return { saved: 0, refused: 0, failed: failureMessage(error) || "The add-ons could not be read again, so nothing was sent." };
        }
        const addons = gridAddons(rows);
        const storedNow = new Map<string, StoredOverride[]>(addons.map((addon) => [addon.uuid, addon.stored]));
        const cells = changedCells(addons, planUuids, edits);
        const report = (key: string, result: CellResult) => setResults((current) => ({ ...current, [key]: result }));
        for (const cell of cells) {
          const addon = addons.find((candidate) => candidate.uuid === cell.addonUuid);
          if (!addon) continue;
          const words = changeWords(addon, cell.planUuid, edits);
          report(cell.key, { status: "saving", message: "" });
          const step = cellSave(addon, cell.planUuid, edits[cell.key], storedNow.get(addon.uuid) ?? addon.stored);
          if (!step.ok) {
            refused += 1;
            report(cell.key, { status: "refused", message: step.reason });
            continue;
          }
          try {
            await upsertAddon(step.payload);
            storedNow.set(addon.uuid, step.storedAfter);
            saved += 1;
            report(cell.key, { status: "saved", message: `Saved: ${words}` });
          } catch (error) {
            refused += 1;
            const refusal = upsertRefusal(error, step.payload);
            /* The server may name another plan's stored setting as the one it
               will not take: say which, so it is not read as this cell's. */
            const about = refusal.planUuid !== null && refusal.planUuid !== cell.planUuid ? ` - that is about the setting stored for ${nameOfPlan(refusal.planUuid)}, which is sent with every setting of this add-on.` : "";
            report(cell.key, { status: "refused", message: `${refusal.message}${about}` });
          }
        }
        return { saved, refused, failed: null };
      } finally {
        await Promise.all([queryClient.invalidateQueries({ queryKey: ["addonList"] }), queryClient.invalidateQueries({ queryKey: ["planList"] })]).catch(() => undefined);
        setIsSaving(false);
      }
    },
    [queryClient, nameOfPlan],
  );

  return { save, results, isSaving, clear };
};
