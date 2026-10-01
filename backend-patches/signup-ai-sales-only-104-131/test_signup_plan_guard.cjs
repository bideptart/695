/* node test_signup_plan_guard.cjs <SignupPlanGuard.js> - no database: plans are stubbed. */
const g = require(require('path').resolve(process.argv[2]));
const plans = {
  ok: { uuid: 'ok', status: 'A', show_on_pricing: 1, product_line: 'SELL', sales_led: 0, billing_model: 'PER_SEAT' },
  led: { uuid: 'led', status: 'A', show_on_pricing: 1, product_line: 'CX', sales_led: 1, billing_model: 'PER_SEAT' },
  quote: { uuid: 'quote', status: 'A', show_on_pricing: 1, product_line: 'BUSINESS', sales_led: 0, billing_model: 'QUOTE' },
  legacy: { uuid: 'legacy', status: 'A', show_on_pricing: 1, product_line: 'SUPPORT', sales_led: 0, billing_model: 'PER_SEAT' },
  hidden: { uuid: 'hidden', status: 'A', show_on_pricing: 0, product_line: 'BUSINESS', sales_led: 0 },
  ai: { uuid: 'ai', status: 'A', show_on_pricing: 1, product_line: 'AI', sales_led: 0, billing_model: 'PER_SEAT' },
  off: { uuid: 'off', status: 'I', show_on_pricing: 1, product_line: 'BUSINESS', sales_led: 0 },
};
const deps = { loadPlan: async (u) => plans[u] || null };
let pass = 0, fail = 0; const t = (n, c) => { c ? pass++ : fail++; console.log((c ? '  PASS ' : '  FAIL ') + n); };
(async () => {
  const c = (u) => g.checkSignupPlan(u, deps);
  t('self-serve public plan: open', (await c('ok')).ok);
  t('missing plan id: PLAN_REQUIRED', (await c('')).code === 'PLAN_REQUIRED');
  t('unknown plan: PLAN_UNAVAILABLE', (await c('nope')).code === 'PLAN_UNAVAILABLE');
  t('inactive plan: PLAN_UNAVAILABLE', (await c('off')).code === 'PLAN_UNAVAILABLE');
  t('hidden plan: PLAN_UNAVAILABLE', (await c('hidden')).code === 'PLAN_UNAVAILABLE');
  t('Contact centre (legacy line): closed to new accounts', (await c('legacy')).code === 'PLAN_CLOSED_TO_NEW_ACCOUNTS');
  t('sales-led plan: talk to sales', (await c('led')).code === 'PLAN_SALES_LED');
  t('quote plan: talk to sales', (await c('quote')).code === 'PLAN_SALES_LED');
  t('AI plan (not flagged sales-led): talk to sales - the whole line is sales-only', (await c('ai')).code === 'PLAN_SALES_LED');
  console.log(`\n  ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
