import Tooltip from "@/components/Tooltip";
import { BillingPeriodProps } from "./type";
import { NoticeLine } from "@/assets/Icons";
import TextInput from "@/components/TextInput";
import React from "react";
import { billingPeriods } from "./constant";
function calculateDisc({
  monthly,
  duration,
  new_cost,
}: {
  monthly: number;
  duration: number;
  new_cost: number;
}) {
  if (!monthly || !duration || !new_cost || new_cost >= monthly * duration)
    return 0;

  const fullPrice = monthly * duration;
  const discount = ((fullPrice - new_cost) / fullPrice) * 100;
  //console.log(fullPrice, new_cost, discount);
  return Math.round(discount);
}

export const BillingPeriodComponent: React.FC<BillingPeriodProps> = ({
  formInstance,
}) => {
  const { register, setValue, watch, errors } = formInstance;
  // Base monthly cost is used for all discount calculations to match AddPlanDrawer logic
  const baseMonthlyPrice = watch("monthly_cost.original_price");

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {billingPeriods.map((period) => {
        const fieldPath = `${period.key}.discount_price`;
        const enabledPath = `${period.key}.discount_enabled`;
        const discountPath = `${period.key}.discount`;
        const originalPricePath = `${period.key}.original_price`;
        const watchDiscountEnabled = watch(`${enabledPath}`);
              

        return (
          <div key={period.key} className="flex flex-col gap-2">
            {errors?.[period.key]?.discount_price?.message && (
              <div className="flex justify-end">
                <Tooltip text={errors?.[period.key]?.discount_price?.message}>
                  <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                </Tooltip>
              </div>
            )}

            <div className="flex items-center gap-3">
              <input
                type="checkbox"
                {...register(`${enabledPath}`)}
                checked={watchDiscountEnabled}
                onChange={(e) => setValue(`${enabledPath}`, e.target.checked)}
              />

              <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                <TextInput
                  {...register(fieldPath)}
                  type="number"
                  placeholder={period.placeholder}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                    const value = Number(e.target.value);
                    setValue(enabledPath, value > 0);
                    setValue(fieldPath, value);
                    setValue(
                      discountPath,
                      calculateDisc({
                        monthly: baseMonthlyPrice,
                        duration: period.duration,
                        new_cost: value,
                      })
                    );
                  }}
                  onInput={(e: React.ChangeEvent<HTMLInputElement>) => {
                    e.target.value = e.target.value.replace(/\D/g, "");
                  }}
                  error={errors?.[period.key]?.discount_price?.message}
                  extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg rounded-r-none focus:ring-0"
                />
                <div className="bg-primary text-white flex items-center justify-center px-3 rounded-tr-lg rounded-br-lg font-bold whitespace-nowrap min-w-10">
                  <p>{period.suffix}</p>
                </div>
              </div>
            </div>

            <small className="text-end">{watch(discountPath) || 0}%</small>
          </div>
        );
      })}
    </div>
  );
};
