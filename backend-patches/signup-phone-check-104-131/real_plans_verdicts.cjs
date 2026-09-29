/* READ-ONLY: every plan in the database, and what the sign-up would answer for it. */
const path = require('path'); const root = process.argv[2];
const g = require(path.join(root, 'middlewares/SignupPlanGuard.js'));
const Plan = require(path.join(root, 'models/Plan')).default;
(async () => {
  const rows = await Plan.findAll({ attributes: ['uuid', 'plan_name', 'status', 'show_on_pricing', 'product_line', 'sales_led', 'billing_model'], raw: true, order: [['product_line', 'ASC'], ['plan_name', 'ASC']] });
  for (const r of rows) { const v = await g.checkSignupPlan(r.uuid, { loadPlan: async () => r }); console.log(`  ${String(r.product_line).padEnd(9)} ${String(r.plan_name).padEnd(28)} ${v.ok ? 'OPEN to sign-up' : v.code}`); }
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
