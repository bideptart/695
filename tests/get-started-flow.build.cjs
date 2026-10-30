var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/lib/get-started-flow.ts
var get_started_flow_exports = {};
__export(get_started_flow_exports, {
  CREDENTIALS_RESEND_COOLDOWN_SECONDS: () => CREDENTIALS_RESEND_COOLDOWN_SECONDS,
  CYCLE_LABELS: () => CYCLE_LABELS,
  CYCLE_TO_DURATION: () => CYCLE_TO_DURATION,
  EXISTS_COPY: () => EXISTS_COPY,
  FLOW_MAX_AGE_MS: () => FLOW_MAX_AGE_MS,
  FLOW_STORAGE_KEY: () => FLOW_STORAGE_KEY,
  GATE_STEPS: () => GATE_STEPS,
  GOOGLE_SIGNUP_STORAGE_KEY: () => GOOGLE_SIGNUP_STORAGE_KEY,
  INCOMPLETE_SIGNUP_STORAGE_KEY: () => INCOMPLETE_SIGNUP_STORAGE_KEY,
  NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY: () => NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY,
  NUMBER_TYPE_HINT: () => NUMBER_TYPE_HINT,
  PRICING_HANDOFF_STORAGE_KEY: () => PRICING_HANDOFF_STORAGE_KEY,
  PROVISION_MAX_POLLS: () => PROVISION_MAX_POLLS,
  PROVISION_POLL_MS: () => PROVISION_POLL_MS,
  PURCHASE_WINDOW_SECONDS: () => PURCHASE_WINDOW_SECONDS,
  RAIL_LABELS: () => RAIL_LABELS,
  RESEND_COOLDOWN_SECONDS: () => RESEND_COOLDOWN_SECONDS,
  SIGNUP_CYCLES: () => SIGNUP_CYCLES,
  SIGNUP_DRAFT_TOKEN_KEY: () => SIGNUP_DRAFT_TOKEN_KEY,
  SIGNUP_NUMBER_COUNTRIES: () => SIGNUP_NUMBER_COUNTRIES,
  SIGNUP_NUMBER_COUNTRY_FALLBACK: () => SIGNUP_NUMBER_COUNTRY_FALLBACK,
  accountCheckPayload: () => accountCheckPayload,
  accountProblems: () => accountProblems,
  accountServerError: () => accountServerError,
  addressProblems: () => addressProblems,
  buildSignupDraftBody: () => buildSignupDraftBody,
  buyNumberPayload: () => buyNumberPayload,
  buyNumberProblems: () => buyNumberProblems,
  choosePlan: () => choosePlan,
  clampSeats: () => clampSeats,
  companyNameHint: () => companyNameHint,
  companyProblems: () => companyProblems,
  countdownLabel: () => countdownLabel,
  credentialsIncompleteAsDraftPrompt: () => credentialsIncompleteAsDraftPrompt,
  credentialsSentFromBuyResult: () => credentialsSentFromBuyResult,
  cyclesFor: () => cyclesFor,
  detailsProblems: () => detailsProblems,
  draftResumeLabel: () => draftResumeLabel,
  e164: () => e164,
  effectivePath: () => effectivePath,
  emailLooksValid: () => emailLooksValid,
  existsReason: () => existsReason,
  fieldProblem: () => fieldProblem,
  formFromIncompleteSignup: () => formFromIncompleteSignup,
  formFromSignupDraft: () => formFromSignupDraft,
  identifyCheckPayload: () => identifyCheckPayload,
  identifyProblem: () => identifyProblem,
  identifyProblems: () => identifyProblems,
  isFreePlan: () => isFreePlan,
  isGateStep: () => isGateStep,
  isSignupNumberCountry: () => isSignupNumberCountry,
  isSignupNumberType: () => isSignupNumberType,
  joinNames: () => joinNames,
  money: () => money,
  nextStep: () => nextStep,
  numberCountriesLine: () => numberCountriesLine,
  numberCountryOptions: () => numberCountryOptions,
  numberIncompleteAsDraftPrompt: () => numberIncompleteAsDraftPrompt,
  numberListStage: () => numberListStage,
  numberScreenState: () => numberScreenState,
  numberTypeLabel: () => numberTypeLabel,
  openToNewAccounts: () => openToNewAccounts,
  otpDigits: () => otpDigits,
  otpErrorText: () => otpErrorText,
  otpNext: () => otpNext,
  parseGoogleSignupHandoff: () => parseGoogleSignupHandoff,
  parseIncompleteSignup: () => parseIncompleteSignup,
  parsePricingHandoff: () => parsePricingHandoff,
  parseSignupDraft: () => parseSignupDraft,
  passwordProblems: () => passwordProblems,
  pathFromParams: () => pathFromParams,
  paymentIncompleteAsDraftPrompt: () => paymentIncompleteAsDraftPrompt,
  phonePlaceholder: () => phonePlaceholder,
  phonePrefix: () => phonePrefix,
  phoneProblem: () => phoneProblem,
  phoneWithPrefix: () => phoneWithPrefix,
  planHasTrial: () => planHasTrial,
  planLinkNote: () => planLinkNote,
  planSellable: () => planSellable,
  prettyNumber: () => prettyNumber,
  prevStep: () => prevStep,
  provisionState: () => provisionState,
  railIndexFor: () => railIndexFor,
  railStepsFor: () => railStepsFor,
  readGoogleNewSignup: () => readGoogleNewSignup,
  readIncompleteSignupPayload: () => readIncompleteSignupPayload,
  readSignupCredentialsIncompletePayload: () => readSignupCredentialsIncompletePayload,
  readSignupDraftFromVerify: () => readSignupDraftFromVerify,
  readSignupDraftPrompt: () => readSignupDraftPrompt,
  readSignupNumberIncompletePayload: () => readSignupNumberIncompletePayload,
  requestErrorText: () => requestErrorText,
  resolveGoogleSignupHandoff: () => resolveGoogleSignupHandoff,
  restoreFlow: () => restoreFlow,
  resumeStep: () => resumeStep,
  safeStep: () => safeStep,
  seatCeiling: () => seatCeiling,
  seatEntry: () => seatEntry,
  seatPricePerMonth: () => seatPricePerMonth,
  secondsLeft: () => secondsLeft,
  serializeFlow: () => serializeFlow,
  signupPayload: () => signupPayload,
  signupResultPayload: () => signupResultPayload,
  signupStatusQueryKey: () => signupStatusQueryKey,
  splitName: () => splitName,
  stepAfterPlanPicked: () => stepAfterPlanPicked,
  stepFromParam: () => stepFromParam,
  stepsFor: () => stepsFor,
  subtotal: () => subtotal,
  taxCalculationIdOf: () => taxCalculationIdOf,
  taxFromQuoteResponse: () => taxFromQuoteResponse,
  taxQuoteBody: () => taxQuoteBody,
  trialEndsOn: () => trialEndsOn,
  trialHeading: () => trialHeading,
  trialNeedsCard: () => trialNeedsCard,
  trialNoun: () => trialNoun,
  trialPlanOf: () => trialPlanOf,
  withStep: () => withStep
});
module.exports = __toCommonJS(get_started_flow_exports);

// src/lib/billing-money.ts
var CURRENCY_SYMBOL = "$";

// src/lib/pricing-cards.ts
var PRODUCT_ORDER = ["BUSINESS", "SELL", "CX", "SUPPORT", "AI"];
var PRICING_TABS = ["BUSINESS", "SELL", "CX", "AI"];
var PRODUCT_SLUG = {
  BUSINESS: "business-phone",
  CX: "support",
  SUPPORT: "contact-centre",
  SELL: "sell",
  AI: "ai-agent"
};
var SLUG_TO_PRODUCT = (() => {
  const out = {};
  for (const p of PRODUCT_ORDER) {
    out[PRODUCT_SLUG[p]] = p;
    out[p.toLowerCase()] = p;
  }
  out["contact-center"] = "SUPPORT";
  out["sales-dialer"] = "SELL";
  out["support"] = "CX";
  out["business_phone"] = "BUSINESS";
  out["sales_dialer"] = "SELL";
  out["ai_agent"] = "AI";
  return out;
})();
var productOf = (plan) => {
  const raw = String(plan.product_line || "").trim().toUpperCase();
  return PRODUCT_ORDER.includes(raw) ? raw : "BUSINESS";
};
var pricingTabsFor = (_plans = []) => [...PRICING_TABS];

// src/lib/get-started-flow.ts
var GATE_STEPS = ["identify"];
var isGateStep = (step) => GATE_STEPS.includes(step);
var stepAfterPlanPicked = (options = {}) => options.skipOtp ? "account" : "welcome";
var PRICING_HANDOFF_STORAGE_KEY = "gs_pricing_handoff";
var parsePricingHandoff = (raw) => {
  if (!raw || typeof raw !== "string") return null;
  try {
    const o = JSON.parse(raw);
    const email = String(o?.email || "").trim();
    if (!email) return null;
    return {
      email,
      name: String(o?.name || "").trim(),
      credential: String(o?.credential || "").trim()
    };
  } catch {
    return null;
  }
};
var INCOMPLETE_SIGNUP_STORAGE_KEY = "gs_incomplete_signup";
var NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY = "gs_number_incomplete_signup";
var parseIncompleteSignup = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const o = raw;
  const email = String(o.email || "").trim();
  const uuid = String(o.uuid || "").trim();
  const company_uuid = String(o.company_uuid || "").trim();
  const plan_uuid = String(o.plan_uuid || "").trim();
  if (!email || !uuid || !company_uuid || !plan_uuid) return null;
  return {
    email,
    uuid,
    company_uuid,
    plan_uuid,
    token: String(o.token || "").trim(),
    first_name: String(o.first_name || "").trim(),
    last_name: String(o.last_name || "").trim(),
    phone: String(o.phone || "").trim(),
    company_name: String(o.company_name || "").trim(),
    company_address: String(o.company_address || "").trim(),
    company_city: String(o.company_city || "").trim(),
    company_state: String(o.company_state || "").trim(),
    company_country: String(o.company_country || "").trim(),
    company_postal_code: String(o.company_postal_code || "").trim(),
    is_trial: o.is_trial === "Y" || o.is_trial === true,
    licenses: Number(o.licenses || 1) || 1,
    plan_duration: Number(o.plan_duration || 1) || 1
  };
};
var readIncompleteSignupPayload = (errorOrData) => {
  const res = errorOrData;
  const data = res?.response?.data ?? res?.data ?? res;
  const inner = data?.data ?? data;
  const code = String(data?.code || inner?.code || "").trim();
  const message = String(data?.message || inner?.message || "").toLowerCase();
  const isIncomplete = code === "SIGNUP_PAYMENT_INCOMPLETE" || message.includes("signup payment incomplete") || message.includes("finish payment");
  if (!isIncomplete) return null;
  return parseIncompleteSignup({ ...inner, ...data, ...inner?.result || {} });
};
var readSignupNumberIncompletePayload = (errorOrData) => {
  const res = errorOrData;
  const root = res?.response?.data ?? res?.data ?? res;
  const result = root?.data?.result ?? root?.result ?? (root?.data && typeof root.data === "object" && root.data.code ? root.data : null) ?? root;
  const code = String(result?.code || root?.code || root?.data?.code || "").trim();
  const message = String(
    root?.message || root?.data?.message || result?.message || ""
  ).toLowerCase();
  const isNumberIncomplete = code === "SIGNUP_NUMBER_INCOMPLETE" || message.includes("signup number incomplete") || message.includes("pending signup") || message.includes("main number") && message.includes("finish");
  if (!isNumberIncomplete) return null;
  return parseIncompleteSignup({ ...result, ...typeof root?.data === "object" ? root.data : {}, ...root });
};
var readSignupCredentialsIncompletePayload = (errorOrData) => {
  const res = errorOrData;
  const root = res?.response?.data ?? res?.data ?? res;
  const result = root?.data?.result ?? root?.result ?? (root?.data && typeof root.data === "object" && root.data.code ? root.data : null) ?? root;
  const code = String(result?.code || root?.code || root?.data?.code || "").trim();
  const message = String(
    root?.message || root?.data?.message || result?.message || ""
  ).toLowerCase();
  const isCredentialsIncomplete = code === "SIGNUP_CREDENTIALS_INCOMPLETE" || message.includes("login details") && message.includes("not sent") || message.includes("credentials") && message.includes("incomplete");
  if (!isCredentialsIncomplete) return null;
  return parseIncompleteSignup({ ...result, ...typeof root?.data === "object" ? root.data : {}, ...root });
};
var readSignupDraftPrompt = (errorOrData) => {
  const res = errorOrData;
  const data = res?.response?.data ?? res?.data ?? res;
  const inner = data?.data ?? data;
  const code = String(data?.code || inner?.code || "").trim();
  const message = String(data?.message || inner?.message || "").toLowerCase();
  const isDraft = code === "SIGNUP_DRAFT_EXISTS" || message.includes("already started signing up") || message.includes("continue where you left off");
  if (!isDraft) return null;
  const email = String(inner?.email || data?.email || "").trim().toLowerCase();
  const draft = parseSignupDraft(inner?.signup_draft ?? data?.signup_draft);
  if (!email || !draft) return null;
  return { email, draft };
};
var draftResumeLabel = (draft) => {
  const step = String(draft?.step || "").trim();
  if (step === "payment") return "payment";
  if (step === "plan") return "choosing a plan";
  if (step === "team") return "telling us about your team";
  if (step === "company") return "your company address";
  if (step === "account") return "company details";
  if (step === "number" || step === "creating") return "choosing your main number";
  return "signing up";
};
var numberIncompleteAsDraftPrompt = (inc) => ({
  email: String(inc.email || "").trim().toLowerCase(),
  draft: {
    step: "number",
    path: inc.is_trial ? "trial" : "buy",
    payload: {
      form: formFromIncompleteSignup(inc),
      planUuid: inc.plan_uuid,
      seats: inc.licenses
    }
  },
  numberResume: inc
});
var paymentIncompleteAsDraftPrompt = (inc) => ({
  email: String(inc.email || "").trim().toLowerCase(),
  draft: {
    step: "payment",
    path: inc.is_trial ? "trial" : "buy",
    payload: {
      form: formFromIncompleteSignup(inc),
      planUuid: inc.plan_uuid,
      seats: inc.licenses
    }
  },
  paymentResume: inc
});
var credentialsIncompleteAsDraftPrompt = (inc) => ({
  email: String(inc.email || "").trim().toLowerCase(),
  draft: {
    step: "creating",
    path: inc.is_trial ? "trial" : "buy",
    payload: {
      form: formFromIncompleteSignup(inc),
      planUuid: inc.plan_uuid,
      seats: inc.licenses
    }
  },
  credentialsResume: inc
});
var formFromIncompleteSignup = (inc) => ({
  first_name: inc.first_name,
  last_name: inc.last_name,
  email: inc.email,
  phone: inc.phone,
  company_name: inc.company_name,
  password: "",
  company_address: inc.company_address,
  company_city: inc.company_city,
  company_state: inc.company_state,
  company_country: inc.company_country,
  company_postal_code: inc.company_postal_code,
  timezone: ""
});
var SIGNUP_DRAFT_TOKEN_KEY = "gs_draft_token";
var parseSignupDraft = (raw) => {
  if (!raw || typeof raw !== "object") return null;
  const o = raw;
  const step = String(o.step || "").trim();
  const path = String(o.path || "").trim();
  if (!["account", "company", "team", "plan", "payment"].includes(step)) return null;
  if (!["buy", "trial", "free"].includes(path)) return null;
  const payload = o.payload && typeof o.payload === "object" ? o.payload : {};
  return {
    step,
    path,
    payload,
    expires_at: o.expires_at ? String(o.expires_at) : void 0,
    updated_at: o.updated_at ? String(o.updated_at) : void 0
  };
};
var readSignupDraftFromVerify = (response) => {
  const res = response;
  const result = res?.data?.result ?? res?.result ?? res?.data?.data?.result ?? {};
  const incomplete = result?.signup_payment_incomplete || result?.code === "SIGNUP_PAYMENT_INCOMPLETE" ? parseIncompleteSignup(result) : readIncompleteSignupPayload(response);
  const numberIncomplete = result?.signup_number_incomplete || result?.code === "SIGNUP_NUMBER_INCOMPLETE" ? parseIncompleteSignup(result) : readSignupNumberIncompletePayload(response);
  const draftToken = String(result?.draft_token || "").trim();
  const draft = parseSignupDraft(result?.signup_draft);
  return { draftToken, draft, incomplete, numberIncomplete };
};
var buildSignupDraftBody = (opts) => ({
  draft_token: opts.draftToken,
  step: opts.step,
  path: opts.path,
  payload: {
    form: { ...opts.form, password: "" },
    planUuid: opts.planUuid,
    cycle: opts.cycle,
    seats: opts.seats,
    team: opts.team
  }
});
var formFromSignupDraft = (draft, emailFallback = "") => {
  const f = draft.payload?.form || {};
  return {
    first_name: String(f.first_name || ""),
    last_name: String(f.last_name || ""),
    email: String(f.email || emailFallback || ""),
    phone: String(f.phone || ""),
    company_name: String(f.company_name || ""),
    password: "",
    company_country: String(f.company_country || ""),
    company_state: String(f.company_state || ""),
    company_city: String(f.company_city || ""),
    company_address: String(f.company_address || ""),
    company_postal_code: String(f.company_postal_code || ""),
    timezone: String(f.timezone || "")
  };
};
var stepsFor = (path, options = {}) => {
  const rest = path === "trial" ? (
    /* A card is asked for before the trial starts (saved, not charged) so the
       plan carries on by itself when the trial ends - the shape most paid
       business tools use. The super-admin can switch it off per plan. */
    options.trialNeedsCard === false ? ["account", "company", "team", "creating", "number"] : ["account", "company", "team", "payment", "creating", "number"]
  ) : path === "free" ? (
    /* A plan with no monthly fee has nothing to pay for and no seats to choose. */
    ["account", "company", "creating", "number"]
  ) : ["account", "company", "plan", "payment", "creating", "number"];
  if (options.skipOtp) return rest;
  return ["identify", ...rest];
};
var railStepsFor = (path, options = {}) => stepsFor(path, options).filter((s) => !isGateStep(s));
var RAIL_LABELS = {
  welcome: "Account",
  identify: "Email",
  verify: "Verify",
  account: "Company",
  company: "Address",
  team: "Your team",
  plan: "Plan",
  payment: "Payment",
  review: "Review",
  creating: "Setting up",
  number: "Number",
  done: "Number",
  exists: "Account"
};
var railIndexFor = (path, step, options = {}) => {
  const list = railStepsFor(path, options);
  if (isGateStep(step) || step === "welcome") return -1;
  if (step === "exists") return list.indexOf("account");
  if (step === "done") return list.length;
  return list.indexOf(step);
};
var nextStep = (path, current, options = {}) => {
  const list = stepsFor(path, options);
  const i = list.indexOf(current);
  return i >= 0 && i < list.length - 1 ? list[i + 1] : null;
};
var prevStep = (path, current, options = {}) => {
  const list = stepsFor(path, options);
  const i = list.indexOf(current);
  return i > 0 ? list[i - 1] : null;
};
var openToNewAccounts = (plan, plans = []) => !!plan && pricingTabsFor(plans.length ? plans : [plan]).includes(productOf(plan));
var tabRank = (plan, plans) => pricingTabsFor(plans).indexOf(productOf(plan));
var trialNeedsCard = (plan) => plan?.trial_requires_card !== "N";
var seatPricePerMonth = (plan, cycle) => {
  const row = (plan?.cost || []).find((c) => c.type === cycle);
  if (!row) return 0;
  const months = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 }[cycle];
  const price = row.discount_enabled && row.discount_price ? row.discount_price : row.original_price;
  return Math.round((Number(price) || 0) / months * 100) / 100;
};
var seatCeiling = (plan) => {
  const n = Number(plan?.licenses);
  return n > 0 ? n : Number.POSITIVE_INFINITY;
};
var clampSeats = (value, plan) => {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, seatCeiling(plan));
};
var subtotal = (plan, seats, cycle) => {
  const months = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 }[cycle];
  return Math.round(seatPricePerMonth(plan, cycle) * months * seats * 100) / 100;
};
var CYCLE_LABELS = {
  MONTHLY: "Monthly",
  QUARTERLY: "Every 3 months",
  SIX_MONTH: "Every 6 months",
  YEARLY: "Annual"
};
var CYCLE_TO_DURATION = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SIX_MONTH: 6,
  YEARLY: 12
};
var SIGNUP_CYCLES = ["YEARLY", "MONTHLY"];
var cyclesFor = (plan) => SIGNUP_CYCLES.filter((c) => seatPricePerMonth(plan, c) > 0);
var priceOf = (plan, cycle) => {
  const row = (plan?.cost || []).find((c) => c.type === cycle);
  if (!row) return null;
  const list = Number(row.original_price);
  if (!Number.isFinite(list)) return null;
  const charged = row.discount_enabled && Number(row.discount_price) > 0 ? Number(row.discount_price) : list;
  return { list, charged };
};
var isFreePlan = (plan) => {
  const m = priceOf(plan, "MONTHLY");
  const y = priceOf(plan, "YEARLY");
  return !!plan && m !== null && m.list === 0 && (y === null || y.list === 0);
};
var planSellable = (plan) => {
  const m = priceOf(plan, "MONTHLY");
  if (!m || m.list <= 0) return false;
  const y = priceOf(plan, "YEARLY");
  if (y && y.list > 0 && (y.list < m.list || y.charged > y.list)) return false;
  return true;
};
var planHasTrial = (plan) => Number(plan?.trial_period) > 0;
var trialPlanOf = (plans) => plans.find((p) => planHasTrial(p) && planSellable(p)) || null;
var choosePlan = (plans, planUuid, linkPath) => {
  const hit = planUuid ? plans.find((p) => p.uuid === planUuid) || null : null;
  if (hit && openToNewAccounts(hit, plans) && (planSellable(hit) || isFreePlan(hit))) return hit;
  const buyable = plans.filter((p) => openToNewAccounts(p, plans) && planSellable(p)).sort((a, b) => tabRank(a, plans) - tabRank(b, plans));
  return (linkPath === "trial" ? trialPlanOf(buyable) : null) || buyable[0] || null;
};
var effectivePath = (path, plan) => {
  if (path === "trial" && plan && !planHasTrial(plan)) path = "buy";
  return path === "buy" && isFreePlan(plan) ? "free" : path;
};
var trialEndsOn = (plan, from = /* @__PURE__ */ new Date()) => {
  const days = Math.max(0, Math.floor(Number(plan?.trial_period) || 0));
  const d = new Date(from.getTime() + days * 864e5);
  return d.toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" });
};
var existsReason = (message) => {
  const text = String(message || "").toLowerCase();
  if (text.includes("already started signing up") || text.includes("continue where you left off") || text.includes("signup number incomplete") || text.includes("pending signup") || text.includes("signup incomplete") || text.includes("login details") && text.includes("not sent") || text.includes("main number") && text.includes("finish")) {
    return null;
  }
  if (!/(already|exist|taken|in use|duplicate)/.test(text)) return null;
  if (text.includes("phone") || text.includes("mobile")) return "phone";
  if (text.includes("company")) return "company";
  if (text.includes("email")) return "email";
  return null;
};
var EXISTS_COPY = {
  company: {
    title: "This company already uses MCM",
    body: "A company with this name already has an account. Creating a second one would split your team across two companies."
  },
  phone: {
    title: "This mobile number already has an account",
    body: "That number is the sign-in for an existing account. Use a different mobile, or log in to the account it belongs to."
  },
  email: {
    title: "This email already has an account",
    body: "Log in instead, or reset your password if you have forgotten it."
  }
};
var PROVISION_MAX_POLLS = 30;
var PROVISION_POLL_MS = 3e3;
var signupStatusQueryKey = (token) => ["signupStatus", token];
var provisionState = (status, polls) => {
  if (status?.workspace_ready) return "ready";
  if (polls >= PROVISION_MAX_POLLS) return "stuck";
  return "working";
};
var splitName = (full) => {
  const parts = String(full || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first_name: "", last_name: "" };
  return { first_name: parts[0], last_name: parts.slice(1).join(" ") || parts[0] };
};
var e164 = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  return digits ? `+${digits}` : "";
};
var passwordProblems = (value) => {
  const text = String(value || "");
  const problems = [];
  if (text.length < 12) problems.push("at least 12 characters");
  if (!/[a-z]/.test(text) || !/[A-Z]/.test(text)) problems.push("upper and lower case");
  if (!/\d/.test(text)) problems.push("a number");
  return problems;
};
var identifyCheckPayload = (email) => ({
  email: String(email || "").trim().toLowerCase()
});
var accountCheckPayload = (form, planUuid) => ({
  email: form.email.trim().toLowerCase(),
  company_name: form.company_name.trim(),
  plan_uuid: planUuid,
  phone: e164(form.phone),
  timezone: form.timezone
});
var signupPayload = (input) => {
  const { form } = input;
  return {
    first_name: form.first_name.trim(),
    last_name: form.last_name.trim(),
    email: form.email.trim().toLowerCase(),
    phone: e164(form.phone),
    /* No password here: the sign-up API generates one and emails the sign-in
       details after the first main number is bought (its schema refuses a
       password field). Letting people choose one in the flow is a server
       change, listed as the next phase. */
    company_name: form.company_name.trim(),
    company_address: form.company_address.trim(),
    company_city: form.company_city,
    company_state: form.company_state,
    company_country: form.company_country,
    company_postal_code: form.company_postal_code.trim(),
    timezone: form.timezone,
    plan_uuid: input.planUuid,
    licenses: input.seats,
    plan_duration: CYCLE_TO_DURATION[input.cycle],
    tax_calculation_id: input.taxCalculationId || "",
    is_trial: input.isTrial ? "Y" : "N",
    device_id: input.deviceId,
    ...input.websiteUuid ? { website_uuid: input.websiteUuid } : {},
    ...input.captchaToken ? { captchaToken: input.captchaToken } : {},
    ...input.paymentMethodId ? { payment: { amount: input.isTrial ? "0.00" : String(input.amount ?? 0), payment_method_id: input.paymentMethodId } } : {}
  };
};
var taxQuoteBody = (input) => ({
  plan_uuid: input.planUuid,
  licenses: input.licenses,
  plan_duration: input.planDuration,
  line1: input.form.company_address,
  country: input.form.company_country,
  state: input.form.company_state,
  city: String(input.form.company_city || ""),
  postal_code: input.form.company_postal_code,
  type: "SIGNUP",
  ...input.websiteUuid ? { website_uuid: input.websiteUuid } : {}
});
var taxFromQuoteResponse = (res) => res?.data?.data?.result || res?.data?.result || res?.data?.data || res?.data || null;
var taxCalculationIdOf = (tax) => String(tax?.tax_calculation_id || "").trim();
var numberScreenState = (result, planUuid, didCountries = []) => {
  const auth = result?.auth || {};
  const token = String(result?.token || "");
  return {
    isLogin: false,
    signUpResponseData: { current: { ...auth, token } },
    didCountries,
    planUuid,
    accessToken: token
  };
};
var SIGNUP_NUMBER_COUNTRIES = ["US"];
var SIGNUP_NUMBER_COUNTRY_FALLBACK = { label: "United States", value: "US" };
var isSignupNumberCountry = (iso) => SIGNUP_NUMBER_COUNTRIES.some((c) => c.toUpperCase() === String(iso || "").trim().toUpperCase());
var numberCountryOptions = (planCountries, fallbackRows) => {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const push = (label, value) => {
    const iso = String(value || "").trim().toUpperCase();
    const name = String(label || "").trim();
    if (!iso || !name || seen.has(iso) || !isSignupNumberCountry(iso)) return;
    seen.add(iso);
    out.push({ label: name, value: iso });
  };
  (Array.isArray(planCountries) ? planCountries : []).forEach((c) => push(c?.country_name || c?.name, c?.country_code_iso2 || c?.country_iso || c?.iso || c?.code));
  if (out.length) return out;
  (Array.isArray(fallbackRows) ? fallbackRows : []).forEach((c) => push(c?.country_name || c?.name, c?.country_code_iso2 || c?.country_iso || c?.isoCode || c?.iso || c?.code));
  return out.length ? out : [{ ...SIGNUP_NUMBER_COUNTRY_FALLBACK }];
};
var SIGNUP_NUMBER_TYPE_NAMES = ["local"];
var isSignupNumberType = (item) => {
  const row = item;
  return SIGNUP_NUMBER_TYPE_NAMES.includes(String(row?.name ?? row?.label ?? "").trim().toLowerCase());
};
var numberTypeLabel = (name) => {
  const text = String(name || "").trim().toLowerCase();
  if (text.startsWith("toll")) return "Toll-free";
  if (text === "local") return "Local";
  return String(name || "").trim();
};
var NUMBER_TYPE_HINT = {
  Local: "A number with an area code near you.",
  "Toll-free": "Free for callers anywhere in the country."
};
var numberListStage = (s) => {
  if (!s.typeId) return "choose-type";
  if (s.loading) return "loading";
  if (s.source === "inventory" && s.count > 0) return "stock";
  if (!s.regionId) return "choose-region";
  if (!s.areaId) return "choose-area";
  if (!s.groupId) return s.groupCount === 0 ? "none" : "choose-group";
  return s.count > 0 ? "carrier" : "none";
};
var PURCHASE_WINDOW_SECONDS = 120;
var secondsLeft = (deadline, now) => Math.max(0, Math.ceil((deadline - now) / 1e3));
var countdownLabel = (seconds) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
var prettyNumber = (raw) => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 11 && digits.startsWith("1")) return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `+${digits}`;
};
var buyNumberPayload = (input) => ({
  caller_id: String(input.number),
  did_id: [String(input.didId)],
  uuid: input.userUuid,
  company_uuid: input.companyUuid,
  type: "signup",
  device_id: input.deviceId,
  callback_url: `${input.apiBase}/api/didw/callback`,
  features: Array.isArray(input.features) ? input.features : []
});
var buyNumberProblems = (input) => {
  const problems = [];
  if (!input.didId || !input.number) problems.push("pick a number first");
  if (!input.userUuid) problems.push("the sign-up did not return your user id");
  if (!input.companyUuid) problems.push("the sign-up did not return your company id");
  return problems;
};
var signupResultPayload = (response) => {
  const res = response;
  const result = res?.data?.data?.result ?? res?.data?.result ?? res?.result ?? null;
  return result && typeof result === "object" ? result : {};
};
var credentialsSentFromBuyResult = (result) => Boolean(result && typeof result === "object" && result.credentials_sent === true);
var emailLooksValid = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").trim());
var identifyProblem = (email) => {
  const text = String(email || "").trim();
  if (!text) return "Your work email is needed: the code and the sign-in details go there.";
  if (!emailLooksValid(text)) return "That does not look like an email address (name@company.com).";
  return "";
};
var nameFieldProblem = (raw, label, min, max, opts = {}) => {
  const text = String(raw || "");
  const trimmed = text.trim();
  if (!trimmed) return `${label} is needed.`;
  if (!/^\S(?:.*\S)?$/.test(text)) return "Spaces are not allowed at the start or end.";
  if (!/[A-Za-z]/.test(trimmed)) return `${label} must contain at least one letter.`;
  if (!opts.allowDigits) {
    if (/\d/.test(trimmed)) return `${label} cannot contain numbers.`;
    if (!/^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/.test(trimmed)) {
      return `${label} can only use letters, spaces, hyphens and apostrophes.`;
    }
  }
  if (trimmed.length < min) return `${label} must be at least ${min} characters.`;
  if (trimmed.length > max) return `${label} must not exceed ${max} characters.`;
  return "";
};
var addressLineProblem = (raw, label, min, max) => {
  const text = String(raw || "");
  const trimmed = text.trim();
  if (!trimmed) return `${label} is needed.`;
  if (!/^\S(?:[\s\S]*\S)?$/.test(text)) return "Spaces are not allowed at the start or end.";
  if (!/[A-Za-z]/.test(trimmed)) return `${label} must contain at least one letter.`;
  if (trimmed.length < min) return `${label} must be at least ${min} characters.`;
  if (trimmed.length > max) return `${label} must not exceed ${max} characters.`;
  return "";
};
var identifyProblems = (form) => {
  const out = {};
  const email = identifyProblem(form.email);
  if (email) out.email = email;
  const first = nameFieldProblem(form.first_name, "First name", 3, 20);
  if (first) out.first_name = first;
  const last = nameFieldProblem(form.last_name, "Last name", 3, 20);
  if (last) out.last_name = last;
  return out;
};
var phoneProblem = (raw) => {
  const text = String(raw || "").trim();
  if (!text) return "A mobile number is needed: it is your second sign-in factor.";
  if (/[A-Za-z]/.test(text)) return "Enter a mobile number using digits only.";
  if (/[^0-9+\s().-]/.test(text)) return "Enter a mobile number using digits only.";
  const digits = text.replace(/\D/g, "");
  if (digits.length < 9) return "That mobile number is too short.";
  if (digits.length > 15) return "That mobile number is too long.";
  return "";
};
var detailsProblems = (form) => {
  const out = {};
  const company = nameFieldProblem(form.company_name, "Company name", 2, 60, { allowDigits: true });
  if (company) out.company_name = company;
  const phone = phoneProblem(form.phone);
  if (phone) out.phone = phone;
  return out;
};
var addressProblems = (form) => {
  const out = {};
  const street = addressLineProblem(form.company_address, "Street address", 2, 100);
  if (street) out.company_address = street;
  if (!form.company_state) out.company_state = "Choose the state or region.";
  if (!String(form.company_city || "").trim()) out.company_city = "Choose the city.";
  else if (String(form.company_city).trim().length > 35) out.company_city = "City must not exceed 35 characters.";
  if (!form.company_postal_code.trim()) out.company_postal_code = "The postal code is needed.";
  else if (form.company_postal_code.trim().length > 35) out.company_postal_code = "The postal code must not exceed 35 characters.";
  return out;
};
var companyProblems = (form) => ({
  ...detailsProblems(form),
  ...addressProblems(form)
});
var fieldProblem = (form, key, opts = {}) => {
  const requirePresence = opts.requirePresence !== false;
  const value = String(form[key] ?? "");
  const blank = !value.trim();
  if (!requirePresence && blank) return "";
  if (key === "phone" && !requirePresence) {
    const digits = value.replace(/\D/g, "");
    const onlyPhoneChars = !/[A-Za-z]/.test(value) && !/[^0-9+\s().-]/.test(value);
    if (onlyPhoneChars && digits.length <= 3) return "";
  }
  const identify = identifyProblems(form);
  const details = detailsProblems(form);
  const address = addressProblems(form);
  return identify[key] || details[key] || address[key] || "";
};
var accountProblems = (form) => ({
  ...identifyProblems(form),
  ...detailsProblems(form),
  ...addressProblems(form)
});
var phonePrefix = (phonecode) => {
  const digits = String(phonecode || "").replace(/\D/g, "");
  return digits ? `+${digits} ` : "";
};
var phonePlaceholder = (phonecode) => `${phonePrefix(phonecode) || "+1 "}555 0100`;
var phoneWithPrefix = (current, oldCode, newCode) => {
  const text = String(current || "");
  const oldPrefix = phonePrefix(oldCode);
  if (!text.trim() || oldPrefix && text.trim() === oldPrefix.trim()) return phonePrefix(newCode);
  return text;
};
var otpErrorText = (message) => {
  const text = String(message || "").toLowerCase();
  if (text.includes("invalid") || text.includes("expired") || text.includes("otp")) return "That code is not right. Check the email or send a new one.";
  return String(message || "That code did not match.");
};
var otpDigits = (value) => String(value || "").replace(/\D/g, "").slice(0, 6);
var otpNext = (prev, next, typed) => {
  const before = otpDigits(prev);
  const raw = String(next || "").replace(/\D/g, "");
  const keys = String(typed || "").replace(/\D/g, "");
  if (before.length >= 6 && raw.length > 6 && keys) return keys.slice(0, 6);
  return otpDigits(next);
};
var RESEND_COOLDOWN_SECONDS = 30;
var CREDENTIALS_RESEND_COOLDOWN_SECONDS = 60;
var money = (value) => `${CURRENCY_SYMBOL}${(Number(value) || 0).toFixed(2)}`;
var seatEntry = (typed, plan) => {
  const seats = clampSeats(typed, plan);
  const n = Number(typed);
  const ceiling = seatCeiling(plan);
  if (String(typed ?? "").trim() === "" || !Number.isFinite(n) || n < 1) return { seats, note: "At least one seat is needed, so it is set to 1." };
  if (n > ceiling) return { seats, note: `This plan holds up to ${ceiling} seats, so it is set to ${ceiling}.` };
  return { seats, note: "" };
};
var pathFromParams = (isTrial) => String(isTrial || "").toLowerCase() === "true" ? "trial" : "buy";
var planLinkNote = (planIdParam, plans, chosen, linkPath = "buy") => {
  if (!planIdParam || !plans.length || !chosen) return "";
  const linked = plans.find((p) => p.uuid === planIdParam);
  if (!linked) return `That plan link is out of date, so ${chosen.plan_name || "the current plan"} is shown instead.`;
  if (linked.uuid !== chosen.uuid && !openToNewAccounts(linked, plans))
    return `${linked.plan_name || "That plan"} is no longer offered to new accounts, so ${chosen.plan_name || "the current plan"} is shown instead. Companies already on it keep it.`;
  if (linked.uuid !== chosen.uuid)
    return `${linked.plan_name || "That plan"} is priced on a quote, so ${chosen.plan_name || "the current plan"} is shown instead. Talk to sales for ${linked.plan_name || "it"}.`;
  if (linkPath === "trial" && !planHasTrial(chosen))
    return `${chosen.plan_name || "This plan"} has no free trial, so you can buy it here instead.`;
  return "";
};
var trialHeading = (plan) => {
  const days = Number(plan?.trial_period) || 0;
  return days > 0 ? `Start your ${days}-day free trial` : "Start your free trial";
};
var trialNoun = (plan) => {
  const days = Number(plan?.trial_period) || 0;
  return days > 0 ? `Your ${days}-day trial` : "Your trial";
};
var GOOGLE_SIGNUP_STORAGE_KEY = "google_signup";
var googleNewSignupCodes = /* @__PURE__ */ new Set(["SSO_NEW_USER", "SSO_NEEDS_SIGNUP"]);
var readGoogleNewSignup = (source) => {
  const bag = source;
  const data = bag?.response?.data ?? bag?.data ?? bag;
  const result = data?.result ?? data?.data?.result ?? {};
  const code = String(result?.code || data?.code || "").trim();
  if (!googleNewSignupCodes.has(code)) return null;
  const email = String(result?.email || data?.email || "").trim();
  if (!email) return null;
  return {
    email,
    name: String(result?.name || data?.name || "").trim(),
    draftToken: String(result?.draft_token || data?.draft_token || "").trim()
  };
};
var parseGoogleSignupHandoff = (raw) => {
  if (!raw || typeof raw !== "string") return null;
  try {
    const o = JSON.parse(raw);
    const credential = String(o?.credential || "").trim();
    if (!credential) return null;
    return {
      email: String(o?.email || "").trim(),
      name: String(o?.name || "").trim(),
      credential
    };
  } catch {
    return null;
  }
};
var resolveGoogleSignupHandoff = (raw, savedStep) => {
  const handoff = parseGoogleSignupHandoff(raw);
  if (!handoff) return null;
  if (!savedStep || savedStep === "welcome" || isGateStep(savedStep)) return handoff;
  return null;
};
var FLOW_STORAGE_KEY = "gs_flow_v1";
var FLOW_MAX_AGE_MS = 6 * 60 * 60 * 1e3;
var serializeFlow = (flow) => JSON.stringify({ ...flow, form: { ...flow.form, password: "" }, savedAt: Date.now() });
var STEPS = ["welcome", "identify", "verify", "account", "company", "team", "plan", "payment", "review", "creating", "number", "done", "exists"];
var restoreFlow = (raw, now = Date.now()) => {
  if (!raw || typeof raw !== "string") return null;
  try {
    const f = JSON.parse(raw);
    if (!f || typeof f !== "object" || !STEPS.includes(f.step) || !f.form || typeof f.form.email !== "string") return null;
    if (!Number.isFinite(f.savedAt) || now - f.savedAt > FLOW_MAX_AGE_MS) return null;
    return f;
  } catch {
    return null;
  }
};
var safeStep = (target, ctx) => {
  if (ctx.incompletePayment) return "payment";
  if (ctx.token) return target === "done" ? "done" : "creating";
  if (target === "welcome") return "welcome";
  if (target === "exists") return "account";
  if (target === "verify") return ctx.verifiedEmail ? "account" : "identify";
  if (target === "identify") return "identify";
  if (!ctx.verifiedEmail) return "identify";
  if (target === "creating" || target === "number" || target === "done") return "account";
  return target;
};
var resumeStep = (saved) => safeStep(saved.step, { verifiedEmail: saved.verifiedEmail, token: saved.result?.token });
var stepFromParam = (raw) => {
  const text = String(raw || "");
  return STEPS.includes(text) && text !== "exists" ? text : null;
};
var withStep = (search, step) => {
  const q = new URLSearchParams(search);
  if (step === "welcome" || step === "exists") q.delete("step");
  else q.set("step", step);
  const text = q.toString();
  return text ? `?${text}` : "";
};
var accountServerError = (message) => {
  const text = String(message || "").toLowerCase();
  if (/valid (mobile|phone)/.test(text)) return "That does not look like a mobile number. Enter a mobile, not a landline.";
  if (/valid email/.test(text)) return "That does not look like an email address (name@company.com).";
  return String(message || "");
};
var companyNameHint = (name, place) => {
  const base = String(name || "").trim();
  const word = String(place || "").trim() || "HQ";
  return `Add a word so it is different, for example "${base ? `${base} ${word}` : word}".`;
};
var joinNames = (names) => {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
};
var numberCountriesLine = (labels) => labels.length ? `This plan includes numbers in ${joinNames(labels)}. Numbers in other countries can be added later under Numbers.` : "";
var requestErrorText = (input) => {
  const status = Number(input.status) || 0;
  const message = String(input.message || "").trim();
  if (!status) return "We could not reach the server just now. Check your connection and try again in a moment.";
  if (status >= 500) return `The server could not answer just now (HTTP ${status}). Try again in a moment.`;
  return message || input.fallback;
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  CREDENTIALS_RESEND_COOLDOWN_SECONDS,
  CYCLE_LABELS,
  CYCLE_TO_DURATION,
  EXISTS_COPY,
  FLOW_MAX_AGE_MS,
  FLOW_STORAGE_KEY,
  GATE_STEPS,
  GOOGLE_SIGNUP_STORAGE_KEY,
  INCOMPLETE_SIGNUP_STORAGE_KEY,
  NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY,
  NUMBER_TYPE_HINT,
  PRICING_HANDOFF_STORAGE_KEY,
  PROVISION_MAX_POLLS,
  PROVISION_POLL_MS,
  PURCHASE_WINDOW_SECONDS,
  RAIL_LABELS,
  RESEND_COOLDOWN_SECONDS,
  SIGNUP_CYCLES,
  SIGNUP_DRAFT_TOKEN_KEY,
  SIGNUP_NUMBER_COUNTRIES,
  SIGNUP_NUMBER_COUNTRY_FALLBACK,
  accountCheckPayload,
  accountProblems,
  accountServerError,
  addressProblems,
  buildSignupDraftBody,
  buyNumberPayload,
  buyNumberProblems,
  choosePlan,
  clampSeats,
  companyNameHint,
  companyProblems,
  countdownLabel,
  credentialsIncompleteAsDraftPrompt,
  credentialsSentFromBuyResult,
  cyclesFor,
  detailsProblems,
  draftResumeLabel,
  e164,
  effectivePath,
  emailLooksValid,
  existsReason,
  fieldProblem,
  formFromIncompleteSignup,
  formFromSignupDraft,
  identifyCheckPayload,
  identifyProblem,
  identifyProblems,
  isFreePlan,
  isGateStep,
  isSignupNumberCountry,
  isSignupNumberType,
  joinNames,
  money,
  nextStep,
  numberCountriesLine,
  numberCountryOptions,
  numberIncompleteAsDraftPrompt,
  numberListStage,
  numberScreenState,
  numberTypeLabel,
  openToNewAccounts,
  otpDigits,
  otpErrorText,
  otpNext,
  parseGoogleSignupHandoff,
  parseIncompleteSignup,
  parsePricingHandoff,
  parseSignupDraft,
  passwordProblems,
  pathFromParams,
  paymentIncompleteAsDraftPrompt,
  phonePlaceholder,
  phonePrefix,
  phoneProblem,
  phoneWithPrefix,
  planHasTrial,
  planLinkNote,
  planSellable,
  prettyNumber,
  prevStep,
  provisionState,
  railIndexFor,
  railStepsFor,
  readGoogleNewSignup,
  readIncompleteSignupPayload,
  readSignupCredentialsIncompletePayload,
  readSignupDraftFromVerify,
  readSignupDraftPrompt,
  readSignupNumberIncompletePayload,
  requestErrorText,
  resolveGoogleSignupHandoff,
  restoreFlow,
  resumeStep,
  safeStep,
  seatCeiling,
  seatEntry,
  seatPricePerMonth,
  secondsLeft,
  serializeFlow,
  signupPayload,
  signupResultPayload,
  signupStatusQueryKey,
  splitName,
  stepAfterPlanPicked,
  stepFromParam,
  stepsFor,
  subtotal,
  taxCalculationIdOf,
  taxFromQuoteResponse,
  taxQuoteBody,
  trialEndsOn,
  trialHeading,
  trialNeedsCard,
  trialNoun,
  trialPlanOf,
  withStep
});
