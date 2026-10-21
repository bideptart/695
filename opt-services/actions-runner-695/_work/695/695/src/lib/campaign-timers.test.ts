import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_ANSWER_FALLBACK_MS,
  CAMPAIGN_TIMERS_SECTION,
  DEFAULT_CAMPAIGN_TIMERS,
  TIMER_RANGES,
  autoAnswerDelayMs,
  autoAnswerPlan,
  campaignTimerSeed,
  clampTimer,
  isWithinRange,
  normaliseCampaignTimers,
  planCampaignTimerSeed,
  resolveCampaignTimer,
} from './campaign-timers';

test('the section name and the decided defaults', () => {
  assert.equal(CAMPAIGN_TIMERS_SECTION, 'campaign_timers');
  assert.deepEqual(DEFAULT_CAMPAIGN_TIMERS, {
    schema_version: 1,
    preview_time: 30,
    wrapup_time: 30,
    wrapup_mode: 'MANDATORY_TIMEOUT',
    wait_after_call: 0,
    contact_retry: 15,
  });
  assert.deepEqual(TIMER_RANGES, {
    preview_time: { min: 10, max: 300 },
    wrapup_time: { min: 10, max: 1200 },
    wait_after_call: { min: 0, max: 60 },
    contact_retry: { min: 5, max: 120 },
  });
});

test('normalise: nothing stored is the defaults', () => {
  assert.deepEqual(normaliseCampaignTimers(undefined), DEFAULT_CAMPAIGN_TIMERS);
  assert.deepEqual(normaliseCampaignTimers(null), DEFAULT_CAMPAIGN_TIMERS);
  assert.deepEqual(normaliseCampaignTimers({}), DEFAULT_CAMPAIGN_TIMERS);
  assert.deepEqual(normaliseCampaignTimers('junk'), DEFAULT_CAMPAIGN_TIMERS);
  assert.deepEqual(normaliseCampaignTimers([1, 2]), DEFAULT_CAMPAIGN_TIMERS);
});

test('normalise: a partial section keeps what it has and fills the rest', () => {
  const out = normaliseCampaignTimers({ preview_time: 45, wrapup_mode: 'OPTIONAL' });
  assert.equal(out.preview_time, 45);
  assert.equal(out.wrapup_mode, 'OPTIONAL');
  assert.equal(out.wrapup_time, 30);
  assert.equal(out.wait_after_call, 0);
  assert.equal(out.contact_retry, 15);
  assert.equal(out.schema_version, 1);
});

test('normalise: out-of-range numbers are clamped, junk becomes the default', () => {
  const out = normaliseCampaignTimers({
    preview_time: 9,
    wrapup_time: 1201,
    wait_after_call: -3,
    contact_retry: 'abc',
    wrapup_mode: 'WHENEVER',
  });
  assert.equal(out.preview_time, 10);
  assert.equal(out.wrapup_time, 1200);
  assert.equal(out.wait_after_call, 0);
  assert.equal(out.contact_retry, 15);
  assert.equal(out.wrapup_mode, 'MANDATORY_TIMEOUT');
});

test('normalise: strings that are numbers count, fractions round', () => {
  const out = normaliseCampaignTimers({ preview_time: '20', wait_after_call: 4.6 });
  assert.equal(out.preview_time, 20);
  assert.equal(out.wait_after_call, 5);
});

test('clampTimer: blank and NaN fall back, the fallback can be given', () => {
  assert.equal(clampTimer('preview_time', ''), 30);
  assert.equal(clampTimer('preview_time', '   '), 30);
  assert.equal(clampTimer('preview_time', NaN), 30);
  assert.equal(clampTimer('preview_time', undefined, 60), 60);
  assert.equal(clampTimer('contact_retry', 0), 5);
  assert.equal(clampTimer('contact_retry', 999), 120);
  assert.equal(clampTimer('wait_after_call', 0), 0);
});

test('isWithinRange: whole numbers inside the range only', () => {
  assert.equal(isWithinRange('preview_time', 10), true);
  assert.equal(isWithinRange('preview_time', 300), true);
  assert.equal(isWithinRange('preview_time', 9), false);
  assert.equal(isWithinRange('preview_time', 301), false);
  assert.equal(isWithinRange('preview_time', 30.5), false);
  assert.equal(isWithinRange('preview_time', 'x'), false);
  assert.equal(isWithinRange('wrapup_time', 1200), true);
  assert.equal(isWithinRange('wrapup_time', 1201), false);
  assert.equal(isWithinRange('wait_after_call', 0), true);
  assert.equal(isWithinRange('wait_after_call', 61), false);
});

test('resolve: campaign value, then company default, then built-in', () => {
  const company = { wait_after_call: 12, contact_retry: 40 };
  assert.equal(resolveCampaignTimer('wait_after_call', { wait_after_call: 3 }, company), 3);
  assert.equal(resolveCampaignTimer('wait_after_call', {}, company), 12);
  assert.equal(resolveCampaignTimer('wait_after_call', undefined, company), 12);
  assert.equal(resolveCampaignTimer('wait_after_call', { wait_after_call: null }, company), 12);
  assert.equal(resolveCampaignTimer('wait_after_call', { wait_after_call: '' }, company), 12);
  assert.equal(resolveCampaignTimer('wait_after_call', {}, null), 0);
  assert.equal(resolveCampaignTimer('contact_retry', {}, company), 40);
  assert.equal(resolveCampaignTimer('contact_retry', {}, undefined), 15);
  /* An old campaign's out-of-range value is clamped, not trusted. */
  assert.equal(resolveCampaignTimer('wait_after_call', { wait_after_call: 500 }, company), 60);
  assert.equal(resolveCampaignTimer('preview_time', { preview_time: 0 }, company), 10);
});

test('seed: a new campaign starts from the company, never carries contact_retry', () => {
  const seed = campaignTimerSeed({ preview_time: 20, wrapup_time: 45, wrapup_mode: 'OPTIONAL', wait_after_call: 3, contact_retry: 10 });
  assert.deepEqual(seed, { preview_time: 20, wrapup_time: 45, wrapup_mode: 'OPTIONAL', wait_after_call: 3 });
  assert.equal('contact_retry' in seed, false);
  assert.deepEqual(campaignTimerSeed(null), {
    preview_time: 30,
    wrapup_time: 30,
    wrapup_mode: 'MANDATORY_TIMEOUT',
    wait_after_call: 0,
  });
});

/* B2 - the campaign form's Calling rules, seeded by planCampaignTimerSeed. */
test('B2 new campaign, section never saved: the built-in defaults', () => {
  const writes = planCampaignTimerSeed({
    isEditMode: false,
    isFormInitialized: false,
    companyTimers: null,
    current: null,
  });
  assert.deepEqual(writes, {
    preview_time: 30,
    wrapup_time: 30,
    wrapup_mode: 'MANDATORY_TIMEOUT',
    wait_after_call: 0,
  });
  assert.equal('contact_retry' in writes, false);
});

test('B2 new campaign, company saved 45: Calling rules shows 45 before anybody types', () => {
  const writes = planCampaignTimerSeed({
    isEditMode: false,
    isFormInitialized: false,
    companyTimers: { preview_time: 45, wrapup_time: 60, wrapup_mode: 'OPTIONAL', wait_after_call: 7, contact_retry: 20 },
    current: null,
  });
  assert.deepEqual(writes, { preview_time: 45, wrapup_time: 60, wrapup_mode: 'OPTIONAL', wait_after_call: 7 });
});

test('B2 new campaign, a section holding out-of-range or junk values: clamped, never refused', () => {
  const writes = planCampaignTimerSeed({
    isEditMode: false,
    isFormInitialized: false,
    companyTimers: { preview_time: 9999, wrapup_time: 4, wrapup_mode: 'abc' as any, wait_after_call: 'abc' as any },
    current: null,
  });
  assert.deepEqual(writes, { preview_time: 300, wrapup_time: 10, wrapup_mode: 'MANDATORY_TIMEOUT', wait_after_call: 0 });
});

test('B2 existing campaign: its own numbers are never touched', () => {
  const current = { preview_time: 20, wrapup_time: 90, wrapup_mode: 'MANDATORY', wait_after_call: 2 };
  const writes = planCampaignTimerSeed({
    isEditMode: true,
    isFormInitialized: true,
    companyTimers: { preview_time: 45, wrapup_time: 60, wrapup_mode: 'OPTIONAL', wait_after_call: 7 },
    current,
  });
  assert.deepEqual(writes, {});
  assert.deepEqual(current, { preview_time: 20, wrapup_time: 90, wrapup_mode: 'MANDATORY', wait_after_call: 2 });
});

test('B2 existing campaign saved before wait_after_call existed: only that blank is filled', () => {
  const writes = planCampaignTimerSeed({
    isEditMode: true,
    isFormInitialized: true,
    companyTimers: { preview_time: 45, wait_after_call: 7 },
    current: { preview_time: 20, wrapup_time: 90, wrapup_mode: 'MANDATORY' },
  });
  assert.deepEqual(writes, { wait_after_call: 7 });
  /* A stored 0 is a value, not a blank. */
  assert.deepEqual(
    planCampaignTimerSeed({
      isEditMode: true,
      isFormInitialized: true,
      companyTimers: { wait_after_call: 7 },
      current: { preview_time: 20, wrapup_time: 90, wait_after_call: 0 },
    }),
    {},
  );
});

test('B2 existing campaign, form not yet holding its values: nothing is written (no race with the reset)', () => {
  const writes = planCampaignTimerSeed({
    isEditMode: true,
    isFormInitialized: false,
    companyTimers: { preview_time: 45 },
    current: {},
  });
  assert.deepEqual(writes, {});
});

test('the campaign\'s own "answer after" seconds becomes the auto-answer window', () => {
  assert.equal(autoAnswerDelayMs({ enabled: true, timeout: 8 }), 8000);
  assert.equal(autoAnswerDelayMs({ enabled: true, timeout: '12' }), 12000);
});

test('a campaign saved before the field existed keeps the old 3 s constant', () => {
  assert.equal(autoAnswerDelayMs({ enabled: true }), AUTO_ANSWER_FALLBACK_MS);
  assert.equal(autoAnswerDelayMs(undefined), AUTO_ANSWER_FALLBACK_MS);
  assert.equal(autoAnswerDelayMs({ enabled: true, timeout: '' }), AUTO_ANSWER_FALLBACK_MS);
  assert.equal(autoAnswerDelayMs({ enabled: true, timeout: 'nonsense' }), AUTO_ANSWER_FALLBACK_MS);
});

test('a stored value outside the range is clamped, never refused', () => {
  /* This is on the call path: a bad number must not stop the phone answering. */
  assert.equal(autoAnswerDelayMs({ timeout: 1 }), 2000);
  assert.equal(autoAnswerDelayMs({ timeout: 99 }), 30000);
});

/* ── auto-answer: the number is the window, never a delay ─────────────────
 *
 * Measured on the switch 15 Sep 2026: the browser waited the campaign's
 * 2 s before picking up, on top of ~1.5 s spent fetching the campaign to
 * learn auto-answer was on at all - 3.80 s median between the agent's phone
 * ringing and it answering, every millisecond of it silence for a customer
 * who had already said hello. */

test('a leg the switch marks for auto-answer is answered with no delay at all', () => {
  const plan = autoAnswerPlan({ fromHeader: true, autoAnswering: { enabled: true, timeout: 2 } });
  assert.equal(plan.enabled, true);
  assert.equal(plan.delayMs, 0);
  assert.equal(plan.source, 'header');
});

test('the SIP header is the fast path and beats the campaign in both directions', () => {
  /* The header is on the INVITE; the campaign needs an HTTP round trip first. */
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: { enabled: false } }).enabled, true);
  /* An explicit "no" on this one leg is an instruction, not a missing value. */
  assert.equal(autoAnswerPlan({ fromHeader: false, autoAnswering: { enabled: true } }).enabled, false);
});

test('with no header the campaign still decides, and still answers at once', () => {
  const plan = autoAnswerPlan({ autoAnswering: { enabled: true, timeout: 5 } });
  assert.equal(plan.enabled, true);
  assert.equal(plan.delayMs, 0);
  assert.equal(plan.source, 'campaign');
  assert.equal(plan.windowMs, 5000);
  assert.equal(autoAnswerPlan({ autoAnswering: { enable: 'true' } }).enabled, true);
  assert.equal(autoAnswerPlan({ autoAnswering: { enabled: false } }).enabled, false);
  assert.equal(autoAnswerPlan({}).enabled, false);
});

test('auto-answer is given up once the leg has rung past the window', () => {
  /* Picking up on somebody's behalf long after the fact is worse than not
     picking up: the customer is already gone by the clock that matters and
     the agent gets a live person with no warning. */
  const setting = { enabled: true, timeout: 2 };
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: setting, ringingForMs: 1900 }).enabled, true);
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: setting, ringingForMs: 2100 }).enabled, false);
  /* ...and it still reports which source had said yes, so the console line
     can say "auto-answer given up" rather than "auto-answer off". */
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: setting, ringingForMs: 2100 }).source, 'header');
  /* An unknown ring age never blocks the answer. */
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: setting }).enabled, true);
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: setting, ringingForMs: NaN }).enabled, true);
});

test('the window may come from the switch too, and the header wins', () => {
  const plan = autoAnswerPlan({
    fromHeader: true,
    windowSecondsFromHeader: '9',
    autoAnswering: { enabled: true, timeout: 2 },
  });
  assert.equal(plan.windowMs, 9000);
  assert.equal(plan.enabled, true);
  /* A header the switch did not send falls back to the campaign. */
  assert.equal(
    autoAnswerPlan({ fromHeader: true, windowSecondsFromHeader: '', autoAnswering: { enabled: true, timeout: 4 } }).windowMs,
    4000,
  );
});

test('the window is clamped on the call path, never refused', () => {
  assert.equal(autoAnswerPlan({ fromHeader: true, windowSecondsFromHeader: 1 }).windowMs, 2000);
  assert.equal(autoAnswerPlan({ fromHeader: true, windowSecondsFromHeader: 900 }).windowMs, 30000);
});

test('an inbound campaign caller is never answered by itself (21 Oct 2026)', () => {
  /* Header and campaign both say yes - the campaign's switch is the
     Progressive/Predictive one, saved ON for Inbound campaigns too. */
  const plan = autoAnswerPlan({
    fromHeader: true,
    autoAnswering: { enabled: true, timeout: 2 },
    ringingForMs: 0,
    inboundCampaignCall: true,
  });
  assert.equal(plan.enabled, false);
  assert.equal(autoAnswerPlan({ fromHeader: null, autoAnswering: { enable: true, timeout: 2 }, inboundCampaignCall: true }).enabled, false);
  /* Progressive / Predictive legs: unchanged. */
  assert.equal(autoAnswerPlan({ fromHeader: true, autoAnswering: { enabled: true, timeout: 2 }, ringingForMs: 0 }).enabled, true);
  assert.equal(autoAnswerPlan({ fromHeader: null, autoAnswering: { enable: true, timeout: 2 }, inboundCampaignCall: false }).enabled, true);
});
