//@ts-nocheck
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { yupResolver } from "@hookform/resolvers/yup";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import CustomSelect from "../CustomSelect";
import FullPageLoader from "../FullPageLoader";
import Checkbox from "@/Widgets/Checkbox";
import { showSuccessToast } from "@/Widgets/Toaster";
import { upsertAddon } from "./action";
import { addonSchema } from "./schema";
import { PER_OPTIONS, PurchasableOptions, OverrideStateOptions, addonInitialState, ADDON_STATUS } from "./constant";
import { usePlanList } from "../../hooks/usePlanlist";
import { productLineLabel } from "../Plans/constant";

/* A drawer built the same way Carrier/UpsertCarrier.tsx is: react-hook-form
   + yupResolver, setValue population on edit, a create/update branch in
   onSubmit. The one addition Carrier does not need - the per-plan override
   picker - is plain component state rather than a react-hook-form field,
   since it manages a dynamic, variable-length set of rows rather than a
   single value; it is folded into the payload at submit time. */

const ErrorText = ({ message }: { message?: string }) => (message ? <p className="mt-1 text-[12px] text-red">{message}</p> : null);

type OverrideRow = {
  plan: { label: string; value: string };
  state: { label: string; value: string };
  override_price: string;
};

const UpsertAddOn = ({ initialData = null }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [showLoader, setShowLoader] = useState(false);
  const [overrides, setOverrides] = useState<OverrideRow[]>([]);

  const {
    register,
    watch,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm({
    defaultValues: addonInitialState,
    resolver: yupResolver(addonSchema),
  });

  const { data: planRows } = usePlanList();

  const { mutateAsync: mutateUpsert } = useMutation({
    mutationFn: upsertAddon,
    onSuccess: () => {
      setShowLoader(false);
      queryClient.invalidateQueries({ queryKey: ["addonList"] });
      showSuccessToast(initialData?.uuid ? "Add-on updated successfully" : "Add-on created successfully");
      dispatch(setCloseDrawer());
    },
    onError: () => setShowLoader(false),
  });

  useEffect(() => {
    if (!initialData) return;
    setValue("addon_key", initialData?.addon_key || "");
    setValue("name", initialData?.name || "");
    setValue("price", initialData?.price ?? "");
    setValue("setup_fee", initialData?.setup_fee ?? 0);
    setValue("per", PER_OPTIONS.find((o) => o.value === initialData?.per) || PER_OPTIONS[0]);
    setValue("max_qty", initialData?.max_qty ?? 0);
    setValue("purchasable", PurchasableOptions.find((o) => o.value === (Number(initialData?.purchasable) === 1)) || PurchasableOptions[0]);
    setValue("reason", initialData?.reason || "");
    setValue("entitlement_key", initialData?.entitlement_key || "");
    setValue("grants", initialData?.grants ? JSON.stringify(initialData.grants) : "");
    setValue("sort_order", initialData?.sort_order ?? 0);
    setValue("is_active", initialData?.status !== ADDON_STATUS.DEACTIVE);

    const rows: OverrideRow[] = Array.isArray(initialData?.plan_overrides)
      ? initialData.plan_overrides
          .map((o) => {
            const plan = planRows?.find((p) => p?.uuid === o?.plan_uuid);
            if (!plan) return null;
            return {
              plan: { label: `${productLineLabel(plan?.product_line)} · ${plan?.tier || plan?.plan_name} · ${plan?.plan_name}`, value: plan.uuid },
              state: OverrideStateOptions.find((s) => s.value === o?.state) || OverrideStateOptions[0],
              override_price: o?.override_price ?? "",
            };
          })
          .filter(Boolean)
      : [];
    setOverrides(rows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, planRows]);

  const isPurchasable = watch("purchasable")?.value !== false;
  const planOptions = (planRows || [])
    .filter((p) => !overrides.some((o) => o.plan.value === p.uuid))
    .map((p) => ({ label: `${productLineLabel(p?.product_line)} · ${p?.tier || p?.plan_name} · ${p?.plan_name}`, value: p.uuid }));

  const addOverrideRow = (plan: { label: string; value: string } | null) => {
    if (!plan) return;
    setOverrides((prev) => [...prev, { plan, state: OverrideStateOptions[0], override_price: "" }]);
  };
  const updateOverrideRow = (index: number, patch: Partial<OverrideRow>) => {
    setOverrides((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  const removeOverrideRow = (index: number) => {
    setOverrides((prev) => prev.filter((_, i) => i !== index));
  };

  const onSubmit = async (data) => {
    let grants = null;
    if (data.grants && String(data.grants).trim()) {
      try {
        grants = JSON.parse(data.grants);
      } catch {
        return; // yup lets this through as an optional string; a malformed
        // JSON body here is caught by simply not submitting rather than a
        // confusing server-side 422 - the field is advanced/optional.
      }
    }

    const payload = {
      addon_key: String(data.addon_key || "").trim().toLowerCase(),
      name: String(data.name || "").trim(),
      price: Number(data.price),
      setup_fee: Number(data.setup_fee) || 0,
      per: data.per?.value,
      max_qty: Number(data.max_qty) || 0,
      purchasable: data.purchasable?.value !== false,
      reason: String(data.reason || "").trim(),
      entitlement_key: String(data.entitlement_key || "").trim() || null,
      grants,
      sort_order: Number(data.sort_order) || 0,
      status: data.is_active === false ? ADDON_STATUS.DEACTIVE : ADDON_STATUS.ACTIVE,
      plan_overrides: overrides.map((row) => ({
        plan_uuid: row.plan.value,
        state: row.state.value,
        override_price: row.override_price === "" ? null : Number(row.override_price),
      })),
      ...(initialData?.uuid && { uuid: initialData.uuid }),
    };

    setShowLoader(true);
    try {
      await mutateUpsert(payload);
    } catch (error) {
      console.error(error);
    } finally {
      setShowLoader(false);
    }
  };

  return (
    <>
      {showLoader && <FullPageLoader />}
      <form className="flex h-[calc(100vh-8rem)] flex-col" onSubmit={handleSubmit(onSubmit)} noValidate>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-canvas px-5 py-4">
          <section className="rounded-xl border border-hairline bg-white p-4">
            <h3 className="mb-3 text-[15px] font-semibold text-secondary">Basics</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <TextInput
                  label="Key"
                  {...register("addon_key")}
                  placeholder="e.g. international"
                  disabled={!!initialData?.uuid}
                  error={errors?.addon_key?.message}
                />
                <ErrorText message={errors?.addon_key?.message} />
                {initialData?.uuid ? <p className="mt-1 text-[12px] text-grey-600">Fixed once created - this is what a company's held add-on stays linked to.</p> : null}
              </div>
              <div>
                <TextInput label="Name" {...register("name")} placeholder="e.g. International calling pool" error={errors?.name?.message} />
                <ErrorText message={errors?.name?.message} />
              </div>
              <div>
                <TextInput label="Price" type="number" step="0.01" {...register("price")} placeholder="0.00" error={errors?.price?.message} />
                <ErrorText message={errors?.price?.message} />
              </div>
              <div>
                <TextInput label="Set-up fee (one-off)" type="number" step="0.01" {...register("setup_fee")} placeholder="0.00" error={errors?.setup_fee?.message} />
                <ErrorText message={errors?.setup_fee?.message} />
              </div>
              <div>
                <CustomSelect label="Unit" options={PER_OPTIONS} value={watch("per")} onChange={(value) => setValue("per", value || PER_OPTIONS[0])} hideCloseIcon error={errors?.per?.value?.message} />
                <ErrorText message={errors?.per?.value?.message} />
              </div>
              <div>
                <TextInput label="Maximum quantity (0 = no limit)" type="number" {...register("max_qty")} placeholder="0" error={errors?.max_qty?.message} />
                <ErrorText message={errors?.max_qty?.message} />
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-hairline bg-white p-4">
            <h3 className="mb-3 text-[15px] font-semibold text-secondary">Availability</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex items-center">
                <Checkbox label="Add-on is active" description="Off: hidden from the billing add-ons screen and cannot be bought. Companies who already hold it keep it." {...register("is_active")} />
              </div>
              <div>
                <CustomSelect label="Purchasable here" options={PurchasableOptions} value={watch("purchasable")} onChange={(value) => setValue("purchasable", value || PurchasableOptions[0])} hideCloseIcon />
              </div>
              {!isPurchasable ? (
                <div>
                  <TextInput label="Reason shown to the admin" {...register("reason")} placeholder="e.g. Bought on the Numbers page." error={errors?.reason?.message} />
                  <ErrorText message={errors?.reason?.message} />
                </div>
              ) : null}
            </div>
          </section>

          <section className="rounded-xl border border-hairline bg-white p-4">
            <h3 className="text-[15px] font-semibold text-secondary">Included on these plans</h3>
            <p className="mt-1 text-[12px] text-grey-600">
              Every plan not listed here sells this add-on at the price above. Mark a plan Included to bundle it free, or Not
              available to hide it entirely on that plan.
            </p>
            <div className="mt-3">
              <CustomSelect
                placeholder="Add a plan..."
                options={planOptions}
                value={null}
                onChange={(value) => addOverrideRow(value)}
                isSearch
                threshold={0}
                hideCloseIcon
              />
            </div>
            {overrides.length ? (
              <div className="mt-3 flex flex-col gap-2">
                {overrides.map((row, index) => (
                  <div key={row.plan.value} className="grid grid-cols-1 items-center gap-2 rounded-lg border border-hairline bg-grey-100/60 p-2 sm:grid-cols-[1fr_1fr_auto_auto]">
                    <span className="truncate text-[13px] font-medium text-grey-900" title={row.plan.label}>
                      {row.plan.label}
                    </span>
                    <CustomSelect options={OverrideStateOptions} value={row.state} onChange={(value) => updateOverrideRow(index, { state: value || OverrideStateOptions[0] })} hideCloseIcon />
                    {row.state.value === "ADD_ON" ? (
                      <TextInput
                        placeholder="Base price"
                        type="number"
                        step="0.01"
                        value={row.override_price}
                        onChange={(e) => updateOverrideRow(index, { override_price: e.target.value })}
                      />
                    ) : (
                      <span />
                    )}
                    <button type="button" className="rounded-md px-2 py-1 text-[12px] font-semibold text-red hover:bg-red/10" onClick={() => removeOverrideRow(index)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-hairline bg-white p-4">
            <h3 className="mb-3 text-[15px] font-semibold text-secondary">Advanced</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <TextInput label="Entitlement key (optional)" {...register("entitlement_key")} placeholder="e.g. advance_call_management.access.TRANSCRIPTION" />
                <p className="mt-1 text-[12px] text-grey-600">The dotted path in a company's feature tree this add-on switches on, if any.</p>
              </div>
              <div>
                <TextInput label="Grants (optional JSON)" {...register("grants")} placeholder='e.g. {"intl_pool_minutes": 2000}' />
                <p className="mt-1 text-[12px] text-grey-600">A numeric allowance this add-on grants, if any.</p>
              </div>
            </div>
          </section>
        </div>

        <div className="flex justify-end gap-2 border-t border-hairline bg-white px-5 py-3">
          <button type="button" className="rounded-lg border border-grey-400 bg-white px-3.5 py-2 text-sm font-semibold text-grey-800" onClick={() => dispatch(setCloseDrawer())}>
            Cancel
          </button>
          <button type="submit" className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white">
            {initialData?.uuid ? "Update" : "Save"}
          </button>
        </div>
      </form>
    </>
  );
};

export default UpsertAddOn;
