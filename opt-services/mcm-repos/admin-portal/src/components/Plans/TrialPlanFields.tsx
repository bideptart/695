// @ts-nocheck
/* One service's country list, with a "Check rates" button that only lights up
   once there is something to check. Used three times in the drawer: calls,
   SMS/MMS and fax. */
import React, { useState } from "react";
import CountryData from "../../data/country.json";
import MultiSelect from "@/Widgets/MultiSelect";
import { Dialog } from "@/Widgets";
import RateDetails from "./rateDetails";
type Props = {
  formInstance: any;
  viewBtn: boolean,
  PLAN_FILEDS: any,
  countries?: any[],
  type?: string | string[],
  rateCardId?: string | Record<string, string>
};

const PlanFields = ({ formInstance, PLAN_FILEDS, viewBtn, countries, type, rateCardId }: Props) => {
  const { watch, setValue, errors } = formInstance;
  const creditField = PLAN_FILEDS?.creditField;
  const [costData, setCostData] = useState({
    costModal: false,
    costDataDetails: [],
  });
  const selectedCount = PLAN_FILEDS?.fields?.reduce((sum, field) => sum + (watch(field.name)?.length || 0), 0) || 0;

  return (
    <div className="flex w-full flex-col gap-2">
      {PLAN_FILEDS?.title ? <h6 className="text-sm font-semibold text-secondary">{PLAN_FILEDS.title}</h6> : null}

      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        {PLAN_FILEDS?.fields.map((field) => (
          <div key={field.name} className="min-w-0">
            <MultiSelect
              isSearch
              isSearchOnLabel
              label={field.label}
              placeholder={field.placeholder}
              isValueShown
              options={CountryData?.map((item) => ({
                label: item?.countryname,
                value: item?.countryprefix,
              }))}
              selectedOptions={watch(field.name)}
              onChange={(value) => {
                setValue(field.name, value, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
              value={watch(field.name)}
              error={errors?.[field.name]?.message}
            />
            {errors?.[field.name]?.message ? (
              <p role="alert" className="mt-1 text-[12px] leading-snug text-red">
                {errors[field.name].message}
              </p>
            ) : null}
          </div>
        ))}
        <button
          type="button"
          disabled={!viewBtn}
          title={!viewBtn ? "Choose at least one country and a rate card to check rates" : undefined}
          onClick={() => setCostData({ costModal: true, costDataDetails: [] })}
          className="h-[38px] whitespace-nowrap rounded-lg border border-primary bg-white px-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-grey-400 disabled:text-grey-500 disabled:hover:bg-white"
        >
          Check rates{selectedCount ? ` · ${selectedCount} ${selectedCount === 1 ? "country" : "countries"}` : ""}
        </button>
      </div>
      {creditField ? (
        <Dialog
          show={!!costData?.costModal}
          hideSubmit
          showCloseIcon
          onCloseText="Close"
          mainClass="w-2/4"
          title={PLAN_FILEDS?.rateTitle}
          onClose={() =>
            setCostData({
              costModal: false,
              costDataDetails: [],
            })
          }
        >
          <RateDetails
            formInstance={formInstance}
            countries={countries}
            type={type}
            rateCardId={rateCardId}
          />
        </Dialog>
      ) : null}
    </div>
  );
};

export default PlanFields;
