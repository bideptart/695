/* The REAL Licensing sign-up (production build): the request bodies, the order
   and the readings of the answers, with no browser and no server in them.

   Every body here is built by the SAME helpers the live /get-started flow uses
   (src/lib/get-started-flow.ts), so this page sends exactly what the existing
   sign-up sends, to the same endpoints:

     1 Your details   POST /api/validator/account   { email }  + captchaToken
                      POST /api/send-otp-signup      { email, device_id, website_uuid, name } + captchaToken
                      POST /api/verify-otp           { email, otp, device_id }
     2 Company        POST /api/validator/account   { email, company_name, plan_uuid, phone, timezone } + captchaToken
     3 Plan           GET  /api/plan/list            (prices from the plan records)
     4 Payment        POST /api/plan/calculate-tax  (tax_calculation_id and the server's total; type SIGNUP)
                      POST /api/signup  | /api/signup-on-trial | /api/signup/resume-payment
                      (Stripe Elements card from components/payment; 3-D Secure there)
     5 Setting up     GET  /api/get-started/status   (+ POST /api/get-started/provision-retry)
     6 Number         GET /api/plan/info/:uuid (or GET /api/didw/country-list), POST /api/did/inventory/available,
                      POST /api/did/buy-virtual-did
                      (+ POST /api/get-started/resend-credentials)
   then Finish -> /admin-settings/billing/my-plans, where GET /api/licensing/snapshot
   gives the new company its Licensing subscription (server kit: lib/ensureSubscription.js).

   Nothing in this file is simulated. The preview's simulated helpers live in
   ./signup.ts and are never used by the live screens. */

import {
  CYCLE_TO_DURATION,
  accountCheckPayload,
  addressProblems,
  detailsProblems,
  identifyCheckPayload,
  identifyProblem,
  identifyProblems,
  parseIncompleteSignup,
  requestErrorText,
  seatCeiling,
  signupPayload,
  type AccountForm,
  type IncompleteSignupResume,
  type PlanRow,
} from '../get-started-flow';
import type { Cycle, PricingPlan } from '../pricing-cards';
import { MAX_SEATS, seatsError, type FieldErrors } from './signup';

export const MY_PLANS_PATH = '/admin-settings/billing/my-plans';

export const EMPTY_LIVE_FORM: AccountForm = {
  first_name: '',
  last_name: '',
  email: '',
  phone: '',
  company_name: '',
  password: '',
  company_country: 'US',
  company_state: '',
  company_city: '',
  company_address: '',
  company_postal_code: '',
  timezone: '',
};

/* ------------------------------------------------------------ checks */

const only = (all: Partial<Record<keyof AccountForm, string>>, keys: (keyof AccountForm)[]): FieldErrors => {
  const out: FieldErrors = {};
  for (const k of keys) if (all[k]) out[k] = all[k] as string;
  return out;
};

/** Step 1 before a code is sent: the names (the code e-mail carries them) and the address. */
export const liveDetailsErrors = (form: AccountForm): FieldErrors => {
  /* The names moved from the details checks to the identify checks (get-started-flow). */
  const out = only(identifyProblems(form), ['first_name', 'last_name']);
  const email = identifyProblem(form.email);
  if (email) out.email = email;
  return out;
};

/** Step 2: the same rules the existing details and address screens apply. */
export const liveCompanyErrors = (form: AccountForm): FieldErrors => ({
  ...only(detailsProblems(form), ['company_name', 'phone']),
  ...only(addressProblems(form), ['company_address', 'company_state', 'company_city', 'company_postal_code']),
  ...(form.timezone ? {} : { timezone: 'Choose the time zone.' }),
});

/** Most seats this plan can be bought with online: its own ceiling, at most MAX_SEATS. */
export const liveSeatLimit = (plan: PricingPlan | null): number => Math.min(MAX_SEATS, seatCeiling(plan as unknown as PlanRow));

export const liveSeatsError = (seats: number, plan: PricingPlan | null): string | null => {
  const base = seatsError(seats);
  if (base) return base;
  const cap = liveSeatLimit(plan);
  return seats > cap ? `${plan?.plan_name || 'This plan'} can be bought online for up to ${cap} people. Talk to sales for more.` : null;
};

/* The server's free trial is one seat, monthly: /get-started sends licenses 1,
   plan_duration 1 for it and the classic /payment screen locks the count at 1. */
export const liveChoice = (c: { trial: boolean; cycle: Cycle; seats: number }): { cycle: Cycle; seats: number } =>
  c.trial ? { cycle: 'MONTHLY', seats: 1 } : { cycle: c.cycle, seats: c.seats };

/** Whether the plan's trial asks for a card (plans.trial_requires_card; default yes). */
export const trialNeedsCard = (plan: PricingPlan | null): boolean => (plan as unknown as PlanRow | null)?.trial_requires_card !== 'N';

/* ---------------------------------------------------------- payloads */

export const otpSendPayload = (i: { form: AccountForm; deviceId: string; websiteUuid: string; captchaToken?: string }) => ({
  email: i.form.email.trim(),
  device_id: i.deviceId,
  website_uuid: i.websiteUuid,
  name: `${i.form.first_name} ${i.form.last_name}`.trim(),
  ...(i.captchaToken ? { captchaToken: i.captchaToken } : {}),
});

export const otpVerifyPayload = (i: { email: string; otp: string; deviceId: string }) => ({ email: i.email.trim(), otp: i.otp, device_id: i.deviceId });

export const withCaptcha = <T extends object>(body: T, token: string): T & { captchaToken?: string } => (token ? { ...body, captchaToken: token } : body);

export const identifyBody = (email: string) => identifyCheckPayload(email);
export const companyCheckBody = (form: AccountForm, planUuid: string) => accountCheckPayload(form, planUuid);

/** getTaxesAndFees: the body both existing flows send (type SIGNUP). */
export const taxQuotePayload = (i: { form: AccountForm; planUuid: string; seats: number; cycle: Cycle }) => ({
  plan_uuid: i.planUuid,
  licenses: i.seats,
  plan_duration: CYCLE_TO_DURATION[i.cycle],
  line1: i.form.company_address,
  country: i.form.company_country,
  state: i.form.company_state,
  ...(i.form.company_city ? { city: i.form.company_city } : {}),
  postal_code: i.form.company_postal_code,
  type: 'SIGNUP' as const,
});

/** The tax answer, whichever axios shape it came in. */
export const readTax = (res: any): { taxCalculationId: string; totalAmount: number | null; taxAmount: number; subTotal: number | null } => {
  const r = res?.data?.data?.result || res?.data?.data || {};
  const total = Number(r?.total_amount);
  const sub = Number(r?.sub_total);
  return {
    taxCalculationId: String(r?.tax_calculation_id || ''),
    totalAmount: Number.isFinite(total) && r?.total_amount !== undefined ? total : null,
    taxAmount: Number(r?.tax_amount) || 0,
    subTotal: Number.isFinite(sub) && r?.sub_total !== undefined ? sub : null,
  };
};

/** The /api/signup or /api/signup-on-trial body: get-started's signupPayload plus the verified code. */
export const liveSignupBody = (i: {
  form: AccountForm;
  planUuid: string;
  seats: number;
  cycle: Cycle;
  trial: boolean;
  taxCalculationId: string;
  amount?: number | string;
  paymentMethodId?: string;
  deviceId: string;
  websiteUuid?: string;
  captchaToken?: string;
  otp: string;
}) => {
  const c = liveChoice(i);
  return {
    ...signupPayload({
      form: i.form,
      planUuid: i.planUuid,
      seats: c.seats,
      cycle: c.cycle,
      isTrial: i.trial,
      taxCalculationId: i.taxCalculationId,
      amount: i.amount,
      paymentMethodId: i.paymentMethodId,
      deviceId: i.deviceId,
      websiteUuid: i.websiteUuid,
      captchaToken: i.captchaToken,
    }),
    otp: i.otp,
  };
};

/** /api/signup/resume-payment: the account exists but its first payment failed. */
export const resumeBody = (i: { incomplete: IncompleteSignupResume; trial: boolean; seats: number; taxCalculationId: string; paymentMethodId?: string; deviceId: string }) => ({
  email: i.incomplete.email,
  uuid: i.incomplete.uuid,
  company_uuid: i.incomplete.company_uuid,
  is_trial: i.trial ? 'Y' : 'N',
  licenses: i.trial ? 1 : i.seats,
  tax_calculation_id: i.taxCalculationId,
  payment: i.paymentMethodId ? { payment_method_id: i.paymentMethodId } : undefined,
  device_id: i.deviceId,
});

/** Which endpoint the payment step calls. */
export const signupEndpoint = (i: { trial: boolean; resuming: boolean }): 'SIGNUP_RESUME_PAYMENT' | 'SIGNUP_ON_TRIAL' | 'SIGNUP' =>
  i.resuming ? 'SIGNUP_RESUME_PAYMENT' : i.trial ? 'SIGNUP_ON_TRIAL' : 'SIGNUP';

/* ----------------------------------------------------------- answers */

export type SignupOutcome =
  /* The card was refused after the account was made: keep it, pay again (resume). */
  | { kind: 'declined'; message: string; result: any; incomplete: IncompleteSignupResume | null }
  /* The bank wants 3-D Secure: the payment component finishes it. */
  | { kind: 'verify'; paymentIntent: string; result: any }
  | { kind: 'created'; result: any };

/** What /api/signup (or -on-trial, or resume-payment) answered. */
export const readSignupOutcome = (response: any, ctx: { planUuid: string; trial: boolean; seats: number; cycle: Cycle }): SignupOutcome => {
  const result = response?.data?.data?.result || {};
  if (result?.stripe_message) {
    const incomplete = parseIncompleteSignup({
      ...(result.auth || {}),
      plan_uuid: result?.auth?.plan_uuid || ctx.planUuid,
      token: result.token,
      is_trial: ctx.trial ? 'Y' : 'N',
      licenses: ctx.seats,
      plan_duration: CYCLE_TO_DURATION[ctx.cycle],
    });
    return { kind: 'declined', message: String(result.stripe_message), result, incomplete };
  }
  if (result?.requires_action) return { kind: 'verify', paymentIntent: String(result.payment_intent || response?.data?.data?.result?.payment_intent_id || ''), result };
  return { kind: 'created', result };
};

/** The words for a failed request: the server's own message on a 4xx (requestErrorText). */
export const liveErrorText = (error: any, fallback: string): string =>
  requestErrorText({
    status: error?.response?.status,
    message: error?.response?.data?.message || error?.response?.data?.error?.message || '',
    fallback,
  });

/** A refused human check, which earns one silent retry with a fresh token. */
export const isCaptchaRefusal = (message: string): boolean => /captcha|human check|turnstile/i.test(message);
