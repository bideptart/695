/* The older widgets and actions, with the types the plans and add-ons screens
 * use them by.
 *
 * Most of this console's screens and widgets start with `//@ts-nocheck`, and a
 * file like that still has its types INFERRED by whoever imports it: a prop
 * whose default is `null` is typed as "only ever null", an argument with no
 * annotation as `any`. A checked file cannot use them as they are.
 *
 * Rather than switch the checker off in the new screens too, each thing they
 * use is given, here, the type it is used by. Nothing in this file runs: it
 * is the same component and the same function under a type.
 */
import type { ComponentType, ReactNode } from "react";
import DialogUntyped from "@/Widgets/Dialog";
import SideDrawerUntyped from "@/Widgets/SideDrawer";
import AddPlanDrawerUntyped from "../Plans/AddPlanDrawer";
import FeatureWithTrialTabUntyped from "../Plans/Features";
import FeaturesForAccessUntyped from "../Plans/accessFeatures";
import { deletePlan as deletePlanUntyped, updatePlanStatus as updatePlanStatusUntyped } from "../Plans/action";
import { addonList as addonListUntyped, changeAddonStatus as changeAddonStatusUntyped, deleteAddon as deleteAddonUntyped, upsertAddon as upsertAddonUntyped } from "../AddOns/action";
import { companyOpsPlan as companyOpsPlanUntyped } from "../Company/action";
import type { AddonPayload } from "@/lib/addonState";
import type { PlanChangeBody } from "@/lib/planChange";

export interface DrawerConfig {
  title: string;
  /* Any CSS width. `min(calc(100vw - 1rem), 60rem)` fits a narrow window. */
  width: string;
}

export const Dialog = DialogUntyped as unknown as ComponentType<{
  show: boolean;
  title?: string;
  onClose: () => void;
  onCloseText?: string;
  onSubmit?: () => void;
  onSubmitText?: string;
  isSubmitDisabled?: boolean;
  hideSubmit?: boolean;
  hideCancel?: boolean;
  mainClass?: string;
  children?: ReactNode;
}>;

export const SideDrawer = SideDrawerUntyped as unknown as ComponentType<{
  isOpenProp: boolean;
  isHeaderProp: boolean;
  contentProp: ReactNode;
  drawerConfigProp: DrawerConfig;
  onClose: () => void;
}>;

export const AddPlanDrawer = AddPlanDrawerUntyped as unknown as ComponentType<{ drawerConfig: DrawerConfig; initialData: Record<string, unknown> | null }>;

export const FeatureWithTrialTab = FeatureWithTrialTabUntyped as unknown as ComponentType<{ isInputViewOnly: boolean; payloadProp: unknown; initialData: Record<string, unknown> }>;

export const FeaturesForAccess = FeaturesForAccessUntyped as unknown as ComponentType<{ initialData: Record<string, unknown>; setShowFeatures: (open: boolean) => void }>;

/* ---- the server's answers ------------------------------------------------------------ */

/** The sentence an answer carries, as text, or "". The API answers in two
    envelopes: `{ data: { message } }` and `{ message }`. */
export const messageOf = (answer: unknown): string => {
  const said = (answer as { data?: { message?: unknown }; message?: unknown } | null | undefined)?.data?.message ?? (answer as { message?: unknown } | null | undefined)?.message;
  return typeof said === "string" ? said : "";
};

/* ---- actions ------------------------------------------------------------------------- */

/** `PUT admin/plan/change-status/:uuid/:status` */
export const updatePlanStatus = updatePlanStatusUntyped as unknown as (input: { id: string; status: string }) => Promise<unknown>;
/** `DELETE admin/plan/delete/:uuid` */
export const deletePlan = deletePlanUntyped as unknown as (uuid: string) => Promise<unknown>;

/** `POST admin/addon/list` */
export const addonList = addonListUntyped as unknown as (input: { page: number; limit: number; search?: string }) => Promise<unknown>;
/** `POST admin/addon/upsert` */
export const upsertAddon = upsertAddonUntyped as unknown as (payload: AddonPayload) => Promise<unknown>;
/** `PUT admin/addon/change-status/:uuid/:status` */
export const changeAddonStatus = changeAddonStatusUntyped as unknown as (input: { uuid: string; status: string }) => Promise<unknown>;
/** `DELETE admin/addon/delete/:uuid` */
export const deleteAddon = deleteAddonUntyped as unknown as (uuid: string) => Promise<unknown>;

/** `POST admin/company-ops/plan` */
export const companyOpsPlan = companyOpsPlanUntyped as unknown as (input: PlanChangeBody, silent?: boolean) => Promise<unknown>;
