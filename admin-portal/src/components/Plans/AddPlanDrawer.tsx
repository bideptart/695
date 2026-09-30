//@ts-nocheck
import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import CommonButton from "../CommonButton";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { addFeatures } from "./action";
import { NoticeLine } from "../../assets/Icons";
import { ratesList } from "../Rates/action";
import MultiSelect from "../../Widgets/MultiSelect";
import { yupResolver } from "@hookform/resolvers/yup";
import Tooltip from "../Tooltip";
import { planValidationSchema } from "./schema";
import countryData from "../../data/country.json";
import { planInitialState, TrialPeriodOptions, PLAN_FIELDS, SMS_PLAN_FIELDS, FAX_PLAN_FIELDS, RATE_TYPE, TrialPlanOptions, DIDNumberTypeOptions } from "./constant";
import FeatureWithTrialTab from "./Features";
import SideDrawer from "../../Widgets/SideDrawer";
import PlanFields from "./TrialPlanFields";
import FormTextarea from "../FormTextArea";
import { INITIAL_FEATURES } from "@/constants";
import { showSuccessToast } from "@/Widgets/Toaster";

const normalizeFeaturePayload = (featurePayload, fallbackFeaturePayload) => {
  const selectedPayload = [featurePayload, fallbackFeaturePayload].find((payload) => payload?.plan_features && Object.keys(payload.plan_features).length);

  if (selectedPayload) {
    return selectedPayload;
  }

  return { plan_features: INITIAL_FEATURES };
};

const getTrialFlag = (value, trialPeriod = 0) => {
  const normalizedValue = typeof value === "string" ? value.toUpperCase() : value;

  if ([true, 1, "1", "Y", "YES"].includes(normalizedValue)) return 1;
  if ([false, 0, "0", "N", "NO"].includes(normalizedValue)) return 0;
  return Number(trialPeriod) > 0 ? 1 : 0;
};

const sanitizeTwoDecimalValue = (value = "") => {
  const sanitizedValue = String(value).replace(/[^\d.]/g, "");
  const [wholePart = "", ...decimalParts] = sanitizedValue.split(".");

  if (!sanitizedValue.includes(".")) {
    return wholePart;
  }

  return `${wholePart || "0"}.${decimalParts.join("").slice(0, 2)}`;
};

const toTwoDecimalNumber = (value) => Number(Number(value || 0).toFixed(2));

const mapCountryOptions = (countries = []) => {
  const countryValues = Array.isArray(countries) ? countries : [];

  return countryValues
    .map((item) => {
      const rawValue = typeof item === "object" ? (item?.country_prefix ?? item?.value) : item;
      const value = rawValue == null ? "" : String(rawValue);
      const matchedCountry = countryData.find((country) => String(country?.countryprefix) === value);

      if (!value) return null;

      return {
        label: (typeof item === "object" ? (item?.country_name ?? item?.label) : null) || matchedCountry?.countryname || value,
        value,
      };
    })
    .filter(Boolean);
};

const mapDIDNumberTypeOptions = (numberTypes = []) => {
  const typeValues = Array.isArray(numberTypes) ? numberTypes : [];

  return typeValues
    .map((item) => {
      const rawValue = typeof item === "object" ? item?.value : item;
      const matchedOption = DIDNumberTypeOptions.find((option) => option.value.toLowerCase() === String(rawValue || "").toLowerCase());

      return matchedOption || null;
    })
    .filter(Boolean);
};

const AddPlanDrawer = ({ initialData = null }) => {
  const dispatch = useDispatch();
  const queryClient = useQueryClient();

  const [showFeatures, setShowFeatures] = useState(false);
  const [payloadprop, setPayloadProp] = useState(() => normalizeFeaturePayload(initialData?.features, initialData?.trial_features));
  const hasSMSAccess = payloadprop?.plan_features?.messages?.access?.SMS || false;
  const hasFAXAccess = payloadprop?.plan_features?.messages?.access?.FAX || false;
  const hasAiChatAccess = payloadprop?.plan_features?.ai?.access?.CHAT || false;
  const hasAiVoiceAccess = payloadprop?.plan_features?.ai?.access?.VOICE || false;
  const {
    register,
    watch,
    setValue,
    reset,
    getValues,
    handleSubmit,
    trigger,
    formState: { errors },
  } = useForm({
    defaultValues: planInitialState,
    resolver: yupResolver(planValidationSchema(hasSMSAccess, hasFAXAccess, hasAiChatAccess, hasAiVoiceAccess)),
    context: {
      hasSMSAccess,
      hasFAXAccess,
      hasAiChatAccess,
      hasAiVoiceAccess,
    },
  });

  const formInstance = {
    register,
    watch,
    setValue,
    errors,
  };

  const { mutate: mutateAddFeatures, isPending: isPendingAddFeatures } = useMutation({
    mutationFn: addFeatures,
    onSuccess: (data) => {
      setShowFeatures(false);
      dispatch(setCloseDrawer());
      queryClient.invalidateQueries({ queryKey: ["planList"] });
      showSuccessToast(data?.data?.message || "Success");
    },
  });

  function calculateDisc({ monthly, duration, new_cost }: { monthly: number; duration: number; new_cost: number }) {
    if (!monthly || !duration || !new_cost || new_cost >= monthly * duration) return 0;

    const fullPrice = monthly * duration;
    const discount = ((fullPrice - new_cost) / fullPrice) * 100;
    return Math.round(discount);
  }

  const [monthlyCost, cost3Month, cost6Month, yearlyCost] = watch(["monthly_cost", "quarterly_cost", "six_month_cost", "yearly_cost"]);

  const watchMonthlyDiscount = monthlyCost?.discount_enabled;
  const watchQuarterlyDiscount = cost3Month?.discount_enabled;
  const watchSixMonthDiscount = cost6Month?.discount_enabled;
  const watchYearlyDiscount = yearlyCost?.discount_enabled;

  const isTrialSelected = Number(watch("is_trial")?.value) === 1;

  const handleTwoDecimalChange = (event, fieldName) => {
    const sanitizedValue = sanitizeTwoDecimalValue(event.target.value);
    event.target.value = sanitizedValue;
    setValue(fieldName, sanitizedValue, {
      shouldDirty: true,
      shouldValidate: true,
    });
    return sanitizedValue;
  };

  const handleWholeNumberChange = (event, fieldName) => {
    const sanitizedValue = String(event.target.value).replace(/\D/g, "");
    event.target.value = sanitizedValue;
    setValue(fieldName, sanitizedValue, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const handleTrialPlanChange = (value) => {
    const selectedOption = value || TrialPlanOptions[1];
    const isTrialPlan = Number(selectedOption?.value) === 1;

    setValue("is_trial", selectedOption, {
      shouldDirty: true,
      shouldValidate: true,
    });

    if (isTrialPlan) return;

    setValue("trial_period", {}, { shouldValidate: true });
  };

  const { data: didRateListData, isPending: PendingDIDRateList } = useQuery({
    queryKey: ["getRateList"],
    queryFn: () => ratesList({ service: "CALL" }),
    select: (data) => data?.data || [],
  });

  const { data: didRateListDataForSms, isPending: PendingDIDRateListSms } = useQuery({
    queryKey: ["getRateListSms"],
    queryFn: () => ratesList({ service: "SMS" }),
    select: (data) => data?.data || [],
  });

  const { data: didRateListDataForMms, isPending: PendingDIDRateListMms } = useQuery({
    queryKey: ["getRateListMms"],
    queryFn: () => ratesList({ service: "MMS" }),
    select: (data) => data?.data || [],
  });

  const { data: didRateListDataForFax, isPending: PendingDIDRateListFax } = useQuery({
    queryKey: ["getRateListFax"],
    queryFn: () => ratesList({ service: "FAX" }),
    select: (data) => data?.data || [],
  });

  const { data: outboundCallRateListData, isPending: PendingOutboundCallRate } = useQuery({
    queryKey: ["callRateListData"],
    queryFn: () => ratesList({ search: "", value: "", length: 10, rate_type: "Sell" }),
    select: (data) => data?.data || [],
  });

  const onSubmit = async (data) => {
    const { plan_name, licenses, is_trial, trial_period, call_countries, country_sms, inbound_ratecard_uuid, outbound_rate_card, description, sms_rate_card_uuid, mms_rate_card_uuid, fax_rate_card_uuid, fax_countries, ai_message_rate, ai_call_rate, ai_message_free_reply, ai_call_free_minutes, free_storage, per_gb_price, did_count, sms_price, call_price, mms_price, fax_price, tollfree_rates, did_countries, did_number_type } = data;
    const isTrialPlan = Number(is_trial?.value) === 1;
    const sms_country_list = country_sms?.map((item) => item?.value) || [];
    const fax_country_list = fax_countries?.map((item) => item?.value) || [];
    const rawCost = [monthlyCost, cost3Month, cost6Month, yearlyCost];

    const cost = rawCost.map(({ original_price, discount_price, discount, discount_enabled, type }) => ({
      original_price: toTwoDecimalNumber(original_price),
      discount_price: toTwoDecimalNumber(discount_price),
      discount: Number(discount),
      discount_enabled,
      type,
    }));

    const payload = {
      plan_name,
      licenses: Number(licenses),
      is_trial: isTrialPlan ? 1 : 0,
      trial_period: isTrialPlan ? Number(trial_period?.value || 0) : 0,
      cost,
      call_countries: call_countries?.map((item) => item.value) || [],
      sms_countries: sms_country_list,
      credits: Number(getValues("credits")) || 0,
      tollfree_rates: Number(tollfree_rates),
      // inbound_ratecard_uuid: inbound_ratecard_uuid?.value,
      outbound_ratecard_uuid: outbound_rate_card?.value,
      sms_rate_card_uuid: sms_rate_card_uuid?.value,
      mms_rate_card_uuid: mms_rate_card_uuid?.value,
      fax_rate_card_uuid: fax_rate_card_uuid?.value,
      did_count,
      did_countries: did_countries?.map((item) => item?.value) || [],
      did_number_type: did_number_type?.map((item) => item?.value) || [],
      description,
      ...(initialData?.uuid && { uuid: initialData?.uuid }),
      features: normalizeFeaturePayload(payloadprop, initialData?.trial_features),
      ratecard_amount: {
        sms_price: sms_price,
        call_price: call_price,
        mms_price: mms_price,
        fax_price: fax_price,
      },
      ai_message_rate: toTwoDecimalNumber(ai_message_rate),
      ai_call_rate: toTwoDecimalNumber(ai_call_rate),
      ai_message_free_reply: Number(ai_message_free_reply) || 0,
      ai_call_free_minutes: Number(ai_call_free_minutes) || 0,
      fax_countries: fax_country_list,
      free_storage: Number(free_storage),
      per_gb_price: Number(per_gb_price),
    };

    const isValid = await trigger();

    if (!isValid) return;

    mutateAddFeatures(payload);
  };

  useEffect(() => {
    if (!initialData || !didRateListData || !didRateListDataForSms || !didRateListDataForMms || !didRateListDataForFax || !outboundCallRateListData) {
      return;
    }

    if (initialData?.cost?.length) {
      const typeMap: Record<string, keyof typeof planInitialState> = {
        MONTHLY: "monthly_cost",
        QUARTERLY: "quarterly_cost",
        SIX_MONTH: "six_month_cost",
        YEARLY: "yearly_cost",
      };

      initialData?.cost?.forEach((item: any) => {
        const key = typeMap[item?.type];
        if (key) {
          setValue(key, {
            original_price: toTwoDecimalNumber(item?.original_price),
            discount_price: toTwoDecimalNumber(item?.discount_price),
            discount: item?.discount || 0,
            type: item?.type,
            discount_enabled: item?.discount_enabled || false,
          });
        }
      });
    }

    // let filteredInboundRateCard = [];
    // let filteredOutboundRateCard = [];
    // const didCardRate = didRateListData?.result?.rows?.length
    //   ? didRateListData?.result?.rows?.find(
    //       (item) => item?.uuid === initialData?.inbound_ratecard_uuid,
    //     )
    //   : {};

    const outboundRateCard = outboundCallRateListData?.result?.rows?.find((item) => item?.uuid === initialData?.outbound_ratecard_uuid) || {};

    const smsRateCard = didRateListDataForSms?.result?.rows?.length ? didRateListDataForSms?.result?.rows?.find((item) => item?.uuid === initialData?.sms_rate_card_uuid) : {};
    const mmsRateCard = didRateListDataForMms?.result?.rows?.length ? didRateListDataForMms?.result?.rows?.find((item) => item?.uuid === initialData?.mms_rate_card_uuid) : {};
    const faxRateCard = didRateListDataForFax?.result?.rows?.find((item) => item?.uuid === initialData?.fax_rate_card_uuid);

    // if (didCardRate) {
    //   setValue("inbound_ratecard_uuid", {
    //     label: didCardRate?.name,
    //     value: didCardRate?.uuid,
    //   });
    // }

    if (outboundRateCard) {
      setValue("outbound_rate_card", {
        label: outboundRateCard?.name,
        value: outboundRateCard?.uuid,
      });
    }
    if (smsRateCard) {
      setValue("sms_rate_card_uuid", {
        label: smsRateCard?.name,
        value: smsRateCard?.uuid,
      });
    }
    if (mmsRateCard) {
      setValue("mms_rate_card_uuid", {
        label: mmsRateCard?.name,
        value: mmsRateCard?.uuid,
      });
    }
    if (faxRateCard) {
      setValue("fax_rate_card_uuid", {
        label: faxRateCard?.name,
        value: faxRateCard?.uuid,
      });
    }

    setValue("plan_name", initialData?.plan_name);
    setValue("tollfree_rates", Number(initialData?.tollfree_rates));
    setValue("licenses", initialData?.licenses);
    const trialFlag = getTrialFlag(initialData?.is_trial, initialData?.trial_period);
    const trialOption = TrialPlanOptions.find((option) => option.value === trialFlag) || TrialPlanOptions[1];
    const trialPeriodValue = Number(initialData?.trial_period || 0);
    const trialPeriodOption = TrialPeriodOptions.find((option) => option.value === trialPeriodValue);

    setValue("is_trial", trialOption);
    setValue(
      "trial_period",
      trialFlag && trialPeriodValue
        ? trialPeriodOption || {
            label: `${trialPeriodValue} ${trialPeriodValue === 1 ? "day" : "days"}`,
            value: trialPeriodValue,
          }
        : {},
    );
    setValue("description", initialData?.description);

    const callCountries = countryData.filter((countryItem) => initialData?.call_countries?.some((item) => countryItem?.countryprefix === item?.country_prefix));
    setValue(
      "call_countries",
      callCountries.map((item) => ({
        label: item.countryname,
        value: item.countryprefix,
      })),
    );

    setValue("credits", initialData?.credits ?? 0);
    setValue("unlimited_licenses", initialData?.licenses === 0 ? true : false);
    setValue(
      "country_sms",
      initialData?.sms_countries?.map((item) => ({
        label: item?.country_name,
        value: item?.country_prefix,
      })),
    );
    setValue(
      "fax_countries",
      initialData?.fax_countries?.map((item) => ({
        label: item?.country_name,
        value: item?.country_prefix,
      })),
    );
    setValue("ai_message_rate", toTwoDecimalNumber(initialData?.ai_message_rate));
    setValue("ai_call_rate", toTwoDecimalNumber(initialData?.ai_call_rate));
    setValue("ai_message_free_reply", initialData?.ai_message_free_reply ?? 0);
    setValue("ai_call_free_minutes", initialData?.ai_call_free_minutes ?? 0);
    setValue("free_storage", initialData?.free_storage);
    setValue("per_gb_price", initialData?.per_gb_price);
    setValue("did_count", initialData?.did_count);
    setValue("did_countries", mapCountryOptions(initialData?.did_countries));
    setValue("did_number_type", mapDIDNumberTypeOptions(initialData?.did_number_type));

    setValue("sms_price", initialData?.ratecard_amount?.sms_price);
    setValue("call_price", initialData?.ratecard_amount?.call_price);
    setValue("mms_price", initialData?.ratecard_amount?.mms_price);
    setValue("fax_price", initialData?.ratecard_amount?.fax_price);
  }, [initialData, didRateListData, didRateListDataForSms, didRateListDataForMms, didRateListDataForFax, outboundCallRateListData]);

  return (
    <>
      {(PendingOutboundCallRate || PendingDIDRateList || PendingDIDRateListSms || PendingDIDRateListMms || PendingDIDRateListFax) && <FullPageLoader />}
      <form className="flex flex-col gap-4" onSubmit={handleSubmit(onSubmit)}>
        <div
          // className={`flex flex-col gap-4 px-4 xxl:h-[calc(100vh_-_12rem)] xl:h-[calc(100vh_-_12rem)] lg:h-[calc(100vh_-_10.9rem)] md:h-[calc(100vh_-_10.5rem)] sm:h-[calc(100vh_-_10.5rem)] xs:h-[calc(100vh_-_10.5rem)] overflow-auto`}
          className={`flex flex-col gap-4 px-4 h-[calc(100vh-12rem)]  overflow-y-auto`}
        >
          {/* <div className={`flex flex-col gap-4 w-full`}> */}
          {/* <div className="flex sm:gap-4 xs:gap-5"> */}
          <div className="flex gap-4">
            <TextInput
              {...register("plan_name")}
              label={"Plan Name"}
              placeholder={"Enter Name"}
              mainClasses={"flex-1 min-w-0"}
              // maxLength={3}
              error={errors?.plan_name?.message}
            />
            <CustomSelect label="Is this a trial plan" placeholder="Select" options={TrialPlanOptions} value={watch("is_trial")} onChange={handleTrialPlanChange} error={errors?.is_trial?.value?.message || errors?.is_trial?.message} mainWidth="flex-1 min-w-0" hideCloseIcon />
            <CustomSelect
              label="Trial Period"
              placeholder="Select"
              options={TrialPeriodOptions}
              value={watch("trial_period")}
              onChange={(value) => {
                setValue("trial_period", value || {}, {
                  shouldValidate: true,
                });
              }}
              disabled={!isTrialSelected}
              hideCloseIcon={!isTrialSelected}
              isSearch
              threshold={300}
              error={errors?.trial_period?.value?.message || errors?.trial_period?.message}
              mainWidth="flex-1 min-w-0"
            />

            <div className="flex flex-1 min-w-0 flex-col sm:gap-1 xs:gap-1">
              <div className="relative w-full">
                <FormTextarea
                  label="Description"
                  extraClasses="border-grey-400 hover:border-primary focus:shadow-secondary/5 xxl:py-2 xl:py-2 lg:py-1.5 md:py-1.5 sm:py-1.5 xs:py-1.5 bg-white border rounded-lg shadow-secondary/5 shadow-sm text-secondary focus:ring-grey/10 focus:border-[#009FC9] text-sm w-full placeholder:text-grey-700 h-full pl-4"
                  placeholder="Enter Description"
                  resize="resize"
                  rows={2}
                  // isMaxLength={true}
                  {...register("description")}
                  error={errors?.description?.message}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col w-full gap-3">
            <h6 className="text-secondary flex items-center gap-1.5 font-semibold">Plan cost</h6>
            <div className="flex sm:gap-4 xs:gap-5 flex-col">
              <div className="flex flex-col w-[33%] gap-1.5">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-grey-900">Monthly Cost</p>
                  {errors?.monthly_cost?.original_price?.message && (
                    <Tooltip text={errors?.monthly_cost?.original_price?.message}>
                      <NoticeLine className="w-4 h-4 text-red-900 cursor-pointer" />
                    </Tooltip>
                  )}
                </div>
                <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                  <div className="bg-primary text-white flex items-center justify-center px-5 rounded-tl-lg rounded-bl-lg font-bold whitespace-nowrap min-w-10">
                    <p>$</p>
                  </div>
                  <TextInput
                    {...register("monthly_cost.original_price")}
                    error={errors?.monthly_cost?.original_price?.message}
                    placeholder={"Enter Monthly Cost"}
                    mainClasses="w-full gap-0"
                    inputClass="bg-grey-100 flex-row"
                    type="number"
                    step="0.01"
                    onChange={(e) => {
                      const value = handleTwoDecimalChange(e, "monthly_cost.original_price");
                      const monthlyPrice = Number(value) || 0;

                      setValue("quarterly_cost.original_price", toTwoDecimalNumber(monthlyPrice * 3), {
                        shouldValidate: true,
                      });
                      setValue("six_month_cost.original_price", toTwoDecimalNumber(monthlyPrice * 6), { shouldValidate: true });
                      setValue("yearly_cost.original_price", toTwoDecimalNumber(monthlyPrice * 12), {
                        shouldValidate: true,
                      });
                    }}
                    extraClasses="text-sm border-primary rounded-tr-lg rounded-br-lg rounded-s-none focus:ring-0"
                  />
                </div>
              </div>
              <div className="flex sm:gap-4 xs:gap-5">
                <div className="flex flex-col w-[33%] gap-1.5">
                  <div className="flex items-center justify-between">
                    <p className="font-medium text-grey-900">Discounted Cost</p>
                  </div>
                  <div className="flex gap-2 items-center">
                    <input type="checkbox" className="h-4 w-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500" checked={watchMonthlyDiscount} onChange={(e) => setValue("monthly_cost.discount_enabled", e.target.checked)} />

                    <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                      <TextInput
                        {...register("monthly_cost.discount_price")}
                        error={errors?.monthly_cost?.discount_price?.message}
                        placeholder={"Enter Discounted Cost"}
                        mainClasses="w-full gap-0"
                        inputClass="bg-grey-100 flex-row"
                        type="number"
                        step="0.01"
                        onChange={(e) => {
                          const value = handleTwoDecimalChange(e, "monthly_cost.discount_price");
                          const discountPrice = Number(value) || 0;

                          setValue("monthly_cost.discount_enabled", discountPrice > 0);
                          setValue(
                            "monthly_cost.discount",
                            calculateDisc({
                              monthly: watch("monthly_cost.original_price"),
                              duration: 1,
                              new_cost: discountPrice,
                            }),
                          );
                        }}
                        extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg rounded-r-none focus:ring-0"
                      />
                      <div className="bg-primary text-white flex items-center justify-center px-3 rounded-tr-lg rounded-br-lg font-bold whitespace-nowrap min-w-10">
                        <p>/mo</p>
                      </div>
                    </div>
                  </div>
                  <small className="text-end">{monthlyCost?.discount}%</small>
                </div>
                {/* <div className="flex flex-col w-[33%] gap-1.5 mt-6">
                  <div className="flex gap-2 items-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                      checked={watchQuarterlyDiscount}
                      onChange={(e) =>
                        setValue(
                          "quarterly_cost.discount_enabled",
                          e.target.checked,
                        )
                      }
                    />

                    <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                      <TextInput
                        {...register("quarterly_cost.discount_price")}
                        mainClasses="w-full gap-0"
                        inputClass="bg-grey-100 flex-row"
                        type="number"
                        onChange={(e) => {
                          setValue(
                            "quarterly_cost.discount_enabled",
                            Number(e.target.value) > 0,
                          );

                          setValue(
                            "quarterly_cost.discount_price",
                            Number(e.target.value),
                          );
                          setValue(
                            "quarterly_cost.discount",
                            calculateDisc({
                              monthly: watch("monthly_cost.original_price"),
                              duration: 3,
                              new_cost: Number(e.target.value),
                            }),
                          );
                        }}
                        onInput={(e) => {
                          e.target.value = e.target.value.replace(
                            /\D/g,
                            "",
                          );
                        }}
                      extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg rounded-r-none focus:ring-0"
                      />
                      <div className="bg-primary text-white flex items-center justify-center px-3 rounded-tr-lg rounded-br-lg font-bold whitespace-nowrap min-w-10">
                        <p>/3mo</p>
                      </div>
                    </div>
                  </div>
                  <small className="text-end">
                    {cost3Month?.discount}%
                  </small>
                </div> */}
                {/* <div className="flex flex-col w-[33%] gap-1.5 mt-6">
                  <div className="flex gap-2 items-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500"
                      checked={watchSixMonthDiscount}
                      onChange={(e) =>
                        setValue(
                          "six_month_cost.discount_enabled",
                          e.target.checked,
                        )
                      }
                    />

                    <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                      <TextInput
                        {...register("six_month_cost.discount_price")}
                        mainClasses="w-full gap-0"
                        inputClass="bg-grey-100 flex-row"
                        type="number"
                        onChange={(e) => {
                          setValue(
                            "six_month_cost.discount_enabled",
                            Number(e.target.value) > 0,
                          );

                          setValue(
                            "six_month_cost.discount_price",
                            Number(e.target.value),
                          );
                          setValue(
                            "six_month_cost.discount",
                            calculateDisc({
                              monthly: watch("monthly_cost.original_price"),
                              duration: 6,
                              new_cost: Number(e.target.value),
                            }),
                          );
                        }}
                        onInput={(e) => {
                          e.target.value = e.target.value.replace(
                            /\D/g,
                            "",
                          );
                        }}
                      extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg rounded-r-none focus:ring-0"
                      />
                      <div className="bg-primary text-white flex items-center justify-center px-3 rounded-tr-lg rounded-br-lg font-bold whitespace-nowrap min-w-10">
                        <p>/6mo</p>
                      </div>
                    </div>
                  </div>
                  <small className="text-end">
                    {cost6Month?.discount}%
                  </small>
                </div> */}
                <div className="flex flex-col w-[33%] gap-1.5 mt-6">
                  <div className="flex gap-2 items-center">
                    <input type="checkbox" className="h-4 w-4 text-blue-600 rounded border-gray-300 focus:ring-blue-500" checked={watchYearlyDiscount} onChange={(e) => setValue("yearly_cost.discount_enabled", e.target.checked)} />

                    <div className="flex shadow-2xl shadow-primary-500/30 focus:primary-500/30 w-full">
                      <TextInput
                        {...register("yearly_cost.discount_price")}
                        error={errors?.yearly_cost?.discount_price?.message}
                        placeholder={"Enter Yearly Cost"}
                        mainClasses="w-full gap-0"
                        inputClass="bg-grey-100 flex-row"
                        type="number"
                        step="0.01"
                        onChange={(e) => {
                          const value = handleTwoDecimalChange(e, "yearly_cost.discount_price");
                          const discountPrice = Number(value) || 0;

                          setValue("yearly_cost.discount_enabled", discountPrice > 0);
                          setValue(
                            "yearly_cost.discount",
                            calculateDisc({
                              monthly: watch("monthly_cost.original_price"),
                              duration: 12,
                              new_cost: discountPrice,
                            }),
                          );
                        }}
                        extraClasses="text-sm border-primary rounded-tl-lg rounded-bl-lg rounded-r-none focus:ring-0"
                      />
                      <div className="bg-primary text-white flex items-center justify-center px-3 rounded-tr-lg rounded-br-lg font-bold whitespace-nowrap min-w-10">
                        <p>/yr</p>
                      </div>
                    </div>
                  </div>
                  <small className="text-end">{yearlyCost?.discount}%</small>
                </div>
              </div>
            </div>
          </div>
          <div className="flex flex-col w-full gap-2">
            <h6 className="text-secondary flex items-center gap-1.5 font-semibold">Storage</h6>
            <div className="flex justify-start gap-2 pt-2">
              <TextInput {...register("free_storage")} label={"Storage Allocated (GB)"} placeholder={"Enter storage"} mainClasses={"w-[50%]"} type="number" error={errors?.free_storage?.message} />
              <TextInput {...register("per_gb_price")} label={"Cost per Extra GB ($)"} placeholder={"$ Enter cost"} mainClasses={"w-[50%]"} type="number" error={errors?.per_gb_price?.message} />
            </div>
          </div>
          <div className="flex flex-col w-full gap-2">
            <h6 className="text-secondary flex items-center gap-1.5 font-semibold">Features</h6>

            <div className="flex justify-start gap-2 pt-2">
              <CommonButton
                submitText={initialData?.uuid ? "Update Feature" : "Add Feature"}
                onClick={() => {
                  setPayloadProp((currentPayload) => normalizeFeaturePayload(currentPayload, initialData?.trial_features));
                  setShowFeatures(true);
                }}
                bgColor="bg-white"
                textColor="text-primary"
                extraClasses="cursor-pointer hover:bg-gray-50 transition-colors"
                hoverBgColor="hover:text-[#009FC9]/80"
                disabled={false}
              />
            </div>
          </div>
          <div className="flex flex-col w-full gap-1">
            <h6 className="text-secondary flex items-center gap-1.5 font-semibold">Rate Card</h6>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <CustomSelect
                options={
                  didRateListData?.result?.rows?.map((item) => ({
                    label: item?.name,
                    value: item?.uuid,
                  })) || []
                }
                threshold={0}
                isSearch={true}
                onChange={(value) =>
                  setValue("outbound_rate_card", value, {
                    shouldValidate: true,
                  })
                }
                value={watch("outbound_rate_card") || null}
                label="Outbound Rate Card"
                placeholder="Select Outbound Rate Card"
                error={errors?.outbound_rate_card?.value?.message || errors?.outbound_rate_card?.message}
              />
              {/* <CustomSelect
                    options={
                      didRateListData?.result?.rows?.map((item) => ({
                        label: item?.name,
                        value: item?.uuid,
                      })) || []
                    }
                    isSearch={true}
                    onChange={(value) =>
                      setValue("inbound_ratecard_uuid", value, {
                        shouldValidate: true,
                      })
                    }
                    value={watch("inbound_ratecard_uuid") || null}
                    label="Tollfree Inbound Rate Card"
                    placeholder="Select inbound Rate Card"
                    error={
                      errors?.inbound_ratecard_uuid?.value?.message ||
                      errors?.inbound_ratecard_uuid?.message
                    }
                  /> */}
              <CustomSelect
                options={
                  didRateListDataForSms?.result?.rows?.map((item) => ({
                    label: item?.name,
                    value: item?.uuid,
                  })) || []
                }
                isSearch={true}
                onChange={(value) =>
                  setValue("sms_rate_card_uuid", value, {
                    shouldValidate: true,
                  })
                }
                value={watch("sms_rate_card_uuid") || null}
                label="SMS Rate Card"
                placeholder="Select SMS Rate Card"
                error={errors?.sms_rate_card_uuid?.value?.message || errors?.sms_rate_card_uuid?.message}
              />
              <CustomSelect
                options={
                  didRateListDataForMms?.result?.rows?.map((item) => ({
                    label: item?.name,
                    value: item?.uuid,
                  })) || []
                }
                isSearch={true}
                onChange={(value) =>
                  setValue("mms_rate_card_uuid", value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
                value={watch("mms_rate_card_uuid") || null}
                label="MMS Rate Card"
                placeholder="Select MMS Rate Card"
                error={errors?.mms_rate_card_uuid?.value?.message || errors?.mms_rate_card_uuid?.message}
              />
              <CustomSelect
                options={
                  didRateListDataForFax?.result?.rows?.map((item) => ({
                    label: item?.name,
                    value: item?.uuid,
                  })) || []
                }
                isSearch={true}
                onChange={(value) =>
                  setValue("fax_rate_card_uuid", value, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
                value={watch("fax_rate_card_uuid") || null}
                label="FAX Rate Card"
                placeholder="Select FAX Rate Card"
                error={errors?.fax_rate_card_uuid?.value?.message || errors?.fax_rate_card_uuid?.message}
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <TextInput {...register("tollfree_rates")} label={"Tollfree rates"} placeholder={"Enter tollfree rates"} type="number" maxLength={6} error={errors?.tollfree_rates?.message} />
              {payloadprop?.plan_features?.ai?.access?.CHAT ? <TextInput {...register("ai_message_rate")} label={"AI Message Rate (per reply)"} placeholder={"Enter message rate"} mainClasses={"w-full"} type="number" step="0.01" onChange={(event) => handleTwoDecimalChange(event, "ai_message_rate")} error={errors?.ai_message_rate?.message} /> : null}
              {payloadprop?.plan_features?.ai?.access?.VOICE ? <TextInput {...register("ai_call_rate")} label={"AI Call Rate (per min)"} placeholder={"Enter call rate"} mainClasses={"w-full"} type="number" step="0.01" onChange={(event) => handleTwoDecimalChange(event, "ai_call_rate")} error={errors?.ai_call_rate?.message} /> : null}
            </div>
          </div>
          <h6 className="text-secondary flex items-center gap-1.5 font-semibold">Plan Includes</h6>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <TextInput {...register("credits")} value={watch("credits") ?? 0} label="Free Credit" placeholder="Enter free credit" type="number" error={errors?.credits?.message} />
            {payloadprop?.plan_features?.ai?.access?.CHAT ? <TextInput {...register("ai_message_free_reply")} label={"AI Chatbot (free conversations/mo)"} placeholder={"Enter free conversations"} mainClasses={"w-full"} type="number" maxLengthToValidate={6} onChange={(event) => handleWholeNumberChange(event, "ai_message_free_reply")} error={errors?.ai_message_free_reply?.message} /> : null}
            {payloadprop?.plan_features?.ai?.access?.VOICE ? <TextInput {...register("ai_call_free_minutes")} label={"AI Receptionist / Voice Bot (free min/mo)"} placeholder={"Enter free minutes"} mainClasses={"w-full"} type="number" maxLengthToValidate={6} onChange={(event) => handleWholeNumberChange(event, "ai_call_free_minutes")} error={errors?.ai_call_free_minutes?.message} /> : null}
          </div>
          <div className="flex justify-between gap-4">
            <div className="flex flex-col sm:gap-1.5 xs:gap-1.5 flex-1 min-w-0">
              <TextInput
                {...register("licenses")}
                label={"Licenses (No. of agents)"}
                placeholder={"Licenses"}
                mainClasses={"w-full"}
                disabled={watch("unlimited_licenses")}
                type="number"
                error={errors?.licenses?.message}
                onInput={(e) => {
                  const value = e.target.value.replace(/\D/g, "");
                  if (value !== e.target.value) {
                    e.target.value = value;
                  }
                }}
              />
              <label className="flex items-center gap-1.5 cursor-pointer">
                <TextInput
                  type="checkbox"
                  {...register("unlimited_licenses")}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setValue("unlimited_licenses", checked);
                    if (checked) {
                      setValue("licenses", 0);
                      return;
                    }
                  }}
                  mainClasses="bg-white border-grey-400 focus:border-grey-400 rounded focus:ring-white checked:bg-primary checked:hover:bg-primary checked:focus:bg-primary"
                />
                <span className="text-grey-900 font-medium text-sm">Unlimited Licenses</span>
              </label>
            </div>
            <TextInput {...register("did_count")} label={"DID count"} placeholder={"Enter count"} mainClasses={"flex-1 min-w-0"} type="number" error={errors?.did_count?.message} />
          </div>
          <div className="flex justify-between gap-4">
            <MultiSelect
              isSearch
              isSearchOnLabel
              isValueShown={false}
              label="DID Countries"
              placeholder="Select DID Countries"
              options={countryData.map((country) => ({
                label: country?.countryname,
                value: country?.countryprefix,
              }))}
              selectedOptions={watch("did_countries")}
              onChange={(value) =>
                setValue("did_countries", value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
              value={watch("did_countries")}
              error={errors?.did_countries?.message}
            />
            <MultiSelect
              isSearchOnLabel
              isValueShown={false}
              label="DID Number Type"
              placeholder="Select DID Number Type"
              options={DIDNumberTypeOptions}
              selectedOptions={watch("did_number_type")}
              onChange={(value) =>
                setValue("did_number_type", value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
              value={watch("did_number_type")}
              error={errors?.did_number_type?.message}
            />
          </div>
          <PlanFields formInstance={formInstance} PLAN_FILEDS={PLAN_FIELDS} viewBtn={watch("call_countries")?.length && watch("outbound_rate_card")?.value} countries={watch("call_countries")} type={RATE_TYPE.CALL} rateCardId={watch("outbound_rate_card")?.value} />

          {payloadprop?.plan_features?.messages?.access?.SMS ? <PlanFields formInstance={formInstance} PLAN_FILEDS={SMS_PLAN_FIELDS} viewBtn={watch("country_sms")?.length && watch("sms_rate_card_uuid")?.value && watch("mms_rate_card_uuid")?.value} countries={watch("country_sms")} type={[RATE_TYPE.SMS, RATE_TYPE.MMS]} rateCardId={{ [RATE_TYPE.SMS]: watch("sms_rate_card_uuid")?.value, [RATE_TYPE.MMS]: watch("mms_rate_card_uuid")?.value }} /> : null}
          <PlanFields formInstance={formInstance} PLAN_FILEDS={FAX_PLAN_FIELDS} viewBtn={watch("fax_countries")?.length && watch("fax_rate_card_uuid")?.value} countries={watch("fax_countries")} type={RATE_TYPE.FAX} rateCardId={watch("fax_rate_card_uuid")?.value} />

          {/* </div> */}
        </div>
        <div className="flex justify-end gap-2 p-3">
          <button type="submit" className="px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-primary hover:bg-blue-700">
            {isPendingAddFeatures ? "Please wait..." : initialData?.uuid ? "Update" : "Save"}
          </button>
          <CommonButton
            submitText={"Cancel"}
            btnType="button"
            bgColor="bg-white"
            textColor="text-primary"
            extraClasses="cursor-pointer"
            hoverBgColor="hover:text-[#009FC9]/80"
            onClick={() => {
              dispatch(setCloseDrawer());
            }}
          />
        </div>
      </form>
      {showFeatures && <SideDrawer isOpenProp={showFeatures} isHeaderProp={true} contentProp={<FeatureWithTrialTab payloadProp={payloadprop} setPayloadProp={setPayloadProp} initialData={initialData} setFeaturesDrawer={setShowFeatures} />} drawerConfigProp={{ title: "Features", width: "60%" }} onClose={() => setShowFeatures(false)} />}
    </>
  );
};

export default AddPlanDrawer;
