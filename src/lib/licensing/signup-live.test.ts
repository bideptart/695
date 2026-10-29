import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CYCLE_TO_DURATION, accountCheckPayload, identifyCheckPayload, signupPayload, type AccountForm } from '../get-started-flow';
import type { PricingPlan } from '../pricing-cards';
import {
  EMPTY_LIVE_FORM, MY_PLANS_PATH, companyCheckBody, identifyBody, isCaptchaRefusal, liveChoice, liveCompanyErrors, liveDetailsErrors, liveErrorText,
  liveSeatLimit, liveSeatsError, liveSignupBody, otpSendPayload, otpVerifyPayload, readSignupOutcome, readTax, resumeBody, signupEndpoint,
  taxQuotePayload, trialNeedsCard, withCaptcha,
} from './signup-live';

const form: AccountForm = {
  ...EMPTY_LIVE_FORM,
  first_name: 'Maya',
  last_name: 'Patel',
  email: ' Maya@Acme.test ',
  phone: '+1 415 555 0100',
  company_name: 'Acme Clinic',
  company_country: 'US',
  company_state: 'CA',
  company_city: 'San Francisco',
  company_address: '1 Market St',
  company_postal_code: '94105',
  timezone: 'America/Los_Angeles',
};
const plan = { uuid: 'p-pro', plan_name: 'Pro', licenses: 25, cost: [{ type: 'MONTHLY', original_price: 32 }] } as unknown as PricingPlan;

test('step 1 and 2 checks use the existing rules', () => {
  assert.deepEqual(liveDetailsErrors(form), {});
  const e = liveDetailsErrors({ ...EMPTY_LIVE_FORM });
  assert.ok(e.first_name && e.last_name && e.email);
  assert.deepEqual(liveCompanyErrors(form), {});
  const c = liveCompanyErrors({ ...form, company_name: '', phone: '12', company_postal_code: '', timezone: '' });
  assert.deepEqual(Object.keys(c).sort(), ['company_name', 'company_postal_code', 'phone', 'timezone']);
});

test('account checks and OTP: the bodies the existing sign-up sends', () => {
  assert.deepEqual(identifyBody(form.email), identifyCheckPayload(form.email));
  assert.deepEqual(companyCheckBody(form, 'p-pro'), accountCheckPayload(form, 'p-pro'));
  assert.deepEqual(withCaptcha({ a: 1 }, ''), { a: 1 }, 'no empty token is sent');
  assert.deepEqual(withCaptcha({ a: 1 }, 't'), { a: 1, captchaToken: 't' });
  assert.deepEqual(otpSendPayload({ form, deviceId: 'd1', websiteUuid: 'w1', captchaToken: 'tok' }), {
    email: 'Maya@Acme.test', device_id: 'd1', website_uuid: 'w1', name: 'Maya Patel', captchaToken: 'tok',
  });
  assert.equal('captchaToken' in otpSendPayload({ form, deviceId: 'd1', websiteUuid: '' }), false);
  assert.deepEqual(otpVerifyPayload({ email: ' a@b.co ', otp: '123456', deviceId: 'd' }), { email: 'a@b.co', otp: '123456', device_id: 'd' });
});

test('a trial is one seat, monthly, as the existing flows send it', () => {
  assert.deepEqual(liveChoice({ trial: true, cycle: 'YEARLY', seats: 7 }), { cycle: 'MONTHLY', seats: 1 });
  assert.deepEqual(liveChoice({ trial: false, cycle: 'YEARLY', seats: 7 }), { cycle: 'YEARLY', seats: 7 });
  assert.equal(trialNeedsCard(plan), true);
  assert.equal(trialNeedsCard({ ...plan, trial_requires_card: 'N' } as unknown as PricingPlan), false);
});

test('seats: the plan record ceiling and the online limit', () => {
  assert.equal(liveSeatLimit(plan), 25);
  assert.equal(liveSeatLimit({ ...plan, licenses: 0 } as PricingPlan), 500);
  assert.equal(liveSeatsError(25, plan), null);
  assert.match(liveSeatsError(26, plan)!, /up to 25/);
  assert.ok(liveSeatsError(0, plan));
});

test('tax quote: type SIGNUP, seats and duration of the order', () => {
  assert.deepEqual(taxQuotePayload({ form, planUuid: 'p-pro', seats: 4, cycle: 'YEARLY' }), {
    plan_uuid: 'p-pro', licenses: 4, plan_duration: 12, line1: '1 Market St', country: 'US', state: 'CA', city: 'San Francisco', postal_code: '94105', type: 'SIGNUP',
  });
  assert.equal('city' in taxQuotePayload({ form: { ...form, company_city: '' }, planUuid: 'p', seats: 1, cycle: 'MONTHLY' }), false);
  assert.deepEqual(readTax({ data: { data: { result: { tax_calculation_id: 'taxcalc_1', total_amount: 128, tax_amount: 0, sub_total: 128 } } } }), {
    taxCalculationId: 'taxcalc_1', totalAmount: 128, taxAmount: 0, subTotal: 128,
  });
  assert.deepEqual(readTax({}), { taxCalculationId: '', totalAmount: null, taxAmount: 0, subTotal: null });
});

test('sign-up body = get-started signupPayload + the verified code', () => {
  const paid = liveSignupBody({ form, planUuid: 'p-pro', seats: 4, cycle: 'MONTHLY', trial: false, taxCalculationId: 'tc', amount: 128, paymentMethodId: 'pm_1', deviceId: 'd', websiteUuid: 'w', captchaToken: 'c', otp: '123456' });
  assert.deepEqual(paid, {
    ...signupPayload({ form, planUuid: 'p-pro', seats: 4, cycle: 'MONTHLY', isTrial: false, taxCalculationId: 'tc', amount: 128, paymentMethodId: 'pm_1', deviceId: 'd', websiteUuid: 'w', captchaToken: 'c' }),
    otp: '123456',
  });
  assert.equal(paid.licenses, 4);
  assert.equal(paid.is_trial, 'N');
  assert.deepEqual(paid.payment, { amount: '128', payment_method_id: 'pm_1' });
  assert.equal(paid.email, 'maya@acme.test');
  assert.equal(paid.phone, '+14155550100');
  assert.equal('password' in paid, false, 'the API makes the password and e-mails it');
  const trial = liveSignupBody({ form, planUuid: 'p-pro', seats: 4, cycle: 'YEARLY', trial: true, taxCalculationId: 'tc', paymentMethodId: 'pm_1', deviceId: 'd', otp: '1' });
  assert.deepEqual([trial.licenses, trial.plan_duration, trial.is_trial, trial.payment?.amount], [1, CYCLE_TO_DURATION.MONTHLY, 'Y', '0.00']);
  const noCard = liveSignupBody({ form, planUuid: 'p', seats: 1, cycle: 'MONTHLY', trial: true, taxCalculationId: 'tc', deviceId: 'd', otp: '1' });
  assert.equal('payment' in noCard, false, 'a trial without a card sends no payment');
});

test('endpoint choice and the resume body', () => {
  assert.equal(signupEndpoint({ trial: false, resuming: false }), 'SIGNUP');
  assert.equal(signupEndpoint({ trial: true, resuming: false }), 'SIGNUP_ON_TRIAL');
  assert.equal(signupEndpoint({ trial: true, resuming: true }), 'SIGNUP_RESUME_PAYMENT');
  const inc = { email: 'a@b.co', uuid: 'u1', company_uuid: 'c1', plan_uuid: 'p', token: 't', first_name: '', last_name: '', phone: '', company_name: '', company_address: '', company_city: '', company_state: '', company_country: '', company_postal_code: '', is_trial: false, licenses: 3, plan_duration: 1 };
  assert.deepEqual(resumeBody({ incomplete: inc, trial: false, seats: 3, taxCalculationId: 'tc', paymentMethodId: 'pm', deviceId: 'd' }), {
    email: 'a@b.co', uuid: 'u1', company_uuid: 'c1', is_trial: 'N', licenses: 3, tax_calculation_id: 'tc', payment: { payment_method_id: 'pm' }, device_id: 'd',
  });
  assert.equal(resumeBody({ incomplete: inc, trial: true, seats: 3, taxCalculationId: 'tc', deviceId: 'd' }).licenses, 1);
});

test('reading the sign-up answer: declined keeps the account, 3-D Secure, created', () => {
  const ctx = { planUuid: 'p-pro', trial: false, seats: 2, cycle: 'MONTHLY' as const };
  const declined = readSignupOutcome({ data: { data: { result: { stripe_message: 'Your card was declined.', token: 'tk', auth: { uuid: 'u1', company_uuid: 'c1', email: 'a@b.co' } } } } }, ctx);
  assert.equal(declined.kind, 'declined');
  assert.equal(declined.kind === 'declined' && declined.incomplete?.company_uuid, 'c1');
  assert.equal(declined.kind === 'declined' && declined.incomplete?.licenses, 2);
  const v = readSignupOutcome({ data: { data: { result: { requires_action: true, payment_intent: 'pi_secret', token: 'tk' } } } }, ctx);
  assert.deepEqual(v.kind === 'verify' && v.paymentIntent, 'pi_secret');
  const ok = readSignupOutcome({ data: { data: { result: { token: 'tk', auth: { uuid: 'u1' } } } } }, ctx);
  assert.equal(ok.kind, 'created');
});

test('errors: the server words on a 4xx, plain words otherwise; captcha refusals are recognised', () => {
  assert.equal(liveErrorText({ response: { status: 422, data: { message: 'Email Already Exists.' } } }, 'x'), 'Email Already Exists.');
  assert.match(liveErrorText({ response: { status: 502 } }, 'x'), /HTTP 502/);
  assert.match(liveErrorText({}, 'x'), /could not reach the server/);
  assert.equal(isCaptchaRefusal('Captcha verification failed'), true);
  assert.equal(isCaptchaRefusal('Email Already Exists.'), false);
  assert.equal(MY_PLANS_PATH, '/admin-settings/billing/my-plans');
});

test('no sample data in the production path: live.tsx uses no simulated helper, index loads the preview only outside production', () => {
  const live = readFileSync('src/pages/signup-licensing/live.tsx', 'utf8');
  for (const name of ['verificationCode', 'numberOptions', 'cardDeclined', 'cardErrors', 'memory-api', 'seed', 'loadDriver', 'Simulated', 'simulated']) {
    assert.equal(live.includes(name), false, `live.tsx mentions ${name}`);
  }
  const index = readFileSync('src/pages/signup-licensing/index.tsx', 'utf8');
  assert.match(index, /import\.meta\.env\.MODE !== 'production' \? lazy\(\(\) => import\('\.\/steps'\)\) : null/);
  assert.equal(/^import .* from '\.\/steps';/m.test(index), false, 'the preview steps are never imported statically');
});
