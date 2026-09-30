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

export const planInitialState = {
  plan_name: "",
  licenses: "",
  description: "",
  is_trial: TrialPlanOptions[1],
  trial_period: {},
  monthly_cost: {
    original_price: 0,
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
