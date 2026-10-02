import { lineLabel, PRODUCT_LINES } from "@/lib/planState";
import { productLineOptions } from "@/lib/planForm";

export const features = [
  { name: "chat", label: "Chat" },
  { name: "campaign", label: "Campaign", showCustomSelect: true },
  { name: "video", label: "Video" },
  { name: "ivr", label: "IVR" },
  { name: "call_queue", label: "Call Queue" },
];

export const options = [
  {
    id: "1",
    label: "Buy",
    value: "buy",
  },
  {
    id: "2",
    label: "Sell",
    value: "sell",
  },
];

export const CarrierOptions = [
  {
    label: "No Call Carrier",
    value: "No Call Carrier",
  },
];

export const TAB = {
  PLAN_FEATURES: "Plan Features",
  TRIAL_FEATURES: "Trial Features",
};

export const ACCESS_TAB = {
  AGENT_FEATURES: "Agent Features",
  SUB_ADMIN_FEATURES: "Sub-Admin Features",
  MANAGER_FEATURES: "Manger Features",
};

export const TrialPeriodOptions = [
  { label: "1 day", value: 1 },
  { label: "5 days", value: 5 },
  { label: "7 days", value: 7 },
  { label: "14 days", value: 14 },
  { label: "21 days", value: 21 },
];

export const TrialPlanOptions = [
  { label: "Yes", value: 1 },
  { label: "No", value: 0 },
];

export const DIDNumberTypeOptions = [
  { label: "Local", value: "Local" },
  { label: "Mobile", value: "Mobile" },
  { label: "Toll Free", value: "Toll Free" },
];

export const TrialCardOptions = [
  { label: "Yes, card required (nothing charged until the trial ends)", value: "Y" },
  { label: "No, start without a card", value: "N" },
];

/* ------------------------------------------------------------ product lines

   A plan belongs to exactly one product line. There are FIVE of them - the
   values of `plans.product_line` - and they are named, ordered and described
   in one place, lib/planState, in the tenant portal's own words. This file
   used to keep its own list of four: CX (the Support ladder) was missing, so
   a Support plan opened in the form as "Business phone" and was saved as one. */
export const PRODUCT_LINE = {
  BUSINESS: "BUSINESS",
  SELL: "SELL",
  CX: "CX",
  SUPPORT: "SUPPORT",
  AI: "AI",
} as const;

export const PRODUCT_LINE_LABELS: Record<string, string> = Object.fromEntries(PRODUCT_LINES.map((line) => [line.key, line.label]));

export const ProductLineOptions = productLineOptions();

/* The order products are grouped in, on this list and on the pricing page. */
export const PRODUCT_LINE_ORDER = PRODUCT_LINES.map((line) => line.key);

/* The line in words. A value nobody knows is shown as it came - it is not
   called Business phone. */
export const productLineLabel = (value?: string | null) => lineLabel(value);

/* The rungs each product usually sells. Only suggestions - `tier` is free
   text, so a product can be given a rung nobody has used before without a
   code change. */
export const TIER_SUGGESTIONS: Record<string, string[]> = {
  BUSINESS: ["Basic", "Starter", "Professional", "Enterprise"],
  SUPPORT: ["Essentials", "Advanced", "Premium"],
  CX: ["Essentials", "Advanced", "Premium"],
  SELL: ["Essentials", "Advanced", "Premium"],
  AI: ["Essentials", "Advanced", "Premium"],
};

export const BILLING_MODEL = {
  PER_SEAT: "PER_SEAT",
  POOL: "POOL",
  QUOTE: "QUOTE",
} as const;

/* How the plan is charged. The wording is the admin's, not the customer's:
   these never reach the pricing page. */
export const BillingModelOptions = [
  { label: "Per user, per month", value: BILLING_MODEL.PER_SEAT },
  { label: "Conversation pool", value: BILLING_MODEL.POOL },
  { label: "Quote only, price hidden", value: BILLING_MODEL.QUOTE },
];

export const BILLING_MODEL_LABELS: Record<string, string> = {
  PER_SEAT: "Per user, per month",
  POOL: "Conversation pool",
  QUOTE: "Quote only",
};

export const planInitialState = {
  /* Nothing is chosen for a new plan: whoever makes it says which product
     line it is on. (It used to start on Business phone.) */
  product_line: null,
  tier: "",
  tier_rank: 0,
  billing_model: BillingModelOptions[0],
  min_seats: 1,
  pool_size: "",
  plan_name: "",
  licenses: "",
  description: "",
  /* A plan a super-admin just built is meant to be sold: every enterprise
     billing console (Stripe's Products, Chargebee's Plans) creates a new
     price active by default and asks for an explicit action to archive one,
     never the other way round. A brand-new plan here starts Active so
     "Show on the pricing page" is not silently overruled by a status the
     form never showed. */
  is_active: true,
  show_on_pricing: true,
  sort_order: 0,
  is_popular: false,
  /* Sold by sales only: the card prints the price and offers Talk to sales. */
  sales_led: false,
  trial_requires_card: TrialCardOptions[0],
  pricing_bullets: "",
  is_trial: TrialPlanOptions[1],
  trial_period: {},
  monthly_cost: {
    /* No price is put in the box for anybody: 0 is the price of a free plan
       and has to be typed. Empty is "not set", and the form asks for it. */
    original_price: "",
    discount_price: 0,
    discount: 0,
    type: "MONTHLY",
    discount_enabled: false,
  },
  quarterly_cost: {
    original_price: 0,
    discount_price: 0,
    discount: 0,
    type: "QUARTERLY",
    discount_enabled: false,
  },
  six_month_cost: {
    original_price: 0,
    discount_price: 0,
    discount: 0,
    type: "SIX_MONTH",
    discount_enabled: false,
  },
  yearly_cost: {
    original_price: 0,
    discount_price: 0,
    discount: 0,
    type: "YEARLY",
    discount_enabled: false,
  },
  countries: [],
  call_countries: [],
  credits: 0,
  /* What the plan includes each month. Empty is "not set" and is sent as
     null; no figure is put in these for anybody. */
  free_calls: "",
  free_sms: "",
  free_outbound_mms: "",
  country_sms: [], // New state for Country SMS
  // inbound_ratecard_uuid: {},
  outbound_rate_card: {},
  sms_rate_card_uuid: {},
  mms_rate_card_uuid: {},
  fax_rate_card_uuid: {},
  tollfree_rates: "",
  did_countries: [],
  did_number_type: [],

  fax_countries: [],
  ai_message_rate: null,
  ai_call_rate: null,
  ai_message_free_reply: null,
  ai_call_free_minutes: null,
  free_storage: null,
  per_gb_price: null,
  did_count: null,
  sms_price: null,
  call_price: null,
  mms_price: null,
  fax_price: null,
};

export const EXPANDED_CATEGORIES = {
  phone_system: false,
  messages: false,
  chat: false,
  omni_channel: false,
  video: false,
  integration: false,
  advanced_Call_management: false,
  calling_rates: false,
  billing: false,
  reports: false,
  settings: false,
  virtual_numbers: false,
  trail_plan_settings: false,
};

export const PLAN_FIELDS = {
  title: "",
  rateTitle: "Call Rate",
  creditField: "credits",
  fields: [
    {
      type: "multiSelect",
      label: "Call Country",
      placeholder: "Select Call Country",
      name: "call_countries",
    },
  ],
};

export const SMS_PLAN_FIELDS = {
  title: "",
  rateTitle: "SMS/MMS Rate",
  creditField: "credits",
  fields: [
    {
      type: "multiSelect",
      label: "SMS/MMS Country",
      placeholder: "Select Country SMS/MMS",
      name: "country_sms",
    },
  ],
};

export const FAX_PLAN_FIELDS = {
  title: "",
  rateTitle: "FAX Rate",
  creditField: "credits",
  fields: [
    {
      type: "multiSelect",
      label: "Fax Country",
      placeholder: "Select Fax Country",
      name: "fax_countries",
    },
  ],
};
export const PLAN_STATUS = {
  ACTIVE: "A",
  DEACTIVE: "D",
};
export const PLAN_SETTINGS_STATUS = {
  A: "ACTIVE",
  D: "INACTIVE",
};

export const ACCESS_TYPE = {
  AGENT: 1,
  SUPER_ADMIN: 2,
  MANAGER: 3,
};

export const RATE_TYPE = {
  SMS: "sms",
  MMS: "mms",
  CALL: "call",
  FAX: "fax",
};
