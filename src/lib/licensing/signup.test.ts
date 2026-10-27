import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUIDE_PLANS } from './seed';
import {
  areaCodeError, cardDeclined, cardErrors, codeError, companyErrors, detailsErrors, newIdempotencyKey, numberOptions,
  quoteSignUp, seatsError, signupEnabled, trialOffered, verificationCode, canBuyOnline, promoError,
} from './signup';

const pro = GUIDE_PLANS.find((p) => p.uuid === 'bp-pro')!;
const ult = GUIDE_PLANS.find((p) => p.uuid === 'bp-ult')!;
const ai = GUIDE_PLANS.find((p) => p.uuid === 'ai-voice')!;

test('gate: dev or the flag only', () => {
  assert.equal(signupEnabled({ DEV: true }), true);
  assert.equal(signupEnabled({ DEV: false, VITE_LICENSING_ENABLED: '1' }), true);
  assert.equal(signupEnabled({ DEV: false }), false);
  assert.equal(signupEnabled({ DEV: false, VITE_LICENSING_ENABLED: 'true' }), false);
});

test('details: plain words, code required', () => {
  assert.equal(detailsErrors({ name: '', email: '', code: '', verified: false }).name, 'Enter your full name.');
  assert.match(detailsErrors({ name: 'Al Ba', email: 'bad', code: '', verified: false }).email, /@/);
  assert.match(detailsErrors({ name: 'Al Ba', email: 'a@b.co', code: '', verified: false }).code, /code/);
  assert.deepEqual(detailsErrors({ name: 'Al Ba', email: 'a@b.co', code: '', verified: true }), {});
});

test('verification code is stable and checked', () => {
  const c = verificationCode('A@B.co');
  assert.equal(c, verificationCode('a@b.co'));
  assert.equal(codeError('a@b.co', c), null);
  assert.match(codeError('a@b.co', '12')!, /6 digits/);
  assert.match(codeError('a@b.co', c === '111111' ? '222222' : '111111')!, /not right/);
});

test('company and seats', () => {
  assert.equal(Object.keys(companyErrors({ company: '', country: '', size: '' })).length, 3);
  assert.equal(seatsError(4), null);
  assert.ok(seatsError(0));
  assert.ok(seatsError(501));
  assert.ok(seatsError(2.5));
});

test('card: luhn, expiry, decline number', () => {
  const ok = { holder: 'Al Ba', number: '4242 4242 4242 4242', expiry: '12/30', cvc: '123' };
  assert.deepEqual(cardErrors(ok, '2026-10-27'), {});
  assert.ok(cardErrors({ ...ok, number: '4242 4242 4242 4241' }, '2026-10-27').number);
  assert.ok(cardErrors({ ...ok, expiry: '01/26' }, '2026-10-27').expiry);
  assert.ok(cardErrors({ ...ok, expiry: '13/30' }, '2026-10-27').expiry);
  assert.equal(cardDeclined('4000 0000 0000 0002'), true);
  assert.equal(promoError(''), null);
  assert.ok(promoError('a b'));
});

test('quote reads the plan price: 4 seats monthly', () => {
  const q = quoteSignUp({ plan: pro, cycle: 'MONTHLY', seats: 4, trial: false, today: '2026-10-27', taxRate: 0, trialDays: 14 })!;
  assert.equal(q.unitCents, 3200);
  assert.equal(q.subtotalCents, 12800);
  assert.equal(q.formula, '4 x $32.00 = $128.00');
  assert.equal(q.dueTodayCents, 12800);
  assert.equal(q.firstBill, '2026-11-27');
});

test('quote: trial is $0 today and bills on day 14; annual first bill a year out; tax', () => {
  const t = quoteSignUp({ plan: pro, cycle: 'MONTHLY', seats: 2, trial: true, today: '2026-10-27', taxRate: 0.1, trialDays: 14 })!;
  assert.equal(t.dueTodayCents, 0);
  assert.equal(t.firstBill, '2026-11-10');
  assert.equal(t.periodTotalCents, 7040);
  const y = quoteSignUp({ plan: pro, cycle: 'YEARLY', seats: 1, trial: false, today: '2028-02-29', taxRate: 0, trialDays: 14 })!;
  assert.equal(y.firstBill, '2029-02-28');
  assert.equal(quoteSignUp({ plan: ult, cycle: 'MONTHLY', seats: 1, trial: false, today: '2026-10-27', taxRate: 0, trialDays: 14 }), null);
  assert.equal(quoteSignUp({ plan: pro, cycle: 'MONTHLY', seats: 0, trial: false, today: '2026-10-27', taxRate: 0, trialDays: 14 }), null);
});

test('trial only where allowed; sales-led cannot be bought', () => {
  const settings = { trialPlanUuids: ['bp-pro'] };
  assert.equal(trialOffered(pro, settings), true);
  assert.equal(trialOffered(ai, settings), false);
  assert.equal(trialOffered(ult, { trialPlanUuids: ['bp-ult'] }), false);
  assert.equal(canBuyOnline(ult, 'MONTHLY'), false);
  assert.equal(canBuyOnline(pro, 'YEARLY'), true);
});

test('numbers and keys', () => {
  assert.deepEqual(numberOptions('12'), []);
  assert.equal(numberOptions('415').length, 5);
  assert.ok(numberOptions('415').every((n) => /^\(415\) \d{3}-\d{4}$/.test(n)));
  assert.equal(areaCodeError('415'), null);
  assert.notEqual(newIdempotencyKey(), newIdempotencyKey(() => 0.5, 1));
});
