// @ts-nocheck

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

  return (
    <div className="flex flex-col w-full ">
      <h6 className="text-secondary flex items-center gap-1.5 font-semibold">
        {PLAN_FILEDS?.title}
      </h6>

      <div className="grid grid-cols-2 sm:gap-4 xs:gap-5">
        {PLAN_FILEDS?.fields.map((field) => (
          <div key={field.name} className="w-full">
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
          </div>
        ))}
        <div className="flex items-end justify-start">
          <button
            type="button"
            disabled={!viewBtn}
            title={!viewBtn ? "Select the required countries and rate cards to check rates" : undefined}
            onClick={() => setCostData({ costModal: true, costDataDetails: [] })}
            className="rounded-lg border border-primary bg-white px-3 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/5 disabled:cursor-not-allowed disabled:border-grey-400 disabled:text-grey-500 disabled:hover:bg-white"
          >
            Check Rates
          </button>
        </div>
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
