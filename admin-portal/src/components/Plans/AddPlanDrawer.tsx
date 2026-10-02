//@ts-nocheck
/* Add / Update Plan.
 *
 * One form, eight sections, one column on a phone and up to three on a wide
 * screen. The sections are the same ones `PLAN_SECTIONS` in schema.ts names,
 * which is what lets a failed save say "Plan cost has 2 fields to fix" and
 * scroll there, instead of failing on a field that is off-screen.
 *
 * Every field name, every setValue and the submit payload are unchanged from
 * the previous version of this file: the API contract is the same. What changed
 * is the layout (the old top row put the pricing card inside the same flex row
 * as four flex-1 inputs, which is why they collapsed to a sliver), the required
 * marks, inline error text, and the money section, which now shows what the
 * customer will actually see.
 *
 * 2 Oct 2026 (docs/BACK-OFFICE-PLANS.md, lib/planForm):
 *   - all FIVE product lines are offered and a plan opens on the line it has.
 *     CX (Support) was missing, the form fell back to Business phone, and the
 *     next Save wrote BUSINESS over a Support plan;
 *   - calling minutes, texts and MMS a month have a field each (`free_calls`,
 *     `free_sms`, `free_outbound_mms`) - empty is "not set" and is sent as
 *     null, never as 0 - and so has "Sold by sales only" (`sales_led`);
 *   - "This plan's add-ons" sets, in place, how this plan sells every add-on.
 *     Those settings belong to the add-ons and are saved by that section's
 *     own button (PlanAddonsEditor); leaving the form with any of them
 *     unsaved asks first.
 */
import { useMemo, useRef, useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDispatch } from "react-redux";
import { useNavigate } from "react-router";
import { setCloseDrawer } from "../../services/redux/drawerSlice";
import TextInput from "../TextInput";
import FullPageLoader from "../FullPageLoader";
import CustomSelect from "../CustomSelect";
import { addFeatures } from "./action";
import { ratesList } from "../Rates/action";
import MultiSelect from "../../Widgets/MultiSelect";
import { yupResolver } from "@hookform/resolvers/yup";
import { planValidationSchema, sectionsWithErrors, PRICING_BULLET_MAX_COUNT, PRICING_BULLET_MAX_LENGTH } from "./schema";
import countryData from "../../data/country.json";
import { planInitialState, TrialPeriodOptions, PLAN_FIELDS, SMS_PLAN_FIELDS, FAX_PLAN_FIELDS, RATE_TYPE, TrialPlanOptions, TrialCardOptions, DIDNumberTypeOptions, ProductLineOptions, BillingModelOptions, BILLING_MODEL, TIER_SUGGESTIONS, PLAN_STATUS } from "./constant";
import FeatureWithTrialTab from "./Features";
import SideDrawer from "../../Widgets/SideDrawer";
import PlanFields from "./TrialPlanFields";
import FormTextarea from "../FormTextArea";
import { INITIAL_FEATURES } from "@/constants";
import { showSuccessToast } from "@/Widgets/Toaster";
import conf from "@/conf";
import { planState } from "@/lib/planState";
import { mayCloseDrawer, mayLeave } from "@/lib/leaveGuard";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import PlanAddonsEditor from "./PlanAddonsEditor";
import { allowanceForPayload, allowanceText, fullYearWords, PLAN_ALLOWANCES, planFormLeaveQuestion, pricePreview, productLineForPayload, productLineOption, SALES_LED_LABEL, SALES_LED_OFF, SALES_LED_ON, salesLedFromRow } from "@/lib/planForm";

const WEB_APP_URL = String(conf.VITE_WEB_APP_URL || "").replace(/\/$/, "");

/* ------------------------------------------------------------------ helpers */

/* A deep link the admin can copy: one click copies, the toast confirms. */
const PlanLink = ({ label, href }: { label: string; href: string }) => (
  <div className="flex min-w-0 items-center gap-3 rounded-lg border border-grey-300 bg-grey-100/60 px-3 py-2">
    <span className="w-24 shrink-0 text-[12px] font-medium text-grey-700">{label}</span>
    <code className="min-w-0 flex-1 truncate text-[12px] text-secondary">{href}</code>
    <button
      type="button"
      className="shrink-0 rounded-md px-2 py-1 text-[12px] font-semibold text-primary transition-colors hover:bg-primary/10"
      onClick={() => {
        navigator.clipboard?.writeText(href).then(() => showSuccessToast("Link copied"));
      }}
    >
      Copy
    </button>
  </div>
);

const normalizeFeaturePayload = (featurePayload, fallbackFeaturePayload) => {
  const selectedPayload = [featurePayload, fallbackFeaturePayload].find((payload) => payload?.plan_features && Object.keys(payload.plan_features).length);

  if (selectedPayload) {
    return selectedPayload;
  }

  return { plan_features: INITIAL_FEATURES };
};

/* A plan with a trial period IS a trial plan, whatever the is_trial flag says.
   The public pricing page and both signup handlers decide on trial_period > 0,
   so the drawer has to agree - otherwise Professional (is_trial 0,
   trial_period 14) opened as "Trial plan: No" and the first Save silently
   removed the 14-day trial customers were being offered. */
const getTrialFlag = (value, trialPeriod = 0) => {
  if (Number(trialPeriod) > 0) return 1;
  const normalizedValue = typeof value === "string" ? value.toUpperCase() : value;

  if ([true, 1, "1", "Y", "YES"].includes(normalizedValue)) return 1;
  return 0;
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

const money = (value) => `$${Number(value || 0).toFixed(2)}`;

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

/* ----------------------------------------------------------- form chrome */

/* The asterisk every required label carries. Screen readers get aria-required
   on the control itself; this is the visual. */
const Required = () => (
  <span aria-hidden="true" className="ml-0.5 text-red">
    *
  </span>
);
const req = (text: string) => (
  <>
    {text}
    <Required />
  </>
);

/* Inline error text under a control. The widgets also show a tooltip icon by
   the label - that is the house pattern - but a sentence the eye can land on
   is what makes a form fixable without hunting. */
const ErrorText = ({ message }: { message?: string }) =>
  message ? (
    <p role="alert" className="mt-1 text-[12px] leading-snug text-red">
      {message}
    </p>
  ) : null;

const Hint = ({ children }) => <p className="mt-1 text-[12px] leading-snug text-grey-600">{children}</p>;

/* A switch that is still a checkbox underneath, so it keeps keyboard and
   screen-reader behaviour for free. */
const Switch = ({ checked, onChange, label, description, disabled = false }) => (
  <label className={`flex items-start gap-3 ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
    <span className="relative mt-0.5 inline-flex shrink-0 items-center">
      <input type="checkbox" className="peer sr-only" checked={!!checked} onChange={onChange} disabled={disabled} />
      <span className="h-5 w-9 rounded-full bg-grey-400 transition-colors duration-150 peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/30" />
      <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-150 peer-checked:translate-x-4" />
    </span>
    <span className="min-w-0">
      <span className="block text-sm font-medium text-grey-900">{label}</span>
      {description ? <span className="block text-[12px] text-grey-600">{description}</span> : null}
    </span>
  </label>
);

const Checkbox = ({ label, description, ...rest }) => (
  <label className="flex cursor-pointer items-start gap-2.5">
    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-grey-400 accent-primary" {...rest} />
    <span className="min-w-0">
      <span className="block text-sm font-medium text-grey-900">{label}</span>
      {description ? <span className="block text-[12px] text-grey-600">{description}</span> : null}
    </span>
  </label>
);

/* One card per section. `id` matches PLAN_SECTIONS so a failed save can
   scroll straight to it. */
const Section = ({ id, title, hint, errorCount = 0, children, actions = null }) => (
  <section id={id} className="scroll-mt-4 rounded-xl border border-grey-300 bg-white shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-grey-300 px-5 py-3.5">
      <div className="min-w-0">
        <h3 className="text-[15px]! font-semibold text-secondary">{title}</h3>
        {hint ? <p className="mt-0.5 text-[12px] text-grey-600">{hint}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        {errorCount > 0 ? (
          <span className="rounded-full bg-red/10 px-2 py-0.5 text-[11px] font-semibold text-red">
            {errorCount} to fix
          </span>
        ) : null}
        {actions}
      </div>
    </header>
    <div className="px-5 py-4">{children}</div>
  </section>
);

/* A price input with a fixed "$" on the left and a unit on the right. */
const MoneyInput = ({ unit, error, inputProps }) => (
  <div className={`flex overflow-hidden rounded-lg border bg-white shadow-sm transition-colors focus-within:border-primary ${error ? "border-red" : "border-grey-400 hover:border-primary"}`}>
    <span className="flex select-none items-center border-r border-grey-300 bg-grey-100 px-3 text-sm font-semibold text-grey-700">$</span>
    <TextInput mainClasses="w-full gap-0" inputClass="flex-row" extraClasses="border-0! rounded-none! shadow-none! focus:ring-0!" border="border-0!" radius="" shadow="" type="number" step="0.01" {...inputProps} />
    <span className="flex select-none items-center border-l border-grey-300 bg-grey-100 px-3 text-[12px] font-medium text-grey-600">{unit}</span>
  </div>
);

/* ------------------------------------------------------------- component */

const AddPlanDrawer = ({ initialData = null }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  /* The plan as every other screen describes it: Active or Deactivated. */
  const described = useMemo(() => (initialData?.uuid ? planState(initialData) : null), [initialData]);

  const [showFeatures, setShowFeatures] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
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
  const watchYearlyDiscount = yearlyCost?.discount_enabled;

  const isTrialSelected = Number(watch("is_trial")?.value) === 1;
  const isUnlimitedLicenses = !!watch("unlimited_licenses");

  /* How the plan is charged decides what the rest of this form may ask for.
     A plan saved before product lines existed arrives without a model and is
     charged per user - the column default - so a blank reads as PER_SEAT. */
  /* Only for the rung suggestions below. It decides nothing that is sent. */
  const productLine = watch("product_line")?.value || "BUSINESS";
  const billingModel = watch("billing_model")?.value || BILLING_MODEL.PER_SEAT;
  const isPerSeatPlan = billingModel === BILLING_MODEL.PER_SEAT;
  const isPoolPlan = billingModel === BILLING_MODEL.POOL;
  const isQuotePlan = billingModel === BILLING_MODEL.QUOTE;
  const tierSuggestions = TIER_SUGGESTIONS[productLine] || TIER_SUGGESTIONS.BUSINESS;
  const bulletLines = String(watch("pricing_bullets") || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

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

  /* Changing how a plan is charged changes what it is allowed to carry. The
     fields that stop applying are cleared here rather than left behind: a
     hidden yearly discount or a stale pool size is exactly what reaches the
     pricing page as a price nobody meant to publish. */
  const handleBillingModelChange = (value) => {
    const selectedOption = value || BillingModelOptions[0];
    const model = selectedOption?.value || BILLING_MODEL.PER_SEAT;

    setValue("billing_model", selectedOption, { shouldDirty: true, shouldValidate: true });

    if (model !== BILLING_MODEL.POOL) {
      setValue("pool_size", "", { shouldValidate: true });
    }
    if (model !== BILLING_MODEL.PER_SEAT) {
      setValue("yearly_cost.discount_enabled", false, { shouldValidate: true });
      setValue("yearly_cost.discount_price", 0);
      setValue("yearly_cost.discount", 0);
    }
    if (model === BILLING_MODEL.QUOTE) {
      setValue("monthly_cost.discount_enabled", false, { shouldValidate: true });
      setValue("monthly_cost.discount_price", 0);
      setValue("monthly_cost.discount", 0);
    }

    /* The error summary is about to be wrong - it still counts fields this
       plan no longer has - so it is re-read once the form has changed shape. */
    if (submitAttempted) {
      setTimeout(() => trigger(), 0);
    }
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
    const { product_line, tier, tier_rank, billing_model, min_seats, pool_size, plan_name, licenses, is_trial, trial_period, call_countries, country_sms, description, sms_rate_card_uuid, mms_rate_card_uuid, fax_rate_card_uuid, fax_countries, ai_message_rate, ai_call_rate, ai_message_free_reply, ai_call_free_minutes, free_storage, per_gb_price, did_count, sms_price, call_price, mms_price, fax_price, tollfree_rates, did_countries, did_number_type, outbound_rate_card } = data;
    const isTrialPlan = Number(is_trial?.value) === 1;
    const sms_country_list = country_sms?.map((item) => item?.value) || [];
    const fax_country_list = fax_countries?.map((item) => item?.value) || [];
    const rawCost = [monthlyCost, cost3Month, cost6Month, yearlyCost];
    const model = billing_model?.value || BILLING_MODEL.PER_SEAT;
    const quoteOnly = model === BILLING_MODEL.QUOTE;
    const poolPriced = model === BILLING_MODEL.POOL;

    /* What is sent is what the screen showed. A quote-only plan sends four
       zeroed rows, not the prices it used to carry, and a pool plan sends no
       discount on the terms it no longer offers - otherwise a number the
       admin could not see ends up on the public card. */
    const cost = rawCost.map(({ original_price, discount_price, discount, discount_enabled, type }) => {
      if (quoteOnly) {
        return { original_price: 0, discount_price: 0, discount: 0, discount_enabled: false, type };
      }

      const termIsHidden = poolPriced && type !== "MONTHLY";

      return {
        original_price: toTwoDecimalNumber(original_price),
        discount_price: termIsHidden ? 0 : toTwoDecimalNumber(discount_price),
        discount: termIsHidden ? 0 : Number(discount),
        discount_enabled: termIsHidden ? false : discount_enabled,
        type,
      };
    });

    const payload = {
      /* Trimmed: production already holds two plans named "Custom plan " with a
         trailing space, and a search for "Custom plan" finds neither. */
      plan_name: String(plan_name || "").trim(),
      /* Product line. `tier` is the rung's name, `tier_rank` its place in
         this product's ladder - both are read by the pricing page, which
         groups by product and orders by rank. */
      /* The line the form shows - never a default. A plan used to be sent as
         BUSINESS whenever the form did not know its line. */
      product_line: productLineForPayload(product_line),
      tier: String(tier || "").trim(),
      tier_rank: Number(tier_rank) || 0,
      billing_model: model,
      pool_size: poolPriced ? Number(pool_size) || 0 : null,
      min_seats: model === BILLING_MODEL.PER_SEAT ? Number(min_seats) || 1 : 1,
      licenses: Number(licenses) || 0,
      is_trial: isTrialPlan ? 1 : 0,
      trial_period: isTrialPlan ? Number(trial_period?.value || 0) : 0,
      cost,
      call_countries: call_countries?.map((item) => item.value) || [],
      sms_countries: sms_country_list,
      credits: Number(getValues("credits")) || 0,
      tollfree_rates: Number(tollfree_rates),
      outbound_ratecard_uuid: outbound_rate_card?.value,
      sms_rate_card_uuid: sms_rate_card_uuid?.value,
      mms_rate_card_uuid: mms_rate_card_uuid?.value,
      fax_rate_card_uuid: fax_rate_card_uuid?.value,
      did_count,
      did_countries: did_countries?.map((item) => item?.value) || [],
      did_number_type: did_number_type?.map((item) => item?.value) || [],
      description: String(description || "").trim(),
      /* Sent explicitly on every save, create included: the column defaults
         to Inactive, and a create that never mentions status used to fall
         into that default the moment "Show on the pricing page" was ticked
         on a plan nobody could yet see. */
      status: getValues("is_active") === false ? PLAN_STATUS.DEACTIVE : PLAN_STATUS.ACTIVE,
      /* Pricing-page controls. */
      show_on_pricing: getValues("show_on_pricing") ? 1 : 0,
      sort_order: Number(getValues("sort_order")) || 0,
      is_popular: getValues("is_popular") ? 1 : 0,
      /* The card prints the price and offers Talk to sales in place of Buy now. */
      sales_led: getValues("sales_led") ? 1 : 0,
      /* What the plan includes each month. An empty box is not set: null. */
      free_calls: allowanceForPayload(getValues("free_calls")),
      free_sms: allowanceForPayload(getValues("free_sms")),
      free_outbound_mms: allowanceForPayload(getValues("free_outbound_mms")),
      trial_requires_card: getValues("trial_requires_card")?.value === "N" ? "N" : "Y",
      pricing_bullets: String(getValues("pricing_bullets") || "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, PRICING_BULLET_MAX_COUNT),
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

    /* Saving the plan closes the form. Add-on settings changed below and not
       saved with their own button would go with it: ask first. */
    if (!mayCloseDrawer(undefined, planQuestion)) return;

    mutateAddFeatures(payload);
  };

  /* A failed save is never silent: the first section with a problem scrolls
     into view and the footer says how many fields are wrong. */
  const onInvalid = (formErrors) => {
    setSubmitAttempted(true);
    const [first] = sectionsWithErrors(formErrors);
    if (first) {
      document.getElementById(first.id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const errorSections = useMemo(() => sectionsWithErrors(errors), [errors]);
  const errorCountFor = (id: string) => errorSections.find((section) => section.id === id)?.count || 0;
  const totalErrors = errorSections.reduce((sum, section) => sum + section.count, 0);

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
            /* A monthly price that is not set stays an empty box: the form
               does not make a plan free by opening it. */
            original_price: key === "monthly_cost" && (item?.original_price === null || item?.original_price === undefined || item?.original_price === "") ? "" : toTwoDecimalNumber(item?.original_price),
            discount_price: toTwoDecimalNumber(item?.discount_price),
            discount: item?.discount || 0,
            type: item?.type,
            discount_enabled: item?.discount_enabled || false,
          });
        }
      });
    }

    const outboundRateCard = outboundCallRateListData?.result?.rows?.find((item) => item?.uuid === initialData?.outbound_ratecard_uuid) || {};

    const smsRateCard = didRateListDataForSms?.result?.rows?.length ? didRateListDataForSms?.result?.rows?.find((item) => item?.uuid === initialData?.sms_rate_card_uuid) : {};
    const mmsRateCard = didRateListDataForMms?.result?.rows?.length ? didRateListDataForMms?.result?.rows?.find((item) => item?.uuid === initialData?.mms_rate_card_uuid) : {};
    const faxRateCard = didRateListDataForFax?.result?.rows?.find((item) => item?.uuid === initialData?.fax_rate_card_uuid);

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

    /* Product line. A plan saved before these columns existed comes back with
       the database defaults - BUSINESS, PER_SEAT, rank 0, one seat - which is
       what it has always been sold as, so the drawer shows exactly that. */
    /* The line the plan HAS. It used to fall back to the first option, so a
       Support plan (CX, which was not among the options) opened as Business
       phone and was saved as one. A value this form does not know is left
       unchosen and asked for; it is not replaced by a guess. */
    setValue("product_line", productLineOption(initialData));
    setValue("tier", initialData?.tier || "");
    setValue("tier_rank", Number(initialData?.tier_rank) || 0);
    setValue("billing_model", BillingModelOptions.find((option) => option.value === String(initialData?.billing_model || "").toUpperCase()) || BillingModelOptions[0]);
    setValue("min_seats", initialData?.min_seats === null || initialData?.min_seats === undefined ? 1 : Number(initialData.min_seats));
    setValue("pool_size", initialData?.pool_size === null || initialData?.pool_size === undefined ? "" : Number(initialData.pool_size));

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
    /* Whatever the record says, except "not set" - a plan written before this
       toggle existed carries no status at all, and that is not the same as
       Inactive. */
    setValue("is_active", initialData?.status === undefined || initialData?.status === null ? true : initialData?.status !== PLAN_STATUS.DEACTIVE);
    setValue("show_on_pricing", initialData?.show_on_pricing === undefined || initialData?.show_on_pricing === null ? true : Number(initialData?.show_on_pricing) === 1);
    setValue("sort_order", Number(initialData?.sort_order) || 0);
    setValue("is_popular", Number(initialData?.is_popular) === 1);
    setValue("sales_led", salesLedFromRow(initialData));
    for (const allowance of PLAN_ALLOWANCES) setValue(allowance.field, allowanceText(initialData?.[allowance.field]));
    setValue("trial_requires_card", TrialCardOptions.find((o) => o.value === (initialData?.trial_requires_card === "N" ? "N" : "Y")) || TrialCardOptions[0]);
    setValue("pricing_bullets", Array.isArray(initialData?.pricing_bullets) ? initialData.pricing_bullets.join("\n") : "");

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

  const isEditing = Boolean(initialData?.uuid);
  const monthlyPrice = Number(monthlyCost?.original_price) || 0;
  const monthlySave = watchMonthlyDiscount && Number(monthlyCost?.discount_price) > 0 && Number(monthlyCost?.discount_price) < monthlyPrice ? Number(monthlyCost?.discount) : 0;
  const yearlyFull = monthlyPrice * 12;
  const yearlySave = watchYearlyDiscount && Number(yearlyCost?.discount_price) > 0 && Number(yearlyCost?.discount_price) < yearlyFull ? Number(yearlyCost?.discount) : 0;
  const rateOptions = (rows) => rows?.result?.rows?.map((item) => ({ label: item?.name, value: item?.uuid })) || [];

  /* LEAVING WITH THE PLAN CHANGED ASKS FIRST - Cancel, the drawer's close
     button, a link in the navigation, the browser's Back, sign-out
     (lib/leaveGuard says who asks). "Changed" is the form's own comparison,
     not react-hook-form's isDirty: this form is filled by setValue as the plan
     and the rate cards arrive, and its selects and switches change values the
     same way, so isDirty says nothing true about either.

     What the form holds - every field, and the features chosen in the
     features drawer - is written out as one string. Until somebody first
     touches the form (a press, a key, something typed, pasted or dropped -
     caught before the field's own handler has changed anything) that string
     is "as it opened", however late the data filled it in; from then on, a
     difference is a change. So a form nobody
     touched asks nothing, and one put back as it was asks nothing. Saving
     does not ask about the plan (it is being saved); it closes the form
     itself when the server has answered. */
  const stillLoading = PendingOutboundCallRate || PendingDIDRateList || PendingDIDRateListSms || PendingDIDRateListMms || PendingDIDRateListFax;
  const heldNow = JSON.stringify([watch(), payloadprop]);
  const touched = useRef(false);
  const heldWhenOpened = useRef(heldNow);
  if (!touched.current) heldWhenOpened.current = heldNow;
  const planQuestion = planFormLeaveQuestion(touched.current && heldNow !== heldWhenOpened.current && !isPendingAddFeatures, !isEditing);
  useLeaveGuard(planQuestion, "drawer");
  const markTouched = () => {
    if (!stillLoading) touched.current = true;
  };

  return (
    <div className="contents" onPointerDownCapture={markTouched} onKeyDownCapture={markTouched} onInputCapture={markTouched} onChangeCapture={markTouched} onPasteCapture={markTouched} onDropCapture={markTouched}>
      {stillLoading && <FullPageLoader />}
      {/* The drawer opens above the navigation, full height (`header: true`):
          a 3.5rem title bar and a content box of exactly 100vh - 3.5rem, which
          this form fills. (It used to open under the navigation with a top
          margin, where the box was taller than the screen and the form had to
          be sized against the viewport instead.) */}
      <form className="flex h-full flex-col" onSubmit={handleSubmit(onSubmit, onInvalid)} noValidate>
        {/* Sub-header: what this is, and how required fields are marked. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-grey-300 bg-white px-5 py-3">
          <div className="flex min-w-0 items-center gap-3">
            {isEditing ? (
              <>
                <span className="truncate text-sm font-semibold text-secondary">{initialData?.plan_name}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${described?.active ? "bg-green/10 text-green-900" : "bg-red/10 text-red"}`}>{described?.statusLabel}</span>
                {initialData?.is_default ? <span className="rounded-full bg-grey-300 px-2 py-0.5 text-[11px] font-semibold text-grey-700">Default plan</span> : null}
              </>
            ) : (
              <span className="text-sm text-grey-700">A new plan is Active as soon as it is saved. Turn "Plan is active" off below to build it without selling it yet.</span>
            )}
          </div>
          <span className="text-[12px] text-grey-600">
            Fields marked <span className="font-semibold text-red">*</span> are required
          </span>
        </div>

        {/* Body. One column by default, two from tablet, three from desktop. */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-grey-100 px-5 py-4">
          {submitAttempted && totalErrors > 0 ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-red/30 bg-red/5 px-4 py-3 text-[13px] text-secondary">
              <strong className="font-semibold text-red">
                {totalErrors} {totalErrors === 1 ? "field needs" : "fields need"} attention
              </strong>
              <span className="text-grey-700">in</span>
              {errorSections.map((section) => (
                <button key={section.id} type="button" className="rounded-md bg-white px-2 py-0.5 text-[12px] font-medium text-primary ring-1 ring-grey-300 hover:bg-primary/5" onClick={() => document.getElementById(section.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                  {section.title} · {section.count}
                </button>
              ))}
            </div>
          ) : null}

          {/* ------------------------------------------ Product and tier */}
          <Section id="product" title="Product and tier" hint="Which product this plan is sold under, where it sits in that product's ladder, and how it is charged." errorCount={errorCountFor("product")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <CustomSelect
                  label={req("Product")}
                  placeholder="Select"
                  options={ProductLineOptions}
                  value={watch("product_line")}
                  onChange={(value) => setValue("product_line", value ?? null, { shouldDirty: true, shouldValidate: true })}
                  error={errors?.product_line?.value?.message || errors?.product_line?.message}
                  hideCloseIcon
                />
                <ErrorText message={errors?.product_line?.value?.message || errors?.product_line?.message} />
                <Hint>A plan belongs to exactly one product line, and keeps the one it has unless it is changed here. Support and Contact centre are two different lines.</Hint>
              </div>
              <div>
                <TextInput
                  {...register("tier")}
                  label={req("Tier name")}
                  placeholder={`e.g. ${tierSuggestions[0]}`}
                  maxLength={40}
                  list="plan-tier-suggestions"
                  autoComplete="off"
                  aria-required="true"
                  aria-invalid={!!errors?.tier}
                  error={errors?.tier?.message}
                />
                {/* Suggestions, not a fixed list: a product can be given a rung
                    nobody has sold before without a code change. */}
                <datalist id="plan-tier-suggestions">
                  {tierSuggestions.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <ErrorText message={errors?.tier?.message} />
                <Hint>The rung customers compare: {tierSuggestions.join(", ")}.</Hint>
              </div>
              <div>
                <TextInput {...register("tier_rank")} label={req("Position in the ladder")} placeholder="0" type="number" maxLengthToValidate={2} aria-required="true" aria-invalid={!!errors?.tier_rank} error={errors?.tier_rank?.message} onChange={(event) => handleWholeNumberChange(event, "tier_rank")} />
                <ErrorText message={errors?.tier_rank?.message} />
                <Hint>Low first, within this product.</Hint>
              </div>
              <div>
                <CustomSelect label={req("Pricing model")} placeholder="Select" options={BillingModelOptions} value={watch("billing_model")} onChange={handleBillingModelChange} error={errors?.billing_model?.value?.message || errors?.billing_model?.message} hideCloseIcon />
                <ErrorText message={errors?.billing_model?.value?.message || errors?.billing_model?.message} />
                <Hint>{isPerSeatPlan ? "Every price below is per user, per month." : isPoolPlan ? "One price a month for a pool of conversations, not per user." : "No price is published: the card says Talk to sales."}</Hint>
              </div>
              {isPerSeatPlan ? (
                <div>
                  <TextInput {...register("min_seats")} label={req("Minimum seats")} placeholder="e.g. 1" type="number" maxLengthToValidate={4} aria-required="true" aria-invalid={!!errors?.min_seats} error={errors?.min_seats?.message} onChange={(event) => handleWholeNumberChange(event, "min_seats")} />
                  <ErrorText message={errors?.min_seats?.message} />
                  <Hint>The fewest seats a customer can buy.</Hint>
                </div>
              ) : null}
              {isPoolPlan ? (
                <div>
                  <TextInput {...register("pool_size")} label={req("Conversations included each month")} placeholder="e.g. 2000" type="number" maxLengthToValidate={7} aria-required="true" aria-invalid={!!errors?.pool_size} error={errors?.pool_size?.message} onChange={(event) => handleWholeNumberChange(event, "pool_size")} />
                  <ErrorText message={errors?.pool_size?.message} />
                  <Hint>What the monthly price buys. Seats are not counted on a pool plan.</Hint>
                </div>
              ) : null}
            </div>
          </Section>

          {/* ---------------------------------------------------- Basics */}
          <Section id="basics" title="Basics" hint="What the plan is called and whether it can be tried before it is bought." errorCount={errorCountFor("basics")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <TextInput {...register("plan_name")} label={req("Plan name")} placeholder="e.g. Starter" maxLength={50} aria-required="true" aria-invalid={!!errors?.plan_name} error={errors?.plan_name?.message} />
                <ErrorText message={errors?.plan_name?.message} />
              </div>
              <div>
                <CustomSelect label={req("Trial plan")} placeholder="Select" options={TrialPlanOptions} value={watch("is_trial")} onChange={handleTrialPlanChange} error={errors?.is_trial?.value?.message || errors?.is_trial?.message} hideCloseIcon />
                <ErrorText message={errors?.is_trial?.value?.message || errors?.is_trial?.message} />
                <Hint>A trial plan can be started free for a fixed number of days.</Hint>
              </div>
              <div>
                <CustomSelect
                  label={isTrialSelected ? req("Trial period") : "Trial period"}
                  placeholder={isTrialSelected ? "Select" : "Not a trial plan"}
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
                  threshold={0}
                  error={errors?.trial_period?.value?.message || errors?.trial_period?.message}
                />
                <ErrorText message={errors?.trial_period?.value?.message || errors?.trial_period?.message} />
              </div>
              <div className="sm:col-span-2">
                <FormTextarea label={req("Description")} placeholder="One or two sentences that tell a customer who this plan is for." rows={3} maxLength={250} resize="resize-y" {...register("description")} error={errors?.description?.message} />
                <ErrorText message={errors?.description?.message} />
              </div>
              <div className="flex flex-col justify-center rounded-lg border border-grey-300 bg-grey-100/60 px-3 py-2.5">
                <Checkbox
                  label="Plan is active"
                  description={watch("is_active") === false ? "Off: hidden everywhere - pricing page, buy links and Change plan. Customers already on it keep it." : "On: sellable now. Turn off to build a plan without offering it yet, or to retire one."}
                  {...register("is_active")}
                />
              </div>
              <div>
                <CustomSelect label="Trial asks for a card" placeholder="Select" options={TrialCardOptions} value={watch("trial_requires_card")} onChange={(value) => setValue("trial_requires_card", value || TrialCardOptions[0])} disabled={!isTrialSelected} hideCloseIcon />
                <Hint>{isTrialSelected ? "Card first: nothing is charged until the trial ends." : "Only applies to a trial plan."}</Hint>
              </div>
            </div>
          </Section>

          {/* ---------------------------------------------- Pricing page */}
          <Section id="pricing-page" title="Pricing page" hint={`How this plan appears on ${WEB_APP_URL.replace(/^https?:\/\//, "")}/pricing`} errorCount={errorCountFor("pricing-page")}>
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 lg:grid-cols-3">
              <div className="flex flex-col gap-3 lg:col-span-1">
                <Checkbox label="Show on the pricing page" description="Off: the plan is only reachable by its link." {...register("show_on_pricing")} />
                <Checkbox label={'"Most popular" badge'} description="Highlights this card. Use it on one plan." {...register("is_popular")} />
                <Checkbox label={SALES_LED_LABEL} description={watch("sales_led") ? SALES_LED_ON : SALES_LED_OFF} {...register("sales_led")} />
                <div className="max-w-[12rem]">
                  <TextInput {...register("sort_order")} label="Position" placeholder="0" type="number" maxLengthToValidate={3} error={errors?.sort_order?.message} />
                  <ErrorText message={errors?.sort_order?.message} />
                  <Hint>Lowest first. Leave 0 to use the default order.</Hint>
                </div>
              </div>
              <div className="lg:col-span-2">
                <FormTextarea label="Card bullets" placeholder={"Unlimited calling in the US and Canada\n1 local number per person"} rows={4} resize="resize-y" {...register("pricing_bullets")} error={errors?.pricing_bullets?.message} />
                <ErrorText message={errors?.pricing_bullets?.message} />
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[12px] text-grey-600">
                  <span>One per line, up to {PRICING_BULLET_MAX_COUNT}. Left empty, the card is written from the allowances below.</span>
                  <span className={bulletLines.length > PRICING_BULLET_MAX_COUNT || bulletLines.some((line) => line.length > PRICING_BULLET_MAX_LENGTH) ? "font-semibold text-red" : ""}>
                    {bulletLines.length}/{PRICING_BULLET_MAX_COUNT} bullets
                  </span>
                </div>
                <div className="mt-4 flex flex-col gap-2">
                  <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-grey-600">Links for campaigns and emails</span>
                  {isEditing ? (
                    <>
                      {isTrialSelected ? <PlanLink label="Free trial" href={`${WEB_APP_URL}/get-started?planId=${initialData.uuid}&isTrial=true`} /> : null}
                      <PlanLink label="Buy now" href={`${WEB_APP_URL}/get-started?planId=${initialData.uuid}&isTrial=false`} />
                      <PlanLink label="Talk to sales" href={`${WEB_APP_URL}/sign-up?planId=custom&isTrial=false`} />
                    </>
                  ) : (
                    <span className="text-[12px] text-grey-600">Save the plan once to get its trial and buy links.</span>
                  )}
                </div>
              </div>
            </div>
          </Section>

          {/* ------------------------------------------------- Plan cost */}
          <Section
            id="plan-cost"
            title="Plan cost"
            hint={isQuotePlan ? "Nothing is priced here: this plan is quoted." : isPoolPlan ? "One price a month for the whole pool. It is not multiplied by the number of users." : "Per licence. The 3-month, 6-month and annual prices follow the monthly price; discounts are optional."}
            errorCount={errorCountFor("plan-cost")}
          >
            {/* A quote-only plan is not priced on this screen at all. The
                fields are not merely hidden - nothing is asked for and
                nothing is sent, so an old price cannot leak onto the card. */}
            {isQuotePlan ? (
              <div className="rounded-lg border border-grey-300 bg-grey-100/50 px-4 py-3.5">
                <p className="text-sm font-medium text-grey-900">This plan is quoted, so no price is published.</p>
                <p className="mt-1 text-[12px] leading-relaxed text-grey-600">
                  The card on the pricing page reads <span className="font-semibold text-secondary">Talk to sales</span> and its button opens the enquiry form. Any price this plan had is cleared when it is saved.
                </p>
              </div>
            ) : (
            <div className="grid grid-cols-1 gap-x-6 gap-y-5 lg:grid-cols-3">
              <div>
                <p className="mb-1.5 text-sm font-medium text-grey-900">{req(isPoolPlan ? "Price of the pool, per month" : "Monthly price")}</p>
                <MoneyInput
                  unit="/ mo"
                  error={errors?.monthly_cost?.original_price?.message}
                  inputProps={{
                    ...register("monthly_cost.original_price"),
                    placeholder: "0.00",
                    "aria-required": "true",
                    "aria-invalid": !!errors?.monthly_cost?.original_price,
                    onChange: (e) => {
                      const value = handleTwoDecimalChange(e, "monthly_cost.original_price");
                      const monthlyPriceValue = Number(value) || 0;

                      setValue("quarterly_cost.original_price", toTwoDecimalNumber(monthlyPriceValue * 3), {
                        shouldValidate: true,
                      });
                      setValue("six_month_cost.original_price", toTwoDecimalNumber(monthlyPriceValue * 6), { shouldValidate: true });
                      setValue("yearly_cost.original_price", toTwoDecimalNumber(monthlyPriceValue * 12), {
                        shouldValidate: true,
                      });
                    },
                  }}
                />
                <ErrorText message={errors?.monthly_cost?.original_price?.message} />
                <Hint>{isPoolPlan ? "What the whole pool costs each month. $0.00 makes it free." : "$0.00 makes the plan free."}</Hint>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-grey-300 bg-grey-100/50 p-4 lg:col-span-2">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2.5">
                    <Switch
                      checked={watchMonthlyDiscount}
                      onChange={(e) => setValue("monthly_cost.discount_enabled", e.target.checked, { shouldValidate: true })}
                      label="Discount the monthly price"
                      description={watchMonthlyDiscount && monthlySave ? `Customers save ${monthlySave}%` : "Shown as a strike-through on the card"}
                    />
                    {watchMonthlyDiscount ? (
                      <div>
                        <MoneyInput
                          unit="/ mo"
                          error={errors?.monthly_cost?.discount_price?.message}
                          inputProps={{
                            ...register("monthly_cost.discount_price"),
                            placeholder: "0.00",
                            onChange: (e) => {
                              const value = handleTwoDecimalChange(e, "monthly_cost.discount_price");
                              const discountPrice = Number(value) || 0;

                              setValue("monthly_cost.discount_enabled", discountPrice > 0 || watchMonthlyDiscount, { shouldValidate: true });
                              setValue(
                                "monthly_cost.discount",
                                calculateDisc({
                                  monthly: watch("monthly_cost.original_price"),
                                  duration: 1,
                                  new_cost: discountPrice,
                                }),
                              );
                            },
                          }}
                        />
                        <ErrorText message={errors?.monthly_cost?.discount_price?.message} />
                      </div>
                    ) : null}
                  </div>
                  {isPoolPlan ? null : (
                  <div className="flex flex-col gap-2.5">
                    <Switch
                      checked={watchYearlyDiscount}
                      onChange={(e) => setValue("yearly_cost.discount_enabled", e.target.checked, { shouldValidate: true })}
                      label="Discount the annual price"
                      description={watchYearlyDiscount && yearlySave ? `Customers save ${yearlySave}% against ${money(yearlyFull)}` : fullYearWords(monthlyCost?.original_price)}
                    />
                    {watchYearlyDiscount ? (
                      <div>
                        <MoneyInput
                          unit="/ yr"
                          error={errors?.yearly_cost?.discount_price?.message}
                          inputProps={{
                            ...register("yearly_cost.discount_price"),
                            placeholder: "0.00",
                            onChange: (e) => {
                              const value = handleTwoDecimalChange(e, "yearly_cost.discount_price");
                              const discountPrice = Number(value) || 0;

                              setValue("yearly_cost.discount_enabled", discountPrice > 0 || watchYearlyDiscount, { shouldValidate: true });
                              setValue(
                                "yearly_cost.discount",
                                calculateDisc({
                                  monthly: watch("monthly_cost.original_price"),
                                  duration: 12,
                                  new_cost: discountPrice,
                                }),
                              );
                            },
                          }}
                        />
                        <ErrorText message={errors?.yearly_cost?.discount_price?.message} />
                      </div>
                    ) : null}
                  </div>
                  )}
                </div>

                {/* What the customer will see, derived from the numbers above
                    (lib/planForm.pricePreview). With no monthly price typed
                    it says "not set" - never $0.00, the price of a free plan. */}
                <div data-price-preview className={`grid gap-px overflow-hidden rounded-lg border border-grey-300 bg-grey-300 ${isPoolPlan ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-4"}`}>
                  {pricePreview({
                    monthly: monthlyCost?.original_price,
                    monthlyDiscountOn: !!watchMonthlyDiscount,
                    monthlyDiscountPrice: monthlyCost?.discount_price,
                    annualDiscountOn: !!watchYearlyDiscount,
                    annualDiscountPrice: yearlyCost?.discount_price,
                    pool: !!isPoolPlan,
                  }).map((term) => (
                    <div key={term.label} className="bg-white px-3 py-2.5">
                      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-grey-600">{term.label}</p>
                      <p className={`mt-1 text-[15px] tabular-nums ${term.set ? "font-semibold text-secondary" : "italic text-grey-600"}`}>
                        {term.pays}
                        {term.struck ? <span className="ml-1.5 text-[12px] font-normal text-grey-500 line-through">{term.struck}</span> : null}
                      </p>
                      {term.per ? <p className="text-[11px] text-grey-600">{term.per}</p> : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            )}
          </Section>

          {/* ------------------------------------------ Seats and numbers */}
          <Section id="seats" title="Seats and numbers" hint="How many people can be on the plan and what numbers come with it." errorCount={errorCountFor("seats")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Seats belong to a per-user plan. A pool is bought by the
                  conversation and a quoted plan has not agreed a seat count
                  yet, so on those two the field is not asked for and is not
                  counted against the save. */}
              {isPerSeatPlan ? (
              <div>
                <TextInput
                  {...register("licenses")}
                  label={isUnlimitedLicenses ? "Licences" : req("Licences")}
                  placeholder={isUnlimitedLicenses ? "Unlimited" : "e.g. 5"}
                  disabled={isUnlimitedLicenses}
                  type="number"
                  aria-required={!isUnlimitedLicenses}
                  aria-invalid={!!errors?.licenses}
                  error={errors?.licenses?.message}
                  onInput={(e) => {
                    const value = e.target.value.replace(/\D/g, "");
                    if (value !== e.target.value) {
                      e.target.value = value;
                    }
                  }}
                />
                <ErrorText message={errors?.licenses?.message} />
                <div className="mt-2">
                  <Checkbox
                    label="Unlimited licences"
                    checked={isUnlimitedLicenses}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setValue("unlimited_licenses", checked, { shouldValidate: true });
                      setValue("licenses", checked ? 0 : "", { shouldValidate: true });
                    }}
                  />
                </div>
              </div>
              ) : (
                <div className="rounded-lg border border-grey-300 bg-grey-100/50 px-4 py-3">
                  <p className="text-sm font-medium text-grey-900">Seats are not counted on this plan.</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-grey-600">{isPoolPlan ? "A conversation pool is bought once a month, whatever the number of users." : "A quoted plan agrees its seats with the customer."}</p>
                </div>
              )}
              <div>
                <TextInput {...register("did_count")} label={req("Numbers included")} placeholder="e.g. 1" type="number" maxLengthToValidate={4} aria-required="true" aria-invalid={!!errors?.did_count} error={errors?.did_count?.message} />
                <ErrorText message={errors?.did_count?.message} />
                <Hint>Numbers each customer gets without paying. 0 is allowed.</Hint>
              </div>
              <div>
                <MultiSelect
                  isSearchOnLabel
                  isValueShown={false}
                  label={req("Number types")}
                  placeholder="Select number types"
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
                <ErrorText message={errors?.did_number_type?.message} />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <MultiSelect
                  isSearch
                  isSearchOnLabel
                  isValueShown={false}
                  label={req("Countries numbers can be bought in")}
                  placeholder="Select countries"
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
                <ErrorText message={errors?.did_countries?.message} />
              </div>
            </div>
          </Section>

          {/* --------------------------------------------------- Storage */}
          <Section id="storage" title="Storage" hint="Recordings, voicemail and files." errorCount={errorCountFor("storage")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <TextInput {...register("free_storage")} label={req("Storage included (GB)")} placeholder="e.g. 10" type="number" aria-required="true" aria-invalid={!!errors?.free_storage} error={errors?.free_storage?.message} />
                <ErrorText message={errors?.free_storage?.message} />
              </div>
              <div>
                <p className="mb-1.5 text-sm font-medium text-grey-900">{req("Cost per extra GB")}</p>
                <MoneyInput unit="/ GB" error={errors?.per_gb_price?.message} inputProps={{ ...register("per_gb_price"), placeholder: "0.00", "aria-required": "true", "aria-invalid": !!errors?.per_gb_price }} />
                <ErrorText message={errors?.per_gb_price?.message} />
              </div>
            </div>
          </Section>

          {/* ------------------------------------------------ Rate cards */}
          <Section id="rates" title="Rate cards" hint="Which price list each service is billed from." errorCount={errorCountFor("rates")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <CustomSelect options={rateOptions(didRateListData)} threshold={0} isSearch={true} onChange={(value) => setValue("outbound_rate_card", value, { shouldValidate: true })} value={watch("outbound_rate_card") || null} label={req("Outbound calls")} placeholder="Select rate card" error={errors?.outbound_rate_card?.value?.message || errors?.outbound_rate_card?.message} />
                <ErrorText message={errors?.outbound_rate_card?.value?.message || errors?.outbound_rate_card?.message} />
              </div>
              <div>
                <CustomSelect options={rateOptions(didRateListDataForSms)} threshold={0} isSearch={true} onChange={(value) => setValue("sms_rate_card_uuid", value, { shouldValidate: true })} value={watch("sms_rate_card_uuid") || null} label={req("SMS")} placeholder="Select rate card" error={errors?.sms_rate_card_uuid?.value?.message || errors?.sms_rate_card_uuid?.message} />
                <ErrorText message={errors?.sms_rate_card_uuid?.value?.message || errors?.sms_rate_card_uuid?.message} />
              </div>
              <div>
                <CustomSelect options={rateOptions(didRateListDataForMms)} threshold={0} isSearch={true} onChange={(value) => setValue("mms_rate_card_uuid", value, { shouldDirty: true, shouldValidate: true })} value={watch("mms_rate_card_uuid") || null} label={req("MMS")} placeholder="Select rate card" error={errors?.mms_rate_card_uuid?.value?.message || errors?.mms_rate_card_uuid?.message} />
                <ErrorText message={errors?.mms_rate_card_uuid?.value?.message || errors?.mms_rate_card_uuid?.message} />
              </div>
              <div>
                <CustomSelect options={rateOptions(didRateListDataForFax)} threshold={0} isSearch={true} onChange={(value) => setValue("fax_rate_card_uuid", value, { shouldDirty: true, shouldValidate: true })} value={watch("fax_rate_card_uuid") || null} label={req("Fax")} placeholder="Select rate card" error={errors?.fax_rate_card_uuid?.value?.message || errors?.fax_rate_card_uuid?.message} />
                <ErrorText message={errors?.fax_rate_card_uuid?.value?.message || errors?.fax_rate_card_uuid?.message} />
              </div>
              <div>
                <p className="mb-1.5 text-sm font-medium text-grey-900">{req("Toll-free rate")}</p>
                <MoneyInput unit="/ min" error={errors?.tollfree_rates?.message} inputProps={{ ...register("tollfree_rates"), placeholder: "0.00", maxLength: 6, "aria-required": "true", "aria-invalid": !!errors?.tollfree_rates }} />
                <ErrorText message={errors?.tollfree_rates?.message} />
              </div>
              {hasAiChatAccess ? (
                <div>
                  <p className="mb-1.5 text-sm font-medium text-grey-900">{req("AI message rate")}</p>
                  <MoneyInput unit="/ reply" error={errors?.ai_message_rate?.message} inputProps={{ ...register("ai_message_rate"), placeholder: "0.00", onChange: (event) => handleTwoDecimalChange(event, "ai_message_rate") }} />
                  <ErrorText message={errors?.ai_message_rate?.message} />
                </div>
              ) : null}
              {hasAiVoiceAccess ? (
                <div>
                  <p className="mb-1.5 text-sm font-medium text-grey-900">{req("AI call rate")}</p>
                  <MoneyInput unit="/ min" error={errors?.ai_call_rate?.message} inputProps={{ ...register("ai_call_rate"), placeholder: "0.00", onChange: (event) => handleTwoDecimalChange(event, "ai_call_rate") }} />
                  <ErrorText message={errors?.ai_call_rate?.message} />
                </div>
              ) : null}
            </div>
          </Section>

          {/* ------------------------------------------- Plan includes */}
          <Section id="includes" title="Plan includes" hint="Allowances every customer on the plan gets each month." errorCount={errorCountFor("includes")}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <p className="mb-1.5 text-sm font-medium text-grey-900">Free credit</p>
                <MoneyInput unit="/ mo" error={errors?.credits?.message} inputProps={{ ...register("credits"), value: watch("credits") ?? 0, placeholder: "0.00" }} />
                <ErrorText message={errors?.credits?.message} />
                <Hint>Calling credit added to the account each month.</Hint>
              </div>
              {PLAN_ALLOWANCES.map((allowance) => (
                <div key={allowance.field}>
                  <p className="mb-1.5 text-sm font-medium text-grey-900">{allowance.label}</p>
                  <div className={`flex overflow-hidden rounded-lg border bg-white shadow-sm transition-colors focus-within:border-primary ${errors?.[allowance.field] ? "border-red" : "border-grey-400 hover:border-primary"}`}>
                    <TextInput
                      mainClasses="w-full gap-0"
                      inputClass="flex-row"
                      extraClasses="border-0! rounded-none! shadow-none! focus:ring-0! placeholder:normal-case!"
                      border="border-0!"
                      radius=""
                      shadow=""
                      type="number"
                      maxLengthToValidate={9}
                      {...register(allowance.field)}
                      placeholder="not set"
                      aria-label={allowance.label}
                      aria-invalid={!!errors?.[allowance.field]}
                      onChange={(event) => handleWholeNumberChange(event, allowance.field)}
                    />
                    <span className="flex select-none items-center whitespace-nowrap border-l border-grey-300 bg-grey-100 px-3 text-[12px] font-medium text-grey-600">{allowance.unit}</span>
                  </div>
                  <ErrorText message={errors?.[allowance.field]?.message} />
                  <Hint>{`${allowance.hint} Leave empty for not set.`}</Hint>
                </div>
              ))}
              {hasAiChatAccess ? (
                <div>
                  <TextInput {...register("ai_message_free_reply")} label={req("AI chatbot conversations")} placeholder="e.g. 100" type="number" maxLengthToValidate={6} onChange={(event) => handleWholeNumberChange(event, "ai_message_free_reply")} error={errors?.ai_message_free_reply?.message} />
                  <ErrorText message={errors?.ai_message_free_reply?.message} />
                  <Hint>Free conversations per month.</Hint>
                </div>
              ) : null}
              {hasAiVoiceAccess ? (
                <div>
                  <TextInput {...register("ai_call_free_minutes")} label={req("AI receptionist minutes")} placeholder="e.g. 60" type="number" maxLengthToValidate={6} onChange={(event) => handleWholeNumberChange(event, "ai_call_free_minutes")} error={errors?.ai_call_free_minutes?.message} />
                  <ErrorText message={errors?.ai_call_free_minutes?.message} />
                  <Hint>Free voice-bot minutes per month.</Hint>
                </div>
              ) : null}
            </div>
          </Section>

          {/* ------------------------------------------------- Countries */}
          <Section id="countries" title="Countries" hint="Where calls, messages and faxes may go. Check rates once a country and its rate card are chosen." errorCount={errorCountFor("countries")}>
            <div className="flex flex-col gap-5">
              <PlanFields formInstance={formInstance} PLAN_FILEDS={PLAN_FIELDS} viewBtn={watch("call_countries")?.length && watch("outbound_rate_card")?.value} countries={watch("call_countries")} type={RATE_TYPE.CALL} rateCardId={watch("outbound_rate_card")?.value} />
              {hasSMSAccess ? <PlanFields formInstance={formInstance} PLAN_FILEDS={SMS_PLAN_FIELDS} viewBtn={watch("country_sms")?.length && watch("sms_rate_card_uuid")?.value && watch("mms_rate_card_uuid")?.value} countries={watch("country_sms")} type={[RATE_TYPE.SMS, RATE_TYPE.MMS]} rateCardId={{ [RATE_TYPE.SMS]: watch("sms_rate_card_uuid")?.value, [RATE_TYPE.MMS]: watch("mms_rate_card_uuid")?.value }} /> : null}
              <PlanFields formInstance={formInstance} PLAN_FILEDS={FAX_PLAN_FIELDS} viewBtn={watch("fax_countries")?.length && watch("fax_rate_card_uuid")?.value} countries={watch("fax_countries")} type={RATE_TYPE.FAX} rateCardId={watch("fax_rate_card_uuid")?.value} />
            </div>
          </Section>

          {/* ---------------------------------------- This plan's add-ons */}
          <Section
            id="plan-addons"
            title="This plan's add-ons"
            hint="How this plan sells each add-on: included in it, at its own price, at the add-on's own price, or not sold on it."
            actions={
              <button
                type="button"
                className="rounded-lg border border-primary bg-white px-3 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/5"
                onClick={() => {
                  if (!mayLeave()) return;
                  dispatch(setCloseDrawer());
                  navigate("/add-ons");
                }}
              >
                Open the Add-ons page
              </button>
            }
          >
            <PlanAddonsEditor plan={described} />
          </Section>

          {/* -------------------------------------------------- Features */}
          <Section
            id="features"
            title="Features"
            hint="Which parts of the product the plan switches on. Changing AI or messaging access adds or removes fields above."
            actions={
              <button
                type="button"
                className="rounded-lg border border-primary bg-white px-3 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/5"
                onClick={() => {
                  setPayloadProp((currentPayload) => normalizeFeaturePayload(currentPayload, initialData?.trial_features));
                  setShowFeatures(true);
                }}
              >
                {isEditing ? "Edit features" : "Choose features"}
              </button>
            }
          >
            <div className="flex flex-wrap gap-2">
              {[
                ["AI chat", hasAiChatAccess],
                ["AI voice", hasAiVoiceAccess],
                ["SMS", hasSMSAccess],
                ["Fax", hasFAXAccess],
              ].map(([label, on]) => (
                <span key={label} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium ${on ? "bg-green/10 text-green" : "bg-grey-300 text-grey-700"}`}>
                  <i className={`h-1.5 w-1.5 rounded-full ${on ? "bg-green" : "bg-grey-500"}`} />
                  {label} {on ? "on" : "off"}
                </span>
              ))}
            </div>
          </Section>
        </div>

        {/* Footer: sticky, and it says why a save is being refused. */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-grey-300 bg-white px-5 py-3">
          <span className="text-[12px] text-grey-600">
            {submitAttempted && totalErrors > 0 ? (
              <span className="font-medium text-red">
                {totalErrors} {totalErrors === 1 ? "field" : "fields"} to fix before this can be saved
              </span>
            ) : isEditing ? (
              "Changes apply to new sign-ups. A company already on the plan goes on renewing at the price it bought at."
            ) : (
              "A new plan is saved active, unless \"Plan is active\" is switched off above."
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-lg border border-grey-400 bg-white px-4 py-2 text-sm font-semibold text-grey-800 transition-colors hover:bg-grey-100"
              onClick={() => {
                if (mayCloseDrawer()) dispatch(setCloseDrawer());
              }}
            >
              Cancel
            </button>
            <button type="submit" disabled={isPendingAddFeatures} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-800 disabled:cursor-wait disabled:opacity-70">
              {isPendingAddFeatures ? "Saving…" : isEditing ? "Update plan" : "Save plan"}
            </button>
          </div>
        </div>
      </form>
      {showFeatures && <SideDrawer isOpenProp={showFeatures} isHeaderProp={true} contentProp={<FeatureWithTrialTab payloadProp={payloadprop} setPayloadProp={setPayloadProp} initialData={initialData} setFeaturesDrawer={setShowFeatures} />} drawerConfigProp={{ title: "Features", width: "min(calc(100vw - 1rem), 52rem)" }} onClose={() => setShowFeatures(false)} />}
    </div>
  );
};

export default AddPlanDrawer;
