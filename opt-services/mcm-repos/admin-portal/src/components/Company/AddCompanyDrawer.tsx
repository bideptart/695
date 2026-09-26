//@ts-nocheck
import { yupResolver } from "@hookform/resolvers/yup";
import React, { useEffect, useState } from "react";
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
import { useGeo } from "@/lib/useGeo";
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
  /* The 7.7 MB country/state/city data, fetched on first use rather than
     linked into the main bundle. Empty lists until it lands. */
  const { geo } = useGeo();
  const { data: planList } = usePlanList();
  const dispatch = useDispatch();
  const queryClient = useQueryClient();
  const [timezones, setTimezones] = useState<any[]>([]);

  const {
    handleSubmit,
    watch,
    setValue,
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

  const watchPlan: any = watch("plan");
  const watchPlanDuration = watch("plan_duration");
  const apiPlanType: any = PLAN_TYPE_MAP[watchPlanDuration?.value];
  const [watchedCountry, watchedState, watchedCity, watchedTimezone] = watch([
    'company_country',
    'company_state',
    'company_city',
    'timezone',
  ]);
  const matchedCost = watchPlan?.cost?.find(
    (item) => item.type === apiPlanType
  );
  const countryOptions = geo?.Country.getAllCountries()?.map((c) => ({
    label: c.name,
    value: c.isoCode,
  }));

  const stateOptions = watchedCountry?.value
    ? geo?.State.getStatesOfCountry(watchedCountry?.value)?.map((s) => ({
      label: s.name,
      value: s.isoCode,
    }))
    : [];

  const cityOptions =
    watchedCountry?.value && watchedState?.value
      ? geo?.City.getCitiesOfState(watchedCountry?.value, watchedState?.value)?.map((c) => ({
        label: c.name,
        value: c.name,
      }))
      : [];

  const timezoneOptions = timezones?.map((tz: any) => ({
    label: tz.zoneName,
    value: tz.zoneName,
  }));

  const handleSubmitForm = async (data: any) => {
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
      } catch (err) {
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
      (c: any) => c?.isoCode === watchedCountry?.value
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
      const currentTz = watchedTimezone;
      const exists = tzList.some((tz: any) => tz.zoneName === currentTz?.value);
      if (!exists) {
        setValue("timezone", { label: "", value: "" });
      }
    }
  }, [watchedCountry?.value]);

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
  }, [watchedCountry?.value, stateOptions?.length, cityOptions?.length]);
  return (
    <form
      onSubmit={handleSubmit(handleSubmitForm)}
      className="pt-2 sm:min-h-[calc(100vh_-_6rem)] xs:min-h-0 flex flex-col justify-center items-center h-screen"
    >
      <div className="flex flex-col w-full gap-2 py-3 h-full">
        <div className="flex flex-col gap-2 px-3">
          <h3 className="text-lg! text-secondary font-semibold">
            Contact Information
          </h3>
          <h6 className="text-base text-grey-800 font-normal">
            Please enter all your contact information in the fields provided
            below
          </h6>
        </div>
        <div className="flex flex-col justify-between gap-2 px-3 w-full h-full">
          <div className="flex flex-col gap-2 w-full h-full max-h-[calc(100vh_-_9rem)] overflow-y-auto">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-4">
                <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                  <TextInput
                    placeholder="Enter first name"
                    label="First Name"
                    {...register("first_name")}
                    error={errors?.first_name?.message}
                    mainClasses="w-full"
                  />
                  <TextInput
                    placeholder="Enter last name"
                    label="Last Name"
                    {...register("last_name")}
                    mainClasses="w-full"
                    error={errors?.last_name?.message}
                  />
                </div>
                <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                  <PhoneNumberInput
                    label="Mobile Number for verification purpose"
                    error={errors?.phone?.message}
                    value={watch("phone")}
                    onChange={(value) =>
                      setValue("phone", value, { shouldValidate: true })
                    }
                    inputHeight="34px"
                    extraClasses="w-full"
                  />
                  <TextInput
                    placeholder="Enter email"
                    label="Email Address"
                    mainClasses="w-full"
                    {...register("email")}
                    error={errors?.email?.message}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex flex-col">
                <h3 className="text-lg! text-secondary font-semibold">
                  Company Information
                </h3>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-3">
                  <TextInput
                    placeholder="Enter company name"
                    label="Company Name"
                    {...register("company_name")}
                    error={errors?.company_name?.message}
                  />
                  <TextInput
                    placeholder="Enter company address"
                    label="Company Address"
                    {...register("company_address")}
                    error={errors?.company_address?.message}
                  />
                  <TextInput
                    placeholder="Enter company suite"
                    label="Apt/Suite"
                    {...register("company_suite")}
                    error={errors?.company_suite?.message}
                  />
                  <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                    <CustomSelect
                      options={
                        countryOptions?.map((item: any) => ({
                          label: item?.label,
                          value: item?.value,
                        })) as any
                      }
                      onChange={(value: any) => {
                        setValue("company_country", value, {
                          shouldValidate: true,
                        });
                      }}
                      value={watch("company_country") as any}
                      isSearch={true}
                      error={errors?.company_country?.message}
                      label="Country"
                      threshold={0}
                    />
                    <CustomSelect
                      options={
                        stateOptions?.map((item: any) => ({
                          label: item?.label,
                          value: item?.value,
                        })) as any
                      }
                      onChange={(value: any) => {
                        setValue("company_state", value, {
                          shouldValidate: true,
                        });
                      }}
                      value={watch("company_state") as any}
                      isSearch={true}
                      error={errors?.company_state?.message}
                      label="State"
                      threshold={0}
                    />

                  </div>
                  <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">

                    <CustomSelect
                      options={
                        cityOptions?.map((item: any) => ({
                          label: item?.label,
                          value: item?.value,
                        })) as any
                      }
                      onChange={(value: any) => {
                        setValue("company_city", value, {
                          shouldValidate: true,
                        });
                      }}
                      value={watch("company_city") as any}
                      isSearch={true}
                      error={errors?.company_city?.message}
                      label="City"
                      threshold={0}
                    />
                    <TextInput
                      placeholder="Enter postal code"
                      label="Postal Code"
                      {...register("company_postal_code")}
                      error={errors?.company_postal_code?.message}
                      mainClasses="w-full"
                    />
                  </div>
                  <div className="flex sm:gap-4 xs:gap-5 sm:flex-row xs:flex-col">
                    <CustomSelect
                      options={
                        timezoneOptions?.map((item: any) => ({
                          label: item?.label,
                          value: item?.value,
                        })) as any
                      }
                      onChange={(value: any) => {
                        setValue("timezone", value, {
                          shouldValidate: true,
                        });
                      }}
                      value={watch("timezone") as any}
                      isSearch={true}
                      error={errors?.timezone?.message}
                      label="Timezone"
                      placeholder="Select timezone"
                      threshold={0}
                    />
                    <div className="w-full sm:block hidden" />
                  </div>
                  <div className="flex gap-3 flex-col">
                    <h3 className="text-lg! text-secondary font-semibold">
                      Plan Information
                    </h3>
                    <div className="flex gap-3">
                      <CustomSelect
                        options={
                          planList?.map((item: any) => ({
                            label: item?.plan_name,
                            value: item?.uuid,
                            ...item,
                          })) as any
                        }
                        onChange={(value) => {
                          setValue("plan", value, {
                            shouldValidate: true,
                          });
                        }}
                        error={errors?.plan?.message}
                        value={watch("plan") as any}
                        isSearch={true}
                        label="Plan"
                        threshold={200}
                      />
                      <CustomSelect
                        options={
                          PLAN_OPTIONS?.map((item: any) => ({
                            label: item?.label,
                            value: item?.value,
                          })) as any
                        }
                        onChange={(value) => {
                          setValue("plan_duration", value, {
                            shouldValidate: true,
                          });
                        }}
                        value={watch("plan_duration") as any}
                        isSearch={true}
                        label="Plan Duration"
                        error={errors?.plan_duration?.message}
                        threshold={200}
                      />
                    </div>
                    {watchPlan?.value && watchPlanDuration?.value && (
                      <div className="flex gap-3 divide-x divide-grey-300">
                        <small className="pr-3">
                          Discounted Cost: ${matchedCost?.discount_price}
                        </small>
                        <small>
                          Original Cost: ${matchedCost?.original_price}
                        </small>
                      </div>
                    )}
                    <div className="flex gap-3 w-full">
                      <CustomSelect
                        options={LICENSE_OPTIONS as any}
                        onChange={(value) => {
                          setValue("license", value, {
                            shouldValidate: true,
                          });
                        }}
                        value={watch("license") as any}
                        // isSearch={true}
                        label="License"
                        error={errors?.license?.message}
                        threshold={200}
                        mainWidth="w-1/2"
                      // extraClasses="w-full"
                      />
                      <div className="flex gap-2 items-end pb-2.5">
                        <small>Add Directly</small>
                        <SwitchButton
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                            setValue("direct_payment", e.target.checked)
                          }
                        />
                        <small>Get Payment link</small>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <CommonButton
              submitText={"Cancel"}
              btnType="button"
              bgColor="bg-white"
              border="border-primary"
              hoverBgColor="hover:bg-primary/90"
              textColor="text-primary"
              extraClasses="hover:text-white"
              contentClasses="flex-row-reverse"
              onClick={() => dispatch(setCloseDrawer())}
            />
            <button
              disabled={isPending}
              type="submit"
              className="text-white font-semibold py-2 px-6 min-h-11 rounded-lg bg-primary hover:bg-primary/90 shadow-secondary/5"
            >
              {isPending ? "Please wait..." : "Continue"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};

export default AddCompanyDrawer;
