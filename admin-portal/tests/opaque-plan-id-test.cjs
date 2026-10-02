/* A plan's id is an OPAQUE KEY, not a GUID.
 *
 * Three live plans - Starter, Professional, Ultimate, with most of the
 * companies on them - carry seeded ids that are GUID-shaped with letters
 * outside hex. A rule that "tidies" or checks an id as a GUID breaks exactly
 * those plans: the plan cannot be chosen, its add-on setting cannot be saved,
 * a company cannot be moved onto it.
 *
 * So an id goes through the picker's pipeline, the per-plan table's save body
 * and the plan-change body as the exact string the server gave: not checked,
 * not trimmed, not re-cased. The ids below are made up, in the shapes that
 * matter.
 */
const fs = require('fs');
const path = require('path');
const S = require('./build/plan-state.cjs');
const T = require('./build/addon-plan-table.cjs');
const A = require('./build/addon-state.cjs');
const C = require('./build/plan-change.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const IDS = {
  'GUID-shaped with letters outside hex': 'k3m9q2z8-w4x7-1234-p5r6-9876543210uv',
  'the same shape, in capitals': 'K3M9Q2Z8-W4X7-1234-P5R6-9876543210UV',
  'not GUID-shaped at all': 'plan_starter_2024',
  'a real GUID': '0b54a6de-3f0e-4c0f-9c4e-5d1f6a7b8c9d',
  'with a space the server really sent': ' seeded plan 7 ',
};
const row = (uuid, over = {}) => ({ uuid, plan_name: `Plan ${uuid}`, product_line: 'BUSINESS', status: 'A', show_on_pricing: 1, licenses: 50, cost: [{ type: 'MONTHLY', original_price: 18 }], ...over });

for (const [shape, id] of Object.entries(IDS)) {
  console.log(`  --- ${shape}: ${JSON.stringify(id)} ---`);
  const plan = S.planState(row(id));

  /* The picker: what it lists, groups, filters and hands to whoever chose. */
  t('the plan is described under its own id', plan.uuid === id);
  const group = S.groupByLine([plan, S.planState(row('other'))]).find((g) => g.plans.some((p) => p.uuid === id));
  t('the picker lists it, under that id', !!group);
  t('it is found by search and passes the filters', S.matchesFilters(plan, { ...S.NO_FILTERS, search: 'plan' }) && [plan].filter((p) => S.matchesSearch(p, '')).length === 1);
  const chosen = [plan].find((p) => p.uuid === id);
  t('choosing it gives back that id, to be compared exactly', !!chosen && chosen.uuid === id);
  t('it is told apart from the same letters in another case', S.planState(row(id.toUpperCase())).uuid === id.toUpperCase() && S.planState(row(id.toLowerCase())).uuid === id.toLowerCase());

  /* The per-plan table's save body. */
  const loaded = [{ plan_uuid: id, state: 'INCLUDED', override_price: null }];
  const table = T.buildTable([id, 'other'], loaded);
  t('a stored setting for it is sent back under that id, untouched', JSON.stringify(T.toPayload(table)) === JSON.stringify(loaded));
  t('it is one plan, not a plan and a setting nobody can match', table.orphans.length === 0 && table.order.length === 2);
  const fresh = T.setRow(T.buildTable([id, 'other'], []), id, { state: 'NOT_AVAILABLE' });
  t('a new setting for it is sent under that id', JSON.stringify(T.toPayload(fresh)) === JSON.stringify([{ plan_uuid: id, state: 'NOT_AVAILABLE', override_price: null }]));
  const priced = T.setRow(T.buildTable([id], []), id, { ownPrice: '7.5' });
  t('and an own price for it', T.toPayload(priced)[0].plan_uuid === id && T.toPayload(priced)[0].override_price === 7.5);
  t('nothing about the id is reported as wrong', T.tableProblems(fresh).length === 0 && table.unreadable === 0);
  const payload = A.payloadFromForm({ ...A.formFromAddon(null), addon_key: 'fax', name: 'Fax line', price: '9', per: 'number' }, fresh, null, null);
  t('the whole save body carries it', payload.plan_overrides[0].plan_uuid === id);
  t('the add-on is counted on that plan', A.planCountsOf({ plan_overrides: loaded }, [id, 'other']).included === 1);

  /* The plan-change body. */
  const body = C.planChangeBody({ companyUuid: 'company-1', plan, seats: 5, reason: ' moved by support ' });
  t('the plan-change body carries it', body.plan_uuid === id);
  t('with the company, the seats and the reason', body.uuid === 'company-1' && body.licenses === 5 && body.reason === 'moved by support');
  const keeping = C.planChangeBody({ companyUuid: 'company-1', plan, seats: null, reason: 'bulk move' });
  t('and, when the company keeps its seats, with no seats in it at all', keeping.plan_uuid === id && !('licenses' in keeping));
  const effects = C.planChangeEffects({ companyName: 'Acme', current: S.planState(row('other')), chosen: plan, currentSeats: 5, seats: 5, cycleMonths: 1, renewsOn: null, heldSwitchesKept: false });
  t('nothing about the id stops the change', effects.blockers.length === 0);
  t('a company already on it is recognised as on it', C.planChangeEffects({ companyName: 'Acme', current: plan, chosen: S.planState(row(id)), currentSeats: 5, seats: 5, cycleMonths: 1, renewsOn: null, heldSwitchesKept: false }).blockers.includes(C.NOTHING_TO_CHANGE));
}

console.log('  --- the server\'s refusal is shown as the server said it ---');
{
  const refused = { response: { status: 422, data: { success: false, message: '"plan_uuid" must be a valid GUID' } } };
  t('the sentence is the server\'s own', C.refusalOf(refused).message === '"plan_uuid" must be a valid GUID' && C.refusalOf(refused).status === 422);
  t('the other refusal shape is read too', C.refusalOf({ response: { status: 409, data: { data: { message: 'The company is already on this plan with these seats.' } } } }).message === 'The company is already on this plan with these seats.');
  t('a refusal with no sentence says so', C.refusalOf({ response: { status: 500, data: {} } }).message === C.REFUSED_WITHOUT_A_REASON && C.refusalOf(new Error('Network Error')).status === null);

  const sent = { plan_overrides: [{ plan_uuid: 'a', state: 'INCLUDED', override_price: null }, { plan_uuid: IDS['GUID-shaped with letters outside hex'], state: 'INCLUDED', override_price: null }] };
  const upsert = A.upsertRefusal({ response: { status: 422, data: { status: false, message: '"plan_overrides[1].plan_uuid" must be a valid GUID' } } }, sent);
  t('the add-on form is told which plan\'s setting was refused', upsert.message === '"plan_overrides[1].plan_uuid" must be a valid GUID' && upsert.planUuid === IDS['GUID-shaped with letters outside hex']);
  t('a refusal that names no plan names none', A.upsertRefusal({ response: { status: 422, data: { message: '"name" is required' } } }, sent).planUuid === null);
}

console.log('  --- no rule in these screens treats an id as a GUID ---');
{
  const root = path.join(__dirname, '..', 'src');
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  for (const dir of ['lib', 'components/PlanPicker', 'components/Plans', 'components/AddOns', 'components/ListState']) walk(path.join(root, dir));
  files.push(path.join(root, 'components/Company/ManageCompanyDrawer.tsx'), path.join(root, 'components/Company/BulkManageDrawer.tsx'), path.join(root, 'hooks/usePlanlist.ts'));
  const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const offenders = (pattern) => files.filter((file) => pattern.test(strip(fs.readFileSync(file, 'utf8')))).map((file) => path.relative(root, file));
  t(`${files.length} files of the plans, add-ons and plan-change screens are read`, files.length >= 20);
  t('no .uuid() or .guid() validation rule', offenders(/\.(uuid|guid)\(\s*\)/).length === 0);
  t('no hex-and-hyphen pattern for an id', offenders(/\[0-9a-f(A-F)?\][^\n]{0,12}\{(8|4|12|36)\}|\[0-9a-f-\]\{36\}/i).length === 0);
  t('no id is lower-cased, upper-cased or trimmed', offenders(/uuid[\w?.\]\)]*\.(toLowerCase|toUpperCase|trim)\(|(toLowerCase|toUpperCase|trim)\(\)[^;\n]{0,8}uuid\b/i).length === 0);
  t('no id is passed through a helper that trims it', offenders(/\bwords\(\s*[\w?.]*\b(plan_uuid|uuid)\s*\)/).length === 0);
  t('the control can see a made-up rule if one is written', /\bwords\(\s*[\w?.]*\b(plan_uuid|uuid)\s*\)/.test('words(row.uuid)') && !/\bwords\(\s*[\w?.]*\b(plan_uuid|uuid)\s*\)/.test('words(row.fax_rate_card_uuid)') && /\.(uuid|guid)\(\s*\)/.test('yup.string().uuid()') && /uuid[\w?.\]\)]*\.(toLowerCase|toUpperCase|trim)\(/i.test('plan.uuid.toLowerCase()'));
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
