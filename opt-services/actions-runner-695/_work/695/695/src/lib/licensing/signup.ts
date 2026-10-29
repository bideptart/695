/* Licensing sign-up: the pure rules behind the six-step flow, kept away from the
   screens so each one can be tested without a browser.

   No price is typed here. Every figure comes from the plan record through
   `seatPrice` / `priceView`. Things that are simulated in the preview (the
   e-mail code, the card, the number list) are marked as such. */

import { priceView, trialDays, type Cycle, type PricingPlan } from '../pricing-cards';
import {
  formatCents,
  formatDay,
  isSalesLed,
  parseDay,
  seatPrice,
  startTrial,
  withTax,
  type Trial,
} from './rules';
import type { LicensingSettings } from './types';

export const STEP_NAMES = ['Your details', 'Company', 'Plan', 'Payment', 'Setting up', 'Number'] as const;
export const MAX_SEATS = 500;

export const COMPANY_SIZES = ['Just me', '2-10 people', '11-50 people', '51-200 people', '201-1000 people', 'More than 1000'] as const;
export const COUNTRIES = [
  'United States', 'Canada', 'United Kingdom', 'Ireland', 'Australia', 'New Zealand', 'Germany', 'France', 'Spain',
  'Netherlands', 'India', 'Singapore', 'United Arab Emirates', 'South Africa', 'Brazil', 'Mexico', 'Other',
] as const;

/* ------------------------------------------------------------- the gate */

/* The route is available in every build (owner decision 29 Oct 2026). It is not
   linked from the Pricing page yet: it is reached by its address until it has
   been tested with a real e-mail code and the Stripe test card. */
export const signupEnabled = (_env?: { DEV?: boolean; VITE_LICENSING_ENABLED?: string }): boolean => true;

/* ----------------------------------------------------------- validation */

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export type FieldErrors = Record<string, string>;

export interface DetailsForm {
  name: string;
  email: string;
  code: string;
  /* The address has been proven, by the code or by Google. */
  verified: boolean;
}

export const detailsErrors = (f: DetailsForm): FieldErrors => {
  const e: FieldErrors = {};
  if (f.name.trim().length < 2) e.name = 'Enter your full name.';
  if (!f.email.trim()) e.email = 'Enter your work e-mail.';
  else if (!EMAIL_RE.test(f.email.trim())) e.email = 'That does not look like an e-mail address. Check it for a missing @ or dot.';
  else if (!f.verified) e.code = 'Confirm your e-mail with the code we send you.';
  return e;
};

/* SIMULATED: the code is derived from the address so a preview can show it on
   screen. A real build sends it by e-mail and checks it on the server. */
export const verificationCode = (email: string): string => {
  let h = 7;
  for (const ch of email.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) % 1_000_003;
  return String(100000 + (h % 900000));
};

export const codeError = (email: string, typed: string): string | null => {
  const t = typed.replace(/\s/g, '');
  if (!t) return 'Enter the 6-digit code.';
  if (!/^\d{6}$/.test(t)) return 'The code is 6 digits.';
  return t === verificationCode(email) ? null : 'That code is not right. Check the digits or ask for a new one.';
};

export interface CompanyForm {
  company: string;
  country: string;
  size: string;
}

export const companyErrors = (f: CompanyForm): FieldErrors => {
  const e: FieldErrors = {};
  if (f.company.trim().length < 2) e.company = 'Enter your company name.';
  if (!f.country) e.country = 'Choose the country you are based in.';
  if (!f.size) e.size = 'Choose how big your company is.';
  return e;
};

export const seatsError = (seats: number): string | null => {
  if (!Number.isFinite(seats) || !Number.isInteger(seats)) return 'Enter a whole number of people.';
  if (seats < 1) return 'At least one person (you) needs a seat.';
  if (seats > MAX_SEATS) return `Online sign-up is for up to ${MAX_SEATS} people. Talk to sales for more.`;
  return null;
};

/* SIMULATED card ("keep the fake Stripe for now"): nothing is sent anywhere. */
export interface CardForm {
  holder: string;
  number: string;
  expiry: string;
  cvc: string;
}

const luhn = (digits: string): boolean => {
  let sum = 0;
  let dbl = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
};

export const cardErrors = (c: CardForm, today: string): FieldErrors => {
  const e: FieldErrors = {};
  const num = c.number.replace(/\s/g, '');
  if (c.holder.trim().length < 2) e.holder = 'Enter the name on the card.';
  if (!/^\d{13,19}$/.test(num) || !luhn(num)) e.number = 'That card number is not valid. Check the digits.';
  const m = /^(\d{2})\s*\/\s*(\d{2})$/.exec(c.expiry.trim());
  if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) e.expiry = 'Enter the expiry as MM/YY.';
  else {
    const y = 2000 + Number(m[2]);
    const t = new Date(parseDay(today));
    if (y < t.getUTCFullYear() || (y === t.getUTCFullYear() && Number(m[1]) < t.getUTCMonth() + 1)) e.expiry = 'This card has expired.';
  }
  if (!/^\d{3,4}$/.test(c.cvc.trim())) e.cvc = 'Enter the 3 or 4 digit security code.';
  return e;
};

/* The simulated processor refuses this one test number. */
export const cardDeclined = (number: string): boolean => number.replace(/\s/g, '') === '4000000000000002';

/* Promo codes are checked by the server when the order is placed. The screen
   only checks the shape, so it never claims a discount it cannot give. */
export const promoError = (code: string): string | null =>
  code.trim() === '' || /^[A-Za-z0-9-]{3,24}$/.test(code.trim()) ? null : 'A promo code is letters and numbers only, 3 to 24 characters.';

/* ---------------------------------------------------------------- plans */

export const trialOffered = (plan: PricingPlan, settings: Pick<LicensingSettings, 'trialPlanUuids'>): boolean =>
  !isSalesLed(plan) && trialDays(plan) > 0 && settings.trialPlanUuids.includes(plan.uuid);

/* Bought on a screen: not sales-led and with a usable price on this cycle. */
export const canBuyOnline = (plan: PricingPlan, cycle: Cycle): boolean => !isSalesLed(plan) && seatPrice(plan, cycle) !== null;

/* The saving of paying annually, as a whole percent, or null. */
export const annualSavingPct = (plan: PricingPlan): number | null => {
  const v = priceView(plan, 'YEARLY');
  return v.kind === 'priced' && v.savePct && v.savePct > 0 ? v.savePct : null;
};

/* ---------------------------------------------------------------- quote */

export interface SignUpQuote {
  seats: number;
  unitCents: number;
  /* "4 x $32.00 = $128.00" */
  formula: string;
  subtotalCents: number;
  taxCents: number;
  /* The bill of one period, tax included. */
  periodTotalCents: number;
  /* What is taken today: $0.00 on a trial. */
  dueTodayCents: number;
  trial: Trial | null;
  /* The day of the first bill (the trial's end, or the first renewal). */
  firstBill: string;
  cycle: Cycle;
}

export interface QuoteInput {
  plan: PricingPlan;
  cycle: Cycle;
  seats: number;
  trial: boolean;
  today: string;
  taxRate: number;
  trialDays: number;
}

export const quoteSignUp = (i: QuoteInput): SignUpQuote | null => {
  const p = seatPrice(i.plan, i.cycle);
  if (!p || seatsError(i.seats)) return null;
  const subtotalCents = p.periodCents * i.seats;
  const c = withTax(subtotalCents, i.taxRate);
  const trial = i.trial ? startTrial(i.today, i.trialDays) : null;
  const d = new Date(parseDay(i.today));
  const months = i.cycle === 'YEARLY' ? 12 : 1;
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(d.getUTCDate(), last));
  return {
    seats: i.seats,
    unitCents: p.periodCents,
    formula: `${i.seats} x ${formatCents(p.periodCents)} = ${formatCents(subtotalCents)}`,
    subtotalCents,
    taxCents: c.taxCents,
    periodTotalCents: c.totalCents,
    dueTodayCents: trial ? 0 : c.totalCents,
    trial,
    firstBill: trial ? trial.firstBill : formatDay(next.getTime()),
    cycle: i.cycle,
  };
};

/* ------------------------------------------------------- number, key */

/* SIMULATED: a list generated from the area code. No carrier is contacted. */
export const areaCodeError = (code: string): string | null => (/^\d{3}$/.test(code.trim()) ? null : 'An area code is 3 digits.');

export const numberOptions = (areaCode: string): string[] => {
  if (areaCodeError(areaCode)) return [];
  const ac = areaCode.trim();
  const seed = Number(ac);
  return [0, 1, 2, 3, 4].map((k) => {
    const mid = String(200 + ((seed * 7 + k * 131) % 700)).padStart(3, '0');
    const end = String(1000 + ((seed * 13 + k * 977) % 9000));
    return `(${ac}) ${mid}-${end}`;
  });
};

/* One key per attempt at the same order: a repeated click never charges twice. */
export const newIdempotencyKey = (rand: () => number = Math.random, now: number = Date.now()): string =>
  `signup-${now.toString(36)}-${Math.floor(rand() * 0xffffffff).toString(36)}`;
