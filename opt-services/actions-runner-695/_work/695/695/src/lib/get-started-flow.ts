import { CURRENCY_SYMBOL } from '@/lib/billing-money';
import { pricingTabsFor, productOf, type PricingPlan } from '@/lib/pricing-cards';
/* The get-started flow: the order of the steps, and every decision the screens
 * make that does not need a server.
 *
 * Both Google and "Sign up with your email" prove identity before /pricing.
 * Google proves the email on the welcome screen; email sign-up opens the
 * identify modal (name, work email, then the six-digit code) first. After a
 * plan is chosen, both paths return here with identity already proved and
 * land on company name/phone — then street address, then the path's own steps.
 *
 * A deep link that already has a planId but no proved email still opens the
 * identify modal, then continues into onboarding (no second trip to pricing).
 */

export type StartPath = 'trial' | 'buy' | 'free';

export type StartStep =
  | 'welcome'
  | 'identify'
  | 'verify'
  | 'account'
  | 'company'
  | 'team'
  | 'plan'
  | 'payment'
  | 'review'
  | 'creating'
  | 'number'
  | 'done'
  | 'exists';

/** Identify is a modal (no rail). The code ("verify") is a real rail step for
    email sign-up. Legacy saved sessions that still name "account" map to
    identify or company in safeStep. */
export const GATE_STEPS: StartStep[] = ['identify'];

/** Is this step asked for in the pop-up rather than on a page of its own? */
export const isGateStep = (step: StartStep): boolean => GATE_STEPS.includes(step);

/**
 * After a plan is already chosen (pricing CTA or return from /pricing):
 * proved identity (email OTP / Google) goes to company name/phone; otherwise
 * the welcome signup screen so they can pick Google or email — not the
 * identify modal alone.
 */
export const stepAfterPlanPicked = (options: { skipOtp?: boolean } = {}): StartStep =>
  options.skipOtp ? 'account' : 'welcome';

/** Session key: verified identity while the customer picks a plan on /pricing. */
export const PRICING_HANDOFF_STORAGE_KEY = 'gs_pricing_handoff';

export type PricingHandoff = {
  email: string;
  name: string;
  credential: string;
};

export const parsePricingHandoff = (raw: unknown): PricingHandoff | null => {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const o = JSON.parse(raw);
    const email = String(o?.email || '').trim();
    if (!email) return null;
    return {
      email,
      name: String(o?.name || '').trim(),
      credential: String(o?.credential || '').trim(),
    };
  } catch {
    return null;
  }
};

/** Session key: incomplete unpaid signup — resume directly on payment (plan already chosen). */
export const INCOMPLETE_SIGNUP_STORAGE_KEY = 'gs_incomplete_signup';

/** Session key: paid signup with no main number — resume on setting-up / number. */
export const NUMBER_INCOMPLETE_SIGNUP_STORAGE_KEY = 'gs_number_incomplete_signup';

export type IncompleteSignupResume = {
  email: string;
  uuid: string;
  company_uuid: string;
  plan_uuid: string;
  token: string;
  first_name: string;
  last_name: string;
  phone: string;
  company_name: string;
  company_address: string;
  company_city: string;
  company_state: string;
  company_country: string;
  company_postal_code: string;
  is_trial: boolean;
  licenses: number;
  plan_duration: number;
};

export const parseIncompleteSignup = (raw: unknown): IncompleteSignupResume | null => {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const email = String(o.email || '').trim();
  const uuid = String(o.uuid || '').trim();
  const company_uuid = String(o.company_uuid || '').trim();
  const plan_uuid = String(o.plan_uuid || '').trim();
  if (!email || !uuid || !company_uuid || !plan_uuid) return null;
  return {
    email,
    uuid,
    company_uuid,
    plan_uuid,
    token: String(o.token || '').trim(),
    first_name: String(o.first_name || '').trim(),
    last_name: String(o.last_name || '').trim(),
    phone: String(o.phone || '').trim(),
    company_name: String(o.company_name || '').trim(),
    company_address: String(o.company_address || '').trim(),
    company_city: String(o.company_city || '').trim(),
    company_state: String(o.company_state || '').trim(),
    company_country: String(o.company_country || '').trim(),
    company_postal_code: String(o.company_postal_code || '').trim(),
    is_trial: o.is_trial === 'Y' || o.is_trial === true,
    licenses: Number(o.licenses || 1) || 1,
    plan_duration: Number(o.plan_duration || 1) || 1,
  };
};

export const readIncompleteSignupPayload = (errorOrData: unknown): IncompleteSignupResume | null => {
  const res = errorOrData as any;
  const data = res?.response?.data ?? res?.data ?? res;
  const inner = data?.data ?? data;
  const code = String(data?.code || inner?.code || '').trim();
  const message = String(data?.message || inner?.message || '').toLowerCase();
  const isIncomplete =
    code === 'SIGNUP_PAYMENT_INCOMPLETE' ||
    message.includes('signup payment incomplete') ||
    message.includes('finish payment');
  if (!isIncomplete) return null;
  return parseIncompleteSignup({ ...inner, ...data, ...(inner?.result || {}) });
};

/**
 * Paid signup that never bought a main number. Same payload shape as payment
 * incomplete, but get-started resumes on setting-up / number instead of payment.
 */
export const readSignupNumberIncompletePayload = (
  errorOrData: unknown,
): IncompleteSignupResume | null => {
  const res = errorOrData as any;
  /* Error: response.data | Success axios: .data | Soft success body: data.result */
  const root = res?.response?.data ?? res?.data ?? res;
  const result =
    root?.data?.result ??
    root?.result ??
    (root?.data && typeof root.data === 'object' && root.data.code ? root.data : null) ??
    root;
  const code = String(result?.code || root?.code || root?.data?.code || '').trim();
  const message = String(
    root?.message || root?.data?.message || result?.message || '',
  ).toLowerCase();
  const isNumberIncomplete =
    code === 'SIGNUP_NUMBER_INCOMPLETE' ||
    message.includes('signup number incomplete') ||
    message.includes('pending signup') ||
    (message.includes('main number') && message.includes('finish'));
  if (!isNumberIncomplete) return null;
  return parseIncompleteSignup({ ...result, ...(typeof root?.data === 'object' ? root.data : {}), ...root });
};

/**
 * Account that has a main number but never received the Login Credentials email.
 * Soft success — resume after OTP to the done screen and resend.
 */
export const readSignupCredentialsIncompletePayload = (
  errorOrData: unknown,
): IncompleteSignupResume | null => {
  const res = errorOrData as any;
  const root = res?.response?.data ?? res?.data ?? res;
  const result =
    root?.data?.result ??
    root?.result ??
    (root?.data && typeof root.data === 'object' && root.data.code ? root.data : null) ??
    root;
  const code = String(result?.code || root?.code || root?.data?.code || '').trim();
  const message = String(
    root?.message || root?.data?.message || result?.message || '',
  ).toLowerCase();
  const isCredentialsIncomplete =
    code === 'SIGNUP_CREDENTIALS_INCOMPLETE' ||
    (message.includes('login details') && message.includes('not sent')) ||
    (message.includes('credentials') && message.includes('incomplete'));
  if (!isCredentialsIncomplete) return null;
  return parseIncompleteSignup({ ...result, ...(typeof root?.data === 'object' ? root.data : {}), ...root });
};

/** Mid-funnel draft detected on email check (before OTP). */
export type SignupDraftPrompt = {
  email: string;
  draft: SignupDraftView;
  /** Paid account with no main number yet — same continue modal as a draft. */
  numberResume?: IncompleteSignupResume;
  /** Created account that never finished payment — resume payment after OTP. */
  paymentResume?: IncompleteSignupResume;
  /** Has number but Login Credentials email never sent — resume done / resend. */
  credentialsResume?: IncompleteSignupResume;
};

/** Read SIGNUP_DRAFT_EXISTS from a failed /validator/account call. */
export const readSignupDraftPrompt = (errorOrData: unknown): SignupDraftPrompt | null => {
  const res = errorOrData as any;
  const data = res?.response?.data ?? res?.data ?? res;
  const inner = data?.data ?? data;
  const code = String(data?.code || inner?.code || '').trim();
  const message = String(data?.message || inner?.message || '').toLowerCase();
  const isDraft =
    code === 'SIGNUP_DRAFT_EXISTS' ||
    message.includes('already started signing up') ||
    message.includes('continue where you left off');
  if (!isDraft) return null;
  const email = String(inner?.email || data?.email || '').trim().toLowerCase();
  const draft = parseSignupDraft(inner?.signup_draft ?? data?.signup_draft);
  if (!email || !draft) return null;
  return { email, draft };
};

/** Short label for where a draft left off (shown in the resume choice). */
export const draftResumeLabel = (draft: SignupDraftView | null | undefined): string => {
  const step = String(draft?.step || '').trim();
  if (step === 'payment') return 'payment';
  if (step === 'plan') return 'choosing a plan';
  if (step === 'team') return 'telling us about your team';
  if (step === 'company') return 'your company address';
  if (step === 'account') return 'company details';
  if (step === 'number' || step === 'creating') return 'choosing your main number';
  return 'signing up';
};

/** Build the identify resume prompt for a paid signup that still needs a number. */
export const numberIncompleteAsDraftPrompt = (
  inc: IncompleteSignupResume,
): SignupDraftPrompt => ({
  email: String(inc.email || '').trim().toLowerCase(),
  draft: {
    step: 'number',
    path: inc.is_trial ? 'trial' : 'buy',
    payload: {
      form: formFromIncompleteSignup(inc),
      planUuid: inc.plan_uuid,
      seats: inc.licenses,
    },
  },
  numberResume: inc,
});

/** Build the identify resume prompt for a signup that still needs payment. */
export const paymentIncompleteAsDraftPrompt = (
  inc: IncompleteSignupResume,
): SignupDraftPrompt => ({
  email: String(inc.email || '').trim().toLowerCase(),
  draft: {
    step: 'payment',
    path: inc.is_trial ? 'trial' : 'buy',
    payload: {
      form: formFromIncompleteSignup(inc),
      planUuid: inc.plan_uuid,
      seats: inc.licenses,
    },
  },
  paymentResume: inc,
});

/** Build the identify resume prompt when Login Credentials were never emailed. */
export const credentialsIncompleteAsDraftPrompt = (
  inc: IncompleteSignupResume,
): SignupDraftPrompt => ({
  email: String(inc.email || '').trim().toLowerCase(),
  draft: {
    step: 'creating',
    path: inc.is_trial ? 'trial' : 'buy',
    payload: {
      form: formFromIncompleteSignup(inc),
      planUuid: inc.plan_uuid,
      seats: inc.licenses,
    },
  },
  credentialsResume: inc,
});

/** Form fields restored from an incomplete signup row. */
export const formFromIncompleteSignup = (inc: IncompleteSignupResume) => ({
  first_name: inc.first_name,
  last_name: inc.last_name,
  email: inc.email,
  phone: inc.phone,
  company_name: inc.company_name,
  password: '',
  company_address: inc.company_address,
  company_city: inc.company_city,
  company_state: inc.company_state,
  company_country: inc.company_country,
  company_postal_code: inc.company_postal_code,
  timezone: '',
});

/** Session key for the OTP-issued draft token (same browser only; new device re-verifies). */
export const SIGNUP_DRAFT_TOKEN_KEY = 'gs_draft_token';

export type SignupDraftView = {
  step: StartStep;
  path: StartPath;
  payload: {
    form?: Partial<AccountForm>;
    planUuid?: string;
    cycle?: string;
    seats?: number;
    team?: Record<string, string>;
  };
  expires_at?: string;
  updated_at?: string;
};

export const parseSignupDraft = (raw: unknown): SignupDraftView | null => {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const step = String(o.step || '').trim() as StartStep;
  const path = String(o.path || '').trim() as StartPath;
  if (!['account', 'company', 'team', 'plan', 'payment'].includes(step)) return null;
  if (!['buy', 'trial', 'free'].includes(path)) return null;
  const payload = (o.payload && typeof o.payload === 'object' ? o.payload : {}) as SignupDraftView['payload'];
  return {
    step,
    path,
    payload,
    expires_at: o.expires_at ? String(o.expires_at) : undefined,
    updated_at: o.updated_at ? String(o.updated_at) : undefined,
  };
};

/** Read draft + token from a verify-otp success body. */
export const readSignupDraftFromVerify = (
  response: unknown,
): {
  draftToken: string;
  draft: SignupDraftView | null;
  incomplete: IncompleteSignupResume | null;
  numberIncomplete: IncompleteSignupResume | null;
} => {
  const res = response as any;
  const result = res?.data?.result ?? res?.result ?? res?.data?.data?.result ?? {};
  const incomplete =
    result?.signup_payment_incomplete || result?.code === 'SIGNUP_PAYMENT_INCOMPLETE'
      ? parseIncompleteSignup(result)
      : readIncompleteSignupPayload(response);
  const numberIncomplete =
    result?.signup_number_incomplete || result?.code === 'SIGNUP_NUMBER_INCOMPLETE'
      ? parseIncompleteSignup(result)
      : readSignupNumberIncompletePayload(response);
  const draftToken = String(result?.draft_token || '').trim();
  const draft = parseSignupDraft(result?.signup_draft);
  return { draftToken, draft, incomplete, numberIncomplete };
};

/** Build the body for PUT /api/signup/draft (never includes password). */
export const buildSignupDraftBody = (opts: {
  draftToken: string;
  step: StartStep;
  path: StartPath;
  form: AccountForm;
  planUuid: string;
  cycle: string;
  seats: number;
  team: Record<string, string>;
}) => ({
  draft_token: opts.draftToken,
  step: opts.step,
  path: opts.path,
  payload: {
    form: { ...opts.form, password: '' },
    planUuid: opts.planUuid,
    cycle: opts.cycle,
    seats: opts.seats,
    team: opts.team,
  },
});

/** Merge a server draft into local form fields (password never restored). */
export const formFromSignupDraft = (draft: SignupDraftView, emailFallback = ''): AccountForm => {
  const f = draft.payload?.form || {};
  return {
    first_name: String(f.first_name || ''),
    last_name: String(f.last_name || ''),
    email: String(f.email || emailFallback || ''),
    phone: String(f.phone || ''),
    company_name: String(f.company_name || ''),
    password: '',
    company_country: String(f.company_country || ''),
    company_state: String(f.company_state || ''),
    company_city: String(f.company_city || ''),
    company_address: String(f.company_address || ''),
    company_postal_code: String(f.company_postal_code || ''),
    timezone: String(f.timezone || ''),
  };
};

/** The steps a path walks once a plan is chosen, in order. Identity is proved
    before pricing (email identify modal, or Google on welcome). When returning
    with a plan, `skipOtp` leaves identify out and starts at company name/phone,
    then address, then the path's own steps. A deep link with a plan but no
    proved email still includes identify. "exists" is a detour and is never in
    the list. Gate steps stay in the list for next/prev but are filtered out of
    the progress rail. */
export const stepsFor = (path: StartPath, options: { trialNeedsCard?: boolean; skipOtp?: boolean } = {}): StartStep[] => {
  const rest: StartStep[] =
    path === 'trial'
      ? /* A card is asked for before the trial starts (saved, not charged) so the
           plan carries on by itself when the trial ends - the shape most paid
           business tools use. The super-admin can switch it off per plan. */
        options.trialNeedsCard === false
        ? ['account', 'company', 'team', 'creating', 'number']
        : ['account', 'company', 'team', 'payment', 'creating', 'number']
      : path === 'free'
        ? /* A plan with no monthly fee has nothing to pay for and no seats to choose. */
          ['account', 'company', 'creating', 'number']
        : ['account', 'company', 'plan', 'payment', 'creating', 'number'];
  if (options.skipOtp) return rest;
  return ['identify', ...rest];
};

/** Rail steps only — identify is a modal and is left out. */
export const railStepsFor = (path: StartPath, options: { trialNeedsCard?: boolean; skipOtp?: boolean } = {}): StartStep[] =>
  stepsFor(path, options).filter((s) => !isGateStep(s));

/** The labels the progress rail shows for a path. */
export const RAIL_LABELS: Record<StartStep, string> = {
  welcome: 'Account',
  identify: 'Email',
  verify: 'Verify',
  account: 'Company',
  company: 'Address',
  team: 'Your team',
  plan: 'Plan',
  payment: 'Payment',
  review: 'Review',
  creating: 'Setting up',
  number: 'Number',
  done: 'Number',
  exists: 'Account',
};

/** Where the rail's highlight sits for a step: detours map onto the step they
    belong to, and the finished screen sits past the last dot so every dot is
    ticked. */
export const railIndexFor = (path: StartPath, step: StartStep, options: { trialNeedsCard?: boolean; skipOtp?: boolean } = {}): number => {
  const list = railStepsFor(path, options);
  /* Welcome and the identify modal draw no rail. The code step does, when
     this path includes it. */
  if (isGateStep(step) || step === 'welcome') return -1;
  if (step === 'exists') return list.indexOf('account');
  if (step === 'done') return list.length;
  return list.indexOf(step);
};

export const nextStep = (path: StartPath, current: StartStep, options: { trialNeedsCard?: boolean; skipOtp?: boolean } = {}): StartStep | null => {
  const list = stepsFor(path, options);
  const i = list.indexOf(current);
  return i >= 0 && i < list.length - 1 ? list[i + 1] : null;
};

export const prevStep = (path: StartPath, current: StartStep, options: { trialNeedsCard?: boolean; skipOtp?: boolean } = {}): StartStep | null => {
  const list = stepsFor(path, options);
  const i = list.indexOf(current);
  return i > 0 ? list[i - 1] : null;
};

/* --- plans and seats ---------------------------------------------------- */

export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'SIX_MONTH' | 'YEARLY';

export interface PlanCost {
  type: BillingCycle;
  original_price: number;
  discount_price?: number;
  discount_enabled?: boolean;
  discount?: number;
}

export interface PlanRow {
  uuid: string;
  plan_name?: string;
  /** The plan's seat ceiling; 0 or null means no ceiling. */
  licenses?: number | null;
  is_trial?: number | boolean | null;
  trial_period?: number | null;
  custom_plan?: 'Yes' | 'No';
  trial_requires_card?: 'Y' | 'N' | null;
  cost?: PlanCost[];
  product_line?: string | null;
}

/** Whether a NEW account may sign up to this plan. New accounts choose from
    the four lines the pricing page sells (PRICING_TABS); a line that is still
    sold to the companies already on it - Contact centre - is not offered here,
    so an old deep link or the no-link fallback cannot start a new company on
    it. Existing accounts never pass through this flow: their plan is on their
    company record, renews on its own snapshot, and is managed from the
    billing screens, which walk the full PRODUCT_ORDER. */
export const openToNewAccounts = (plan: PlanRow | null | undefined, plans: PlanRow[] = []): boolean =>
  !!plan && pricingTabsFor((plans.length ? plans : [plan]) as unknown as PricingPlan[]).includes(productOf(plan as unknown as PricingPlan));

const tabRank = (plan: PlanRow, plans: PlanRow[]): number =>
  pricingTabsFor(plans as unknown as PricingPlan[]).indexOf(productOf(plan as unknown as PricingPlan));

/** Whether this plan's trial asks for a card (the admin's switch; default yes). */
export const trialNeedsCard = (plan: PlanRow | null | undefined): boolean => plan?.trial_requires_card !== 'N';

/** The price of one seat for one month on this cycle, after any discount. */
export const seatPricePerMonth = (plan: PlanRow | null | undefined, cycle: BillingCycle): number => {
  const row = (plan?.cost || []).find((c) => c.type === cycle);
  if (!row) return 0;
  const months = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 }[cycle];
  const price = row.discount_enabled && row.discount_price ? row.discount_price : row.original_price;
  return Math.round(((Number(price) || 0) / months) * 100) / 100;
};

/** The seat ceiling of a plan; Infinity when it has none. */
export const seatCeiling = (plan: PlanRow | null | undefined): number => {
  const n = Number(plan?.licenses);
  return n > 0 ? n : Number.POSITIVE_INFINITY;
};

/** Keep a typed seat count inside 1..ceiling. */
export const clampSeats = (value: unknown, plan: PlanRow | null | undefined): number => {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, seatCeiling(plan));
};

/** Subtotal before tax for seats on a cycle, in the plan's currency. */
export const subtotal = (plan: PlanRow | null | undefined, seats: number, cycle: BillingCycle): number => {
  const months = { MONTHLY: 1, QUARTERLY: 3, SIX_MONTH: 6, YEARLY: 12 }[cycle];
  return Math.round(seatPricePerMonth(plan, cycle) * months * seats * 100) / 100;
};

export const CYCLE_LABELS: Record<BillingCycle, string> = {
  MONTHLY: 'Monthly',
  QUARTERLY: 'Every 3 months',
  SIX_MONTH: 'Every 6 months',
  YEARLY: 'Annual',
};

/* The API's plan_duration is a number of months and accepts only 1 or 12
   (UserValidator: Joi.number().valid(1, 12)), so only those two cycles can be
   bought at sign-up; the quarterly and six-month rows on a plan are for
   renewals from Billing. */
export const CYCLE_TO_DURATION: Record<BillingCycle, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SIX_MONTH: 6,
  YEARLY: 12,
};

/** The cycles the sign-up API accepts, in the order the screen offers them. */
export const SIGNUP_CYCLES: BillingCycle[] = ['YEARLY', 'MONTHLY'];

/** The cycles a plan can actually be bought on: the API's two, with a real price. */
export const cyclesFor = (plan: PlanRow | null | undefined): BillingCycle[] =>
  SIGNUP_CYCLES.filter((c) => seatPricePerMonth(plan, c) > 0);

const priceOf = (plan: PlanRow | null | undefined, cycle: BillingCycle): { list: number; charged: number } | null => {
  const row = (plan?.cost || []).find((c) => c.type === cycle);
  if (!row) return null;
  const list = Number(row.original_price);
  if (!Number.isFinite(list)) return null;
  const charged = row.discount_enabled && Number(row.discount_price) > 0 ? Number(row.discount_price) : list;
  return { list, charged };
};

/** A plan with no monthly fee at all (pay as you go). */
export const isFreePlan = (plan: PlanRow | null | undefined): boolean => {
  const m = priceOf(plan, 'MONTHLY');
  const y = priceOf(plan, 'YEARLY');
  return !!plan && m !== null && m.list === 0 && (y === null || y.list === 0);
};

/** A plan the flow can sell on its own: a monthly price above zero and a
    yearly row that is not nonsense (cheaper than a month, or a "discount"
    above the list price). Anything else goes to sales. */
export const planSellable = (plan: PlanRow | null | undefined): boolean => {
  const m = priceOf(plan, 'MONTHLY');
  if (!m || m.list <= 0) return false;
  const y = priceOf(plan, 'YEARLY');
  if (y && y.list > 0 && (y.list < m.list || y.charged > y.list)) return false;
  return true;
};

/** Whether a plan offers a free trial: the same rule as the pricing page and
    the server (trial_period > 0; the is_trial flag is not consulted). */
export const planHasTrial = (plan: PlanRow | null | undefined): boolean => Number(plan?.trial_period) > 0;

/** The plan a trial link without a plan lands on: the first sellable plan
    with a trial. A plan the flow cannot sell is not trialled either. */
export const trialPlanOf = (plans: PlanRow[]): PlanRow | null => plans.find((p) => planHasTrial(p) && planSellable(p)) || null;

/** The plan a link lands on. The uuid in the link wins when the flow can sell
    that plan (a real price, or no fee at all); a plan whose price rows are
    nonsense is left to sales, so the link falls back to the first plan the
    flow can sell - the first with a trial when the link asked for one. */
export const choosePlan = (plans: PlanRow[], planUuid: string, linkPath: StartPath): PlanRow | null => {
  const hit = planUuid ? plans.find((p) => p.uuid === planUuid) || null : null;
  if (hit && openToNewAccounts(hit, plans) && (planSellable(hit) || isFreePlan(hit))) return hit;
  /* The fallback walks the tabs in the pricing page's order, so a visitor with
     no link lands where the page does - Business phone first - rather than on
     whichever plan the API happened to list first. */
  const buyable = plans
    .filter((p) => openToNewAccounts(p, plans) && planSellable(p))
    .sort((a, b) => tabRank(a, plans) - tabRank(b, plans));
  return (linkPath === 'trial' ? trialPlanOf(buyable) : null) || buyable[0] || null;
};

/** "buy" turns into "free" once the plan turns out to have no fee, and
    "trial" turns into "buy" (or "free") when the plan offers no trial: the
    server refuses a trial on such a plan (PLAN_HAS_NO_TRIAL), so nobody is
    walked to the card step for nothing. */
export const effectivePath = (path: StartPath, plan: PlanRow | null | undefined): StartPath => {
  if (path === 'trial' && plan && !planHasTrial(plan)) path = 'buy';
  return path === 'buy' && isFreePlan(plan) ? 'free' : path;
};

/** The day a trial started today ends, as people write it. */
export const trialEndsOn = (plan: PlanRow | null | undefined, from: Date = new Date()): string => {
  const days = Math.max(0, Math.floor(Number(plan?.trial_period) || 0));
  const d = new Date(from.getTime() + days * 86400000);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });
};

/* --- what the server said ---------------------------------------------- */

export type ExistsReason = 'phone' | 'company' | 'email' | null;

/**
 * Why the account check refused. The API answers with words, not codes, so
 * the words are matched here in one place. Anything unrecognised is null and
 * the screen shows the message as it came.
 */
export const existsReason = (message: unknown): ExistsReason => {
  const text = String(message || '').toLowerCase();
  /* Mid-funnel draft / number-incomplete / credentials-incomplete are not a finished account. */
  if (
    text.includes('already started signing up') ||
    text.includes('continue where you left off') ||
    text.includes('signup number incomplete') ||
    text.includes('pending signup') ||
    text.includes('signup incomplete') ||
    (text.includes('login details') && text.includes('not sent')) ||
    (text.includes('main number') && text.includes('finish'))
  ) {
    return null;
  }
  /* "Please use a valid mobile phone number." also contains "phone"; only a
     message that says the thing is taken is a duplicate. */
  if (!/(already|exist|taken|in use|duplicate)/.test(text)) return null;
  if (text.includes('phone') || text.includes('mobile')) return 'phone';
  if (text.includes('company')) return 'company';
  if (text.includes('email')) return 'email';
  return null;
};

export const EXISTS_COPY: Record<Exclude<ExistsReason, null>, { title: string; body: string }> = {
  company: {
    title: 'This company already uses MCM',
    body: 'A company with this name already has an account. Creating a second one would split your team across two companies.',
  },
  phone: {
    title: 'This mobile number already has an account',
    body: 'That number is the sign-in for an existing account. Use a different mobile, or log in to the account it belongs to.',
  },
  email: {
    title: 'This email already has an account',
    body: 'Log in instead, or reset your password if you have forgotten it.',
  },
};

/* --- setting things up ------------------------------------------------- */

export interface SignupStatus {
  workspace_ready: boolean;
  numbers: number;
  is_trial: boolean;
  payment_verified: boolean;
}

export type ProvisionState = 'working' | 'ready' | 'stuck';

/** How long to keep polling before saying it is stuck: about 90 seconds at 3 s. */
export const PROVISION_MAX_POLLS = 30;

/** The seconds between two checks of the server. */
export const PROVISION_POLL_MS = 3000;

/**
 * The cache key for the status check. It names the sign-up and nothing else.
 * It must NOT carry the poll count: a key that changes after every answer makes
 * the query fetch again at once, so the checks run back to back and the
 * PROVISION_MAX_POLLS allowance is spent in seconds, not in about 90.
 */
export const signupStatusQueryKey = (token: string) => ['signupStatus', token] as const;

/** What the "Setting things up" screen shows, from the status and how long it has waited. */
export const provisionState = (status: SignupStatus | null, polls: number): ProvisionState => {
  if (status?.workspace_ready) return 'ready';
  if (polls >= PROVISION_MAX_POLLS) return 'stuck';
  return 'working';
};

/* --- payloads ----------------------------------------------------------- */

export interface AccountForm {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company_name: string;
  password: string;
  company_country: string;
  company_state: string;
  company_city: string;
  company_address: string;
  company_postal_code: string;
  timezone: string;
}

/** A first and last name from one typed name, since the API wants both. */
export const splitName = (full: unknown): { first_name: string; last_name: string } => {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { first_name: '', last_name: '' };
  return { first_name: parts[0], last_name: parts.slice(1).join(' ') || parts[0] };
};

/** The digits of a phone with one leading plus, the way the API stores it. */
export const e164 = (raw: unknown): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits ? `+${digits}` : '';
};

/** Password rule: 12+ characters, mixed case, a number. */
export const passwordProblems = (value: unknown): string[] => {
  const text = String(value || '');
  const problems: string[] = [];
  if (text.length < 12) problems.push('at least 12 characters');
  if (!/[a-z]/.test(text) || !/[A-Z]/.test(text)) problems.push('upper and lower case');
  if (!/\d/.test(text)) problems.push('a number');
  return problems;
};

/**
 * The body of the pop-up's check: the email on its own. The server answers
 * EMAIL_NOT_UNIQUE when that address already has an account, which is how the
 * pop-up can send somebody to log in before a code is ever sent. The company,
 * the mobile and the plan are not known yet and are left out; the full check
 * below runs again on the details screen, once they are.
 */
export const identifyCheckPayload = (email: unknown) => ({
  email: String(email || '').trim().toLowerCase(),
});

/** The body of the account check, from the form. */
export const accountCheckPayload = (form: AccountForm, planUuid: string) => ({
  email: form.email.trim().toLowerCase(),
  company_name: form.company_name.trim(),
  plan_uuid: planUuid,
  phone: e164(form.phone),
  timezone: form.timezone,
});

/** The body of the sign-up call, from the form and the choices. */
export const signupPayload = (input: {
  form: AccountForm;
  planUuid: string;
  seats: number;
  cycle: BillingCycle;
  isTrial: boolean;
  taxCalculationId?: string;
  amount?: number | string;
  paymentMethodId?: string;
  deviceId: string;
  websiteUuid?: string;
  captchaToken?: string;
}) => {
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
    tax_calculation_id: input.taxCalculationId || '',
    is_trial: input.isTrial ? 'Y' : 'N',
    device_id: input.deviceId,
    ...(input.websiteUuid ? { website_uuid: input.websiteUuid } : {}),
    ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
    ...(input.paymentMethodId
      ? { payment: { amount: input.isTrial ? '0.00' : String(input.amount ?? 0), payment_method_id: input.paymentMethodId } }
      : {}),
  };
};

/** Body for POST /api/plan/calculate-tax from the company address already on the form. */
export const taxQuoteBody = (input: {
  planUuid: string;
  licenses: number;
  planDuration: number;
  form: Pick<AccountForm, 'company_address' | 'company_country' | 'company_state' | 'company_city' | 'company_postal_code'>;
  websiteUuid?: string;
}) => ({
  plan_uuid: input.planUuid,
  licenses: input.licenses,
  plan_duration: input.planDuration,
  line1: input.form.company_address,
  country: input.form.company_country,
  state: input.form.company_state,
  city: String(input.form.company_city || ''),
  postal_code: input.form.company_postal_code,
  type: 'SIGNUP',
  ...(input.websiteUuid ? { website_uuid: input.websiteUuid } : {}),
});

/** Unwrap the tax quote from the API client's nested success envelope. */
export const taxFromQuoteResponse = (res: any): any =>
  res?.data?.data?.result || res?.data?.result || res?.data?.data || res?.data || null;

export const taxCalculationIdOf = (tax: any): string => String(tax?.tax_calculation_id || '').trim();

/** The state the existing number-choice screen expects, from the sign-up answer. */
export const numberScreenState = (result: any, planUuid: string, didCountries: unknown[] = []) => {
  const auth = result?.auth || {};
  const token = String(result?.token || '');
  return {
    isLogin: false,
    signUpResponseData: { current: { ...auth, token } },
    didCountries,
    planUuid,
    accessToken: token,
  };
};

/* --- the number step ---------------------------------------------------- */

export interface NumberCountry {
  label: string;
  value: string;
}

/** The countries a sign-up may choose its main number in (ISO-2). This is
    the one place to widen the list: the plan record's did_countries and the
    general country list are narrowed to it, never the other way round. */
export const SIGNUP_NUMBER_COUNTRIES: readonly string[] = ['US'];

/** What the number step offers when the allow-list leaves nothing, in the
    shape the screen's select and the number search (country_iso) want. */
export const SIGNUP_NUMBER_COUNTRY_FALLBACK: NumberCountry = { label: 'United States', value: 'US' };

/** Is this ISO-2 code a country a sign-up may pick a number in? */
export const isSignupNumberCountry = (iso: unknown): boolean =>
  SIGNUP_NUMBER_COUNTRIES.some((c) => c.toUpperCase() === String(iso || '').trim().toUpperCase());

/** The countries a number may be bought in: the plan's own list first, else
    the general country list, each narrowed to SIGNUP_NUMBER_COUNTRIES; and
    the fallback entry alone when neither list leaves anything. */
export const numberCountryOptions = (planCountries: any[], fallbackRows: any[]): NumberCountry[] => {
  const seen = new Set<string>();
  const out: NumberCountry[] = [];
  const push = (label: unknown, value: unknown) => {
    const iso = String(value || '').trim().toUpperCase();
    const name = String(label || '').trim();
    if (!iso || !name || seen.has(iso) || !isSignupNumberCountry(iso)) return;
    seen.add(iso);
    out.push({ label: name, value: iso });
  };
  (Array.isArray(planCountries) ? planCountries : []).forEach((c) => push(c?.country_name || c?.name, c?.country_code_iso2 || c?.country_iso || c?.iso || c?.code));
  if (out.length) return out;
  (Array.isArray(fallbackRows) ? fallbackRows : []).forEach((c) => push(c?.country_name || c?.name, c?.country_code_iso2 || c?.country_iso || c?.isoCode || c?.iso || c?.code));
  return out.length ? out : [{ ...SIGNUP_NUMBER_COUNTRY_FALLBACK }];
};

/* The kinds of number a self-serve sign-up may pick, as the carrier's own
   type names, lower-cased. Toll-free came off this list on 15 Sep 2026: the
   main number a brand-new customer chooses is the one their callers dial and
   see, and that is a local number. A toll-free number is a second, different
   purchase - different economics, and a customer who wants one almost always
   wants it alongside a local number rather than instead of it.

   This is deliberately NOT the same list as `isSellableNumberType` in
   did-inventory.ts, which the Add Number wizard and the number stock screens
   use. Those still sell toll-free. Narrowing what we put in front of a
   stranger at sign-up must not take a type away from a customer who already
   has an account and already pays for it. */
const SIGNUP_NUMBER_TYPE_NAMES: readonly string[] = ['local'];

/** Is this carrier number-type row one a sign-up may choose? It is fed the
    same rows as isSellableNumberType, so it reads the same two fields - the
    carrier's list calls the name `name`, an already-mapped option `label`. */
export const isSignupNumberType = (item: unknown): boolean => {
  const row = item as { name?: unknown; label?: unknown } | null | undefined;
  return SIGNUP_NUMBER_TYPE_NAMES.includes(String(row?.name ?? row?.label ?? '').trim().toLowerCase());
};

/* The customer-facing name of a carrier number type, and the line of small
   print under each type card. Both still know about toll-free even though
   sign-up no longer offers it: NUMBER_TYPE_HINT is read by the shared
   NumberPicker, which the Add Number wizard uses with toll-free cards, and
   a label mapper that quietly stopped naming a type would print the carrier's
   raw catalogue string on that screen instead. */
/** The customer-facing name of a carrier number type. */
export const numberTypeLabel = (name: unknown): string => {
  const text = String(name || '').trim().toLowerCase();
  if (text.startsWith('toll')) return 'Toll-free';
  if (text === 'local') return 'Local';
  return String(name || '').trim();
};

export const NUMBER_TYPE_HINT: Record<string, string> = {
  Local: 'A number with an area code near you.',
  'Toll-free': 'Free for callers anywhere in the country.',
};

export type NumberListStage =
  | 'choose-type'
  | 'loading'
  | 'stock'
  | 'choose-region'
  | 'choose-area'
  | 'choose-group'
  | 'carrier'
  | 'none';

/**
 * What the number list shows. Our own stock answers from country and type
 * alone; only when the shelf is empty does the screen ask for a region, an
 * area code and (when the carrier offers several) a prefix group, because
 * that is how a carrier search is keyed.
 */
export const numberListStage = (s: {
  typeId: string;
  loading: boolean;
  source: 'inventory' | 'carrier' | 'empty' | null;
  regionId: string;
  areaId: string;
  groupId: string;
  groupCount: number;
  count: number;
}): NumberListStage => {
  if (!s.typeId) return 'choose-type';
  if (s.loading) return 'loading';
  if (s.source === 'inventory' && s.count > 0) return 'stock';
  if (!s.regionId) return 'choose-region';
  if (!s.areaId) return 'choose-area';
  if (!s.groupId) return s.groupCount === 0 ? 'none' : 'choose-group';
  return s.count > 0 ? 'carrier' : 'none';
};

/** A carrier's number list can change under us; the list is refreshed and the
    pick cleared after this long, the same window the old screen used. */
export const PURCHASE_WINDOW_SECONDS = 120;

export const secondsLeft = (deadline: number, now: number): number => Math.max(0, Math.ceil((deadline - now) / 1000));

export const countdownLabel = (seconds: number): string =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

/** A phone number the way people read it; North American numbers are grouped,
    everything else keeps its plus and digits. */
export const prettyNumber = (raw: unknown): string => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11 && digits.startsWith('1')) return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  return `+${digits}`;
};

/** The body of the number purchase, the same one the old screen sends. */
export const buyNumberPayload = (input: {
  number: string;
  didId: string;
  userUuid: string;
  companyUuid: string;
  deviceId: string;
  apiBase: string;
  features?: unknown;
}) => ({
  caller_id: String(input.number),
  did_id: [String(input.didId)],
  uuid: input.userUuid,
  company_uuid: input.companyUuid,
  type: 'signup' as const,
  device_id: input.deviceId,
  callback_url: `${input.apiBase}/api/didw/callback`,
  features: Array.isArray(input.features) ? input.features : [],
});

/** What the number purchase needs before it can be sent; empty when it can. */
export const buyNumberProblems = (input: { number: string; didId: string; userUuid: string; companyUuid: string }): string[] => {
  const problems: string[] = [];
  if (!input.didId || !input.number) problems.push('pick a number first');
  if (!input.userUuid) problems.push('the sign-up did not return your user id');
  if (!input.companyUuid) problems.push('the sign-up did not return your company id');
  return problems;
};

/** Pull the buy / resend / status payload out of whichever axios shape arrived. */
export const signupResultPayload = (response: unknown): Record<string, unknown> => {
  const res = response as any;
  const result = res?.data?.data?.result ?? res?.data?.result ?? res?.result ?? null;
  return result && typeof result === 'object' ? result : {};
};

/** Did buy-virtual-did (or status) report that login credentials were emailed? Missing = no. */
export const credentialsSentFromBuyResult = (result: unknown): boolean =>
  Boolean(result && typeof result === 'object' && (result as any).credentials_sent === true);

/* --- the account form, checked before any server call ---------------- */

export const emailLooksValid = (value: unknown): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());

export type AccountField = keyof AccountForm;

/** The pop-up's only email question, checked before the server is asked anything.
    Empty string means the address is worth sending a code to. */
export const identifyProblem = (email: unknown): string => {
  const text = String(email || '').trim();
  if (!text) return 'Your work email is needed: the code and the sign-in details go there.';
  if (!emailLooksValid(text)) return 'That does not look like an email address (name@company.com).';
  return '';
};

/* Same rules as the classic /sign-up yup schema (and Floatchat frontend
   signup): requiredString(name, min) — no edge spaces, at least one letter,
   min/max length. Caps follow the signup API (UserValidator) so a short or
   empty last name / city fails here, not after the card. */
const nameFieldProblem = (
  raw: unknown,
  label: string,
  min: number,
  max: number,
  opts: { allowDigits?: boolean } = {},
): string => {
  const text = String(raw || '');
  const trimmed = text.trim();
  if (!trimmed) return `${label} is needed.`;
  if (!/^\S(?:.*\S)?$/.test(text)) return 'Spaces are not allowed at the start or end.';
  if (!/[A-Za-z]/.test(trimmed)) return `${label} must contain at least one letter.`;
  if (!opts.allowDigits) {
    if (/\d/.test(trimmed)) return `${label} cannot contain numbers.`;
    if (!/^[A-Za-z]+(?:[ '-][A-Za-z]+)*$/.test(trimmed)) {
      return `${label} can only use letters, spaces, hyphens and apostrophes.`;
    }
  }
  if (trimmed.length < min) return `${label} must be at least ${min} characters.`;
  if (trimmed.length > max) return `${label} must not exceed ${max} characters.`;
  return '';
};

const addressLineProblem = (raw: unknown, label: string, min: number, max: number): string => {
  const text = String(raw || '');
  const trimmed = text.trim();
  if (!trimmed) return `${label} is needed.`;
  if (!/^\S(?:[\s\S]*\S)?$/.test(text)) return 'Spaces are not allowed at the start or end.';
  if (!/[A-Za-z]/.test(trimmed)) return `${label} must contain at least one letter.`;
  if (trimmed.length < min) return `${label} must be at least ${min} characters.`;
  if (trimmed.length > max) return `${label} must not exceed ${max} characters.`;
  return '';
};

/** The identify modal: work email, then first name and last name. */
export const identifyProblems = (form: AccountForm): Partial<Record<AccountField, string>> => {
  const out: Partial<Record<AccountField, string>> = {};
  const email = identifyProblem(form.email);
  if (email) out.email = email;
  const first = nameFieldProblem(form.first_name, 'First name', 3, 20);
  if (first) out.first_name = first;
  const last = nameFieldProblem(form.last_name, 'Last name', 3, 20);
  if (last) out.last_name = last;
  return out;
};

/** Same length band as classic /sign-up (react-phone-input-2 min 9 / max 15). */
export const phoneProblem = (raw: unknown): string => {
  const text = String(raw || '').trim();
  if (!text) return 'A mobile number is needed: it is your second sign-in factor.';
  /* Digits, spaces, +, -, (, ) only — letters like "+1 rtgrb" are refused. */
  if (/[A-Za-z]/.test(text)) return 'Enter a mobile number using digits only.';
  if (/[^0-9+\s().-]/.test(text)) return 'Enter a mobile number using digits only.';
  const digits = text.replace(/\D/g, '');
  if (digits.length < 9) return 'That mobile number is too short.';
  if (digits.length > 15) return 'That mobile number is too long.';
  return '';
};

/** Company name/phone step after OTP (not the street address). */
export const detailsProblems = (form: AccountForm): Partial<Record<AccountField, string>> => {
  const out: Partial<Record<AccountField, string>> = {};
  const company = nameFieldProblem(form.company_name, 'Company name', 2, 60, { allowDigits: true });
  if (company) out.company_name = company;
  const phone = phoneProblem(form.phone);
  if (phone) out.phone = phone;
  return out;
};

/** The company address screen: where emergency calls are sent from and what
    the tax is worked out on. */
export const addressProblems = (form: AccountForm): Partial<Record<AccountField, string>> => {
  const out: Partial<Record<AccountField, string>> = {};
  const street = addressLineProblem(form.company_address, 'Street address', 2, 100);
  if (street) out.company_address = street;
  if (!form.company_state) out.company_state = 'Choose the state or region.';
  if (!String(form.company_city || '').trim()) out.company_city = 'Choose the city.';
  else if (String(form.company_city).trim().length > 35) out.company_city = 'City must not exceed 35 characters.';
  if (!form.company_postal_code.trim()) out.company_postal_code = 'The postal code is needed.';
  else if (form.company_postal_code.trim().length > 35) out.company_postal_code = 'The postal code must not exceed 35 characters.';
  return out;
};

/** @deprecated Use detailsProblems + addressProblems; kept for callers that want both. */
export const companyProblems = (form: AccountForm): Partial<Record<AccountField, string>> => ({
  ...detailsProblems(form),
  ...addressProblems(form),
});

/** One field's complaint for live typing checks. Empty when the value is fine
    or (for live mode) still blank — "needed" waits for Continue. */
export const fieldProblem = (
  form: AccountForm,
  key: AccountField,
  opts: { requirePresence?: boolean } = {},
): string => {
  const requirePresence = opts.requirePresence !== false;
  const value = String(form[key] ?? '');
  const blank = !value.trim();
  /* While typing, an empty box is not an error yet — only Continue demands it. */
  if (!requirePresence && blank) return '';
  /* Auto-filled dialling code alone (+1 / +44) is not a typed mobile yet.
     Letters or other junk must still be checked. */
  if (key === 'phone' && !requirePresence) {
    const digits = value.replace(/\D/g, '');
    const onlyPhoneChars = !/[A-Za-z]/.test(value) && !/[^0-9+\s().-]/.test(value);
    if (onlyPhoneChars && digits.length <= 3) return '';
  }

  const identify = identifyProblems(form);
  const details = detailsProblems(form);
  const address = addressProblems(form);
  return identify[key] || details[key] || address[key] || '';
};

/** Every field the sign-up needs, with the words shown under it. Order is the
    order the screens ask in, so the first key is the one to focus. Nothing
    reaches the server until each screen's own check has passed, so this is
    the belt-and-braces read used before the account is created. */
export const accountProblems = (form: AccountForm): Partial<Record<AccountField, string>> => ({
  ...identifyProblems(form),
  ...detailsProblems(form),
  ...addressProblems(form),
});

/** The mobile field's placeholder and prefix for a country's dialling code. */
export const phonePrefix = (phonecode: unknown): string => {
  const digits = String(phonecode || '').replace(/\D/g, '');
  return digits ? `+${digits} ` : '';
};
export const phonePlaceholder = (phonecode: unknown): string => `${phonePrefix(phonecode) || '+1 '}555 0100`;

/** The prefix is filled in for the customer, and swapped when the country
    changes, but never over digits they typed themselves. */
export const phoneWithPrefix = (current: unknown, oldCode: unknown, newCode: unknown): string => {
  const text = String(current || '');
  const oldPrefix = phonePrefix(oldCode);
  if (!text.trim() || (oldPrefix && text.trim() === oldPrefix.trim())) return phonePrefix(newCode);
  return text;
};

/* --- the code step ----------------------------------------------------- */

/** Plain words for the code server's replies. */
export const otpErrorText = (message: unknown): string => {
  const text = String(message || '').toLowerCase();
  if (text.includes('invalid') || text.includes('expired') || text.includes('otp')) return 'That code is not right. Check the email or send a new one.';
  return String(message || 'That code did not match.');
};

/** The digits of a typed code, at most six; typing over a selection replaces it. */
export const otpDigits = (value: unknown): string => String(value || '').replace(/\D/g, '').slice(0, 6);

/** The next value of the code box. A box that is already full and gets
    another digit starts over with what was just typed, so a customer who
    could not clear it (select-all lost, caret at the front) is not stuck
    with the old digits. */
export const otpNext = (prev: unknown, next: unknown, typed: unknown): string => {
  const before = otpDigits(prev);
  const raw = String(next || '').replace(/\D/g, '');
  const keys = String(typed || '').replace(/\D/g, '');
  if (before.length >= 6 && raw.length > 6 && keys) return keys.slice(0, 6);
  return otpDigits(next);
};

export const RESEND_COOLDOWN_SECONDS = 30;

/* How long the done screen waits before "Resend login details" can be pressed.
   Stops a burst of clicks the moment the page appears after buy. */
export const CREDENTIALS_RESEND_COOLDOWN_SECONDS = 60;

/* --- money on the screen ----------------------------------------------- */

export const money = (value: unknown): string => `${CURRENCY_SYMBOL}${(Number(value) || 0).toFixed(2)}`;

/** A typed seat count, and what to say if it had to be changed. */
export const seatEntry = (typed: unknown, plan: PlanRow | null | undefined): { seats: number; note: string } => {
  const seats = clampSeats(typed, plan);
  const n = Number(typed);
  const ceiling = seatCeiling(plan);
  if (String(typed ?? '').trim() === '' || !Number.isFinite(n) || n < 1) return { seats, note: 'At least one seat is needed, so it is set to 1.' };
  if (n > ceiling) return { seats, note: `This plan holds up to ${ceiling} seats, so it is set to ${ceiling}.` };
  return { seats, note: '' };
};

/* --- the link that opened the flow ------------------------------------- */

/** Buy unless the link asks for a trial: nobody should land on a trial they
    did not choose. */
export const pathFromParams = (isTrial: string | null | undefined): StartPath => (String(isTrial || '').toLowerCase() === 'true' ? 'trial' : 'buy');

/** A note when the link does not land where it said: the plan is gone, is
    priced on a quote, or has no trial to start. */
export const planLinkNote = (planIdParam: string, plans: PlanRow[], chosen: PlanRow | null, linkPath: StartPath = 'buy'): string => {
  if (!planIdParam || !plans.length || !chosen) return '';
  const linked = plans.find((p) => p.uuid === planIdParam);
  if (!linked) return `That plan link is out of date, so ${chosen.plan_name || 'the current plan'} is shown instead.`;
  if (linked.uuid !== chosen.uuid && !openToNewAccounts(linked, plans))
    return `${linked.plan_name || 'That plan'} is no longer offered to new accounts, so ${chosen.plan_name || 'the current plan'} is shown instead. Companies already on it keep it.`;
  if (linked.uuid !== chosen.uuid)
    return `${linked.plan_name || 'That plan'} is priced on a quote, so ${chosen.plan_name || 'the current plan'} is shown instead. Talk to sales for ${linked.plan_name || 'it'}.`;
  if (linkPath === 'trial' && !planHasTrial(chosen))
    return `${chosen.plan_name || 'This plan'} has no free trial, so you can buy it here instead.`;
  return '';
};

export const trialHeading = (plan: PlanRow | null | undefined): string => {
  const days = Number(plan?.trial_period) || 0;
  return days > 0 ? `Start your ${days}-day free trial` : 'Start your free trial';
};

/** "Your 14-day trial" when the plan says how long; "Your trial" when it does not. */
export const trialNoun = (plan: PlanRow | null | undefined): string => {
  const days = Number(plan?.trial_period) || 0;
  return days > 0 ? `Your ${days}-day trial` : 'Your trial';
};

/* --- Login → Pricing → get-started Google handoff ---------------------- */

/** Written by the login page on SSO_NEW_USER; consumed once by get-started. */
export const GOOGLE_SIGNUP_STORAGE_KEY = 'google_signup';

export type GoogleSignupHandoff = {
  email: string;
  name: string;
  credential: string;
};

/** Google on Get Started: a new identity is the next step, not an error. */
export type GoogleNewSignup = {
  email: string;
  name: string;
  draftToken: string;
};

const googleNewSignupCodes = new Set(['SSO_NEW_USER', 'SSO_NEEDS_SIGNUP']);

/** Read SSO_NEW_USER from the Google auth body or a 404. Null when it is not that. */
export const readGoogleNewSignup = (source: unknown): GoogleNewSignup | null => {
  const bag = source as any;
  const data = bag?.response?.data ?? bag?.data ?? bag;
  const result = data?.result ?? data?.data?.result ?? {};
  const code = String(result?.code || data?.code || '').trim();
  if (!googleNewSignupCodes.has(code)) return null;
  const email = String(result?.email || data?.email || '').trim();
  if (!email) return null;
  return {
    email,
    name: String(result?.name || data?.name || '').trim(),
    draftToken: String(result?.draft_token || data?.draft_token || '').trim(),
  };
};

/** Parse sessionStorage['google_signup'] from Login. Null when missing or unusable. */
export const parseGoogleSignupHandoff = (raw: unknown): GoogleSignupHandoff | null => {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const o = JSON.parse(raw);
    const credential = String(o?.credential || '').trim();
    if (!credential) return null;
    return {
      email: String(o?.email || '').trim(),
      name: String(o?.name || '').trim(),
      credential,
    };
  } catch {
    return null;
  }
};

/**
 * Use the Login Google handoff only when get-started is still at the gate
 * (or has no saved flow). A mid-flow resume past welcome must not be overwritten.
 */
export const resolveGoogleSignupHandoff = (
  raw: unknown,
  savedStep: StartStep | null | undefined,
): GoogleSignupHandoff | null => {
  const handoff = parseGoogleSignupHandoff(raw);
  if (!handoff) return null;
  if (!savedStep || savedStep === 'welcome' || isGateStep(savedStep)) return handoff;
  return null;
};

/* --- carrying on after a reload ---------------------------------------- */

export const FLOW_STORAGE_KEY = 'gs_flow_v1';

export interface SavedFlow {
  step: StartStep;
  path: StartPath;
  form: AccountForm;
  planUuid: string;
  cycle: BillingCycle;
  seats: number;
  team: Record<string, string>;
  verifiedEmail: string;
  /** The sign-up answer (token, auth). Kept so the number step can carry on. */
  result: any;
  mainNumber: string;
  /** Whether login credentials were emailed after the main number was bought. */
  credentialsSent?: boolean | null;
  savedAt: number;
}

/** How long a saved flow is honoured: the sign-up token does not last for ever. */
export const FLOW_MAX_AGE_MS = 6 * 60 * 60 * 1000;

/** What is kept between reloads. Never the code or a card. */
export const serializeFlow = (flow: Omit<SavedFlow, 'savedAt'>): string =>
  JSON.stringify({ ...flow, form: { ...flow.form, password: '' }, savedAt: Date.now() });

const STEPS: StartStep[] = ['welcome', 'identify', 'verify', 'account', 'company', 'team', 'plan', 'payment', 'review', 'creating', 'number', 'done', 'exists'];

/** The saved flow, or null when there is none, it is too old, or it is not ours. */
export const restoreFlow = (raw: unknown, now: number = Date.now()): SavedFlow | null => {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const f = JSON.parse(raw);
    if (!f || typeof f !== 'object' || !STEPS.includes(f.step) || !f.form || typeof f.form.email !== 'string') return null;
    if (!Number.isFinite(f.savedAt) || now - f.savedAt > FLOW_MAX_AGE_MS) return null;
    return f as SavedFlow;
  } catch {
    return null;
  }
};

/**
 * The step that is safe to show for a step someone asked for (a reload, the
 * browser's Back or Forward, a typed URL). The identify modal and the code
 * step are open before the email is proved. Anything after the code needs an
 * email that passed it. Account is company name/phone; company is the street
 * address. Anything after the account exists goes to "setting things up".
 */
export const safeStep = (
  target: StartStep,
  ctx: { verifiedEmail?: string; token?: string; incompletePayment?: boolean },
): StartStep => {
  /* Incomplete unpaid signup may hold a token but must stay on payment. */
  if (ctx.incompletePayment) return 'payment';
  /* Once the account exists (the sign-up answered with a token) there is no
     way back to the form or the plan: the only steps left are setting up,
     which reads the server's status and moves on, and the finished screen. */
  if (ctx.token) return target === 'done' ? 'done' : 'creating';
  if (target === 'welcome') return 'welcome';
  /* Exists detour maps onto the company-name step for the rail. */
  if (target === 'exists') return 'account';
  /* The code used to be its own step; it now lives inside the identify modal.
     Old links that name verify open identify (or company name once proved). */
  if (target === 'verify') return ctx.verifiedEmail ? 'account' : 'identify';
  if (target === 'identify') return 'identify';
  /* Company name, address, plan, payment and the rest wait until the code
     (or Google) has proved the address. */
  if (!ctx.verifiedEmail) return 'identify';
  if (target === 'creating' || target === 'number' || target === 'done') return 'account';
  return target;
};

/** Where a reload lands. */
export const resumeStep = (saved: Pick<SavedFlow, 'step' | 'verifiedEmail' | 'result'>): StartStep =>
  safeStep(saved.step, { verifiedEmail: saved.verifiedEmail, token: saved.result?.token });

/* --- the browser's Back and Forward ------------------------------------- */

/** The step named in the address, if it is one; never the detour. */
export const stepFromParam = (raw: unknown): StartStep | null => {
  const text = String(raw || '');
  return STEPS.includes(text as StartStep) && text !== 'exists' ? (text as StartStep) : null;
};

/** The query string with the step written in, so every step is a history
    entry. The first step carries no parameter. */
export const withStep = (search: string, step: StartStep): string => {
  const q = new URLSearchParams(search);
  if (step === 'welcome' || step === 'exists') q.delete('step');
  else q.set('step', step);
  const text = q.toString();
  return text ? `?${text}` : '';
};

/* --- words --------------------------------------------------------------- */

/** Plain words for the account check's validation replies. */
export const accountServerError = (message: unknown): string => {
  const text = String(message || '').toLowerCase();
  if (/valid (mobile|phone)/.test(text)) return 'That does not look like a mobile number. Enter a mobile, not a landline.';
  if (/valid email/.test(text)) return 'That does not look like an email address (name@company.com).';
  return String(message || '');
};

/** A different company with the same name needs a word that tells them
    apart; the place is the obvious one. */
export const companyNameHint = (name: unknown, place: unknown): string => {
  const base = String(name || '').trim();
  const word = String(place || '').trim() || 'HQ';
  return `Add a word so it is different, for example "${base ? `${base} ${word}` : word}".`;
};

export const joinNames = (names: string[]): string => {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

/** Why the number step offers the countries it does. */
export const numberCountriesLine = (labels: string[]): string =>
  labels.length ? `This plan includes numbers in ${joinNames(labels)}. Numbers in other countries can be added later under Numbers.` : '';

/* --- what a failed request says ---------------------------------------- */

/**
 * The words for a failed request. The server's own message when it gave one
 * and the failure was ours to fix (a 4xx); otherwise what actually happened
 * in plain words and what to do next, never the HTTP client's own text.
 */
export const requestErrorText = (input: { status?: number | null; message?: unknown; fallback: string }): string => {
  const status = Number(input.status) || 0;
  const message = String(input.message || '').trim();
  if (!status) return 'We could not reach the server just now. Check your connection and try again in a moment.';
  if (status >= 500) return `The server could not answer just now (HTTP ${status}). Try again in a moment.`;
  return message || input.fallback;
};
