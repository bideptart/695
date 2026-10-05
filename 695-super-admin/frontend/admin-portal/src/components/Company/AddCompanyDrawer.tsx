//@ts-nocheck
import { yupResolver } from "@hookform/resolvers/yup";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import TextInput from "../TextInput";
import CustomSelect from "../CustomSelect";
import PhoneNumberInput from "@/Widgets/PhoneInput";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { showSuccessToast } from "@/Widgets/Toaster";
import { createCompany, calculateTax } from "./action";
import { PLAN_OPTIONS, PLAN_TYPE_WEIGHT_MAP } from "@/constants";
import { usePlanList } from "@/hooks/usePlanlist";
import CommonButton from "../CommonButton";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "@/services/redux/drawerSlice";
import validationSchema from "./schema";
import SwitchButton from "@/Widgets/SwitchButton";
import { LICENSE_OPTIONS } from "./constant";
import { BUTTON_PAD, FIELD_PAD } from "./ManageCompanyDrawer";
import { Country, State, City } from 'country-state-city';
import Countries from "@/data/countries.json";

const initialValues = {
  first_name: "",
  last_name: "",
  phone: "",
  email: "",
  plan: {},
  license: { label: "1", value: 1 },
  plan_duration: {},
  company_name: "",
  company_address: "",
  company_suite: "",
  company_country: {
    label: "",
    value: "",
  },
  company_state: {
    label: "",
    value: "",
  },
  company_city: {
    label: "",
    value: "",
  },
  timezone: {
    label: "",
    value: "",
  },
  company_postal_code: "",
  direct_payment: false,
};

const PLAN_TYPE_MAP: Record<string, string> = {
  monthly: "MONTHLY",
  quarter: "QUARTERLY",
  sixMonth: "SIX_MONTH",
  year: "YEARLY",
};

const AddCompanyDrawer = () => {
  const { data: planList } = usePlanList();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [timezones, setTimezones] = useState([]);

  const {
    handleSubmit,
    watch,
    setValue,
    getValues,
    register,
    formState: { errors },
  } = useForm({
    defaultValues: initialValues,
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  const { mutate: mutateCompany, isPending } = useMutation({
    mutationFn: createCompany,
    onSuccess: () => {
      showSuccessToast("Company created successfully");
      queryClient.invalidateQueries({ queryKey: ["getCompanyList"] });
      dispatch(setCloseDrawer());
    },
  });

  const watchPlan = watch("plan");
  const watchPlanDuration = watch("plan_duration");
  const apiPlanType = PLAN_TYPE_MAP[watchPlanDuration?.value];
  const [watchedCountry, watchedState] = watch([
    'company_country',
    'company_state',
    'company_city',
    'timezone',
  ]);
  const matchedCost = watchPlan?.cost?.find(
    (item) => item.type === apiPlanType
  );
  const countryOptions = Country.getAllCountries()?.map((c) => ({
    label: c.name,
    value: c.isoCode,
  }));

  const stateOptions = watchedCountry?.value
    ? State.getStatesOfCountry(watchedCountry?.value)?.map((s) => ({
      label: s.name,
      value: s.isoCode,
    }))
    : [];

  const cityOptions =
    watchedCountry?.value && watchedState?.value
      ? City.getCitiesOfState(watchedCountry?.value, watchedState?.value)?.map((c) => ({
        label: c.name,
        value: c.name,
      }))
      : [];

  const timezoneOptions = timezones?.map((tz) => ({
    label: tz.zoneName,
    value: tz.zoneName,
  }));

  const handleSubmitForm = async (data) => {
    const { plan, direct_payment, license, timezone, ...rest } = data;
    let tax_calculation_id = "";
    if (direct_payment) {
      try {
        const taxPayload = {
          plan_uuid: watchPlan?.uuid || "",
          licenses: Number(license?.value) || 1,
          plan_duration: PLAN_TYPE_WEIGHT_MAP[data?.plan_duration?.value],
          line1: data?.company_address || "",
          country: data?.company_country?.value || "",
          state: data?.company_state?.value || "",
          ...(data?.company_city?.value ? { city: data?.company_city?.value || "" } : {}),
          postal_code: data?.company_postal_code || "",
          type: "SIGNUP",
        };
        const taxRes = await calculateTax(taxPayload);
        tax_calculation_id = taxRes?.data?.result?.tax_calculation_id || "";
      } catch {
        return;
      }
    }
    const payload = {
      ...rest,
      company_country: data?.company_country?.value || "",
      company_state: data?.company_state?.value || '',
      company_city: data?.company_city?.value || '',
      timezone: timezone?.value || '',
      licenses: Number(license?.value) || 1,
      is_trial: "N",
      plan_uuid: watchPlan?.uuid || "",
      is_direct: direct_payment ? "N" : "Y",
      plan_duration: PLAN_TYPE_WEIGHT_MAP[data?.plan_duration?.value],
      ...(direct_payment ? { tax_calculation_id } : {}),
    };
    mutateCompany(payload);
  };

  useEffect(() => {
    if (!watchedCountry?.value) {
      setTimezones([]);
      setValue("timezone", { label: "", value: "" });
      return;
    }

    const countryData = Countries?.find(
      (c) => c?.isoCode === watchedCountry?.value
    );
    const tzList = countryData?.timezones || [];
    setTimezones(tzList);

    if (tzList.length === 1) {
      setValue(
        "timezone",
        { label: tzList[0].zoneName, value: tzList[0].zoneName },
        { shouldValidate: true }
      );
    } else {
      /* The timezone as it stands now (react-hook-form's own copy, read here rather than watched). */
      const currentTz = getValues("timezone");
      const exists = tzList.some((tz) => tz.zoneName === currentTz?.value);
      if (!exists) {
        setValue("timezone", { label: "", value: "" });
      }
    }
  }, [watchedCountry?.value, getValues, setValue]);

  useEffect(() => {
    if (!watchedCountry?.value) return;

    const noStates = stateOptions?.length === 0;
    const noCities = cityOptions?.length === 0;

    if (noStates) {
      setValue(
        'company_state',
        { label: 'N/A', value: '' },
        { shouldDirty: false, shouldValidate: false },
      );
    }
    if (noCities) {
      setValue(
        'company_city',
        { label: 'N/A', value: '' },
        { shouldDirty: false, shouldValidate: false },
      );
    }
  }, [watchedCountry?.value, stateOptions?.length, cityOptions?.length, setValue]);
  /* Inputs and buttons at their own size at every width (the shared ones size
     themselves by breakpoints this build does not have below 640px). */
  const field = { padding: FIELD_PAD };
  const select = { padding: "px-3 py-2" };
  const row = "flex flex-col gap-4 sm:flex-row";

  /* One scroll area for the form, the heading above it and Continue docked
     below it - in sight on a short screen, never under the fold. */
  return (
    <form onSubmit={handleSubmit(handleSubmitForm)} className="flex h-full min-h-0 flex-col" data-testid="add-company">
      {/* The drawer has no title bar: this is its heading, clear of Close. */}
      <div className="shrink-0 border-b border-grey-300 py-3 pl-4 pr-14 sm:pl-5">
        <h2 className="text-lg! font-semibold leading-7 text-secondary">Add company</h2>
        <p className="text-[12.5px] text-grey-700">Who will hold the account, the company, and its plan.</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4 sm:px-5" data-testid="drawer-scroll">
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" aria-labelledby="add-company-contact">
            <div className="flex flex-col gap-0.5">
              <h3 id="add-company-contact" className="text-base! font-semibold text-secondary">
                Contact Information
              </h3>
              <p className="text-[13px] text-grey-800">Please enter all your contact information in the fields provided below</p>
            </div>
            <div className={row}>
              <TextInput placeholder="Enter first name" label="First Name" {...register("first_name")} error={errors?.first_name?.message} mainClasses="w-full" {...field} />
              <TextInput placeholder="Enter last name" label="Last Name" {...register("last_name")} mainClasses="w-full" error={errors?.last_name?.message} {...field} />
            </div>
            <div className={row}>
              <PhoneNumberInput
                label="Mobile Number for verification purpose"
                error={errors?.phone?.message}
                value={watch("phone")}
                onChange={(value) => setValue("phone", value, { shouldValidate: true })}
                inputHeight="34px"
                extraClasses="w-full"
              />
              <TextInput placeholder="Enter email" label="Email Address" mainClasses="w-full" {...register("email")} error={errors?.email?.message} {...field} />
            </div>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="add-company-company">
            <h3 id="add-company-company" className="text-base! font-semibold text-secondary">
              Company Information
            </h3>
            <TextInput placeholder="Enter company name" label="Company Name" {...register("company_name")} error={errors?.company_name?.message} {...field} />
            <TextInput placeholder="Enter company address" label="Company Address" {...register("company_address")} error={errors?.company_address?.message} {...field} />
            <TextInput placeholder="Enter company suite" label="Apt/Suite" {...register("company_suite")} error={errors?.company_suite?.message} {...field} />
            <div className={row}>
              <CustomSelect
                options={
                  countryOptions?.map((item) => ({
                    label: item?.label,
                    value: item?.value,
                  }))
                }
                onChange={(value) => {
                  setValue("company_country", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("company_country")}
                isSearch={true}
                error={errors?.company_country?.message}
                label="Country"
                threshold={0}
                {...select}
              />
              <CustomSelect
                options={
                  stateOptions?.map((item) => ({
                    label: item?.label,
                    value: item?.value,
                  }))
                }
                onChange={(value) => {
                  setValue("company_state", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("company_state")}
                isSearch={true}
                error={errors?.company_state?.message}
                label="State"
                threshold={0}
                {...select}
              />
            </div>
            <div className={row}>
              <CustomSelect
                options={
                  cityOptions?.map((item) => ({
                    label: item?.label,
                    value: item?.value,
                  }))
                }
                onChange={(value) => {
                  setValue("company_city", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("company_city")}
                isSearch={true}
                error={errors?.company_city?.message}
                label="City"
                threshold={0}
                {...select}
              />
              <TextInput placeholder="Enter postal code" label="Postal Code" {...register("company_postal_code")} error={errors?.company_postal_code?.message} mainClasses="w-full" {...field} />
            </div>
            <div className={row}>
              <CustomSelect
                options={
                  timezoneOptions?.map((item) => ({
                    label: item?.label,
                    value: item?.value,
                  }))
                }
                onChange={(value) => {
                  setValue("timezone", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("timezone")}
                isSearch={true}
                error={errors?.timezone?.message}
                label="Timezone"
                placeholder="Select timezone"
                threshold={0}
                {...select}
              />
              <div className="hidden w-full sm:block" />
            </div>
          </section>

          <section className="flex flex-col gap-3" aria-labelledby="add-company-plan">
            <h3 id="add-company-plan" className="text-base! font-semibold text-secondary">
              Plan Information
            </h3>
            <div className="flex gap-3">
              <CustomSelect
                options={
                  planList?.map((item) => ({
                    label: item?.plan_name,
                    value: item?.uuid,
                    ...item,
                  }))
                }
                onChange={(value) => {
                  setValue("plan", value, {
                    shouldValidate: true,
                  });
                }}
                error={errors?.plan?.message}
                value={watch("plan")}
                isSearch={true}
                label="Plan"
                threshold={200}
                {...select}
              />
              <CustomSelect
                options={
                  PLAN_OPTIONS?.map((item) => ({
                    label: item?.label,
                    value: item?.value,
                  }))
                }
                onChange={(value) => {
                  setValue("plan_duration", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("plan_duration")}
                isSearch={true}
                label="Plan Duration"
                error={errors?.plan_duration?.message}
                threshold={200}
                {...select}
              />
            </div>
            {watchPlan?.value && watchPlanDuration?.value && (
              <div className="flex gap-3 divide-x divide-grey-300">
                <small className="pr-3">Discounted Cost: ${matchedCost?.discount_price}</small>
                <small>Original Cost: ${matchedCost?.original_price}</small>
              </div>
            )}
            <div className="flex w-full flex-wrap items-end gap-3">
              <CustomSelect
                options={LICENSE_OPTIONS}
                onChange={(value) => {
                  setValue("license", value, {
                    shouldValidate: true,
                  });
                }}
                value={watch("license")}
                label="License"
                error={errors?.license?.message}
                threshold={200}
                mainWidth="w-full sm:w-1/2"
                {...select}
              />
              <div className="flex items-end gap-2 pb-2.5">
                <small>Add Directly</small>
                <SwitchButton onChange={(e) => setValue("direct_payment", e.target.checked)} />
                <small>Get Payment link</small>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Docked: in sight however far the form is scrolled. */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-grey-300 bg-white px-4 py-3 shadow-[0_-10px_18px_-16px_rgba(16,24,40,0.45)] sm:px-5" data-testid="action-bar">
        {isPending ? (
          <p className="mr-auto text-[12px] text-grey-700" id="add-company-why">
            Creating the company…
          </p>
        ) : null}
        <CommonButton
          submitText={"Cancel"}
          btnType="button"
          bgColor="bg-white"
          border="border-primary"
          hoverBgColor="hover:bg-primary/90"
          textColor="text-primary"
          extraClasses="hover:text-white"
          contentClasses="flex-row-reverse"
          padding={BUTTON_PAD}
          onClick={() => dispatch(setCloseDrawer())}
        />
        <button
          disabled={isPending}
          type="submit"
          aria-describedby={isPending ? "add-company-why" : undefined}
          className="rounded-lg border border-primary bg-primary px-6 py-2 text-sm font-semibold text-white shadow-md shadow-secondary/5 hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? "Please wait..." : "Continue"}
        </button>
      </div>
    </form>
  );
};

export default AddCompanyDrawer;
