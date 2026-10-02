/* A company's plan, what it holds and its next bill, read and put in words.
 *
 * The rule pinned hardest: a part of the bill the server could not work out
 * is said in words and is never $0.00 - on a bill a zero is a promise. And
 * nothing is added up on this side: every amount printed is one the server
 * sent.
 */
const fs = require('fs');
const path = require('path');
const O = require('./bundle-source.cjs')('src/components/CompanyPlanDetails/overview.ts');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const ANSWER = { success: true, message: 'OK', data: {
  company: { uuid: 'c-1', name: 'Calder Valley Vets', status: 'ACTIVE', is_trial: false, plan_status: 'ACTIVE', plan_expiration_date: '2026-10-12', plan_duration: 1, seats: 14 },
  plan: { uuid: 'p-1', name: 'Professional', product_line: 'BUSINESS', status: 'A', cost_bought_at: 24 },
  next_bill: { plan_amount: 336, addons: [
    { addon_id: 'fax', name: 'Fax line', qty: 3, unit_price: 12, amount: 36, included: false },
    { addon_id: 'call_recording', name: 'Call recording', qty: 14, unit_price: 3, amount: 0, included: true },
    { addon_id: 'gift', name: 'Goodwill add-on', qty: 1, unit_price: 0, amount: 0, included: false },
    { addon_id: 'ai', name: 'AI summaries', qty: 14, unit_price: 4, amount: null, included: false },
  ], addons_amount: null, total: null },
  addons: [
    { uuid: 'a-1', addon_id: 'fax', name: 'Fax line', qty: 2, unit_price: 12, per: 'line', status: 'ACTIVE', starts_at: '2026-09-12', ends_at: null, included: false },
    { uuid: 'a-2', addon_id: 'fax', name: 'Fax line', qty: 1, unit_price: 12, per: 'line', status: 'CANCELLED', starts_at: '2026-09-12', ends_at: '2026-10-12', included: false },
    { uuid: 'a-3', addon_id: 'call_recording', name: 'Call recording', qty: 14, unit_price: 3, per: 'seat', status: 'ACTIVE', starts_at: '2026-09-12', ends_at: null, included: true },
    { uuid: 'a-4', addon_id: 'ai', name: 'AI summaries', qty: 14, unit_price: null, per: 'seat', status: 'ACTIVE', starts_at: null, ends_at: null, included: false },
  ],
  pending_request: { type: 'DOWNGRADE', plan_uuid: 'p-0', plan_name: 'Starter', effective_on: '2026-10-13' },
  history: [
    { at: '2026-10-01T14:22:05.000Z', admin: 'ops@provider.example', action: 'plan', detail: 'Professional · 14 seats' },
    { at: '2026-09-02T16:40:00.000Z', admin: null, action: 'validity', detail: { before: 1 } },
  ],
} };

console.log('  --- reading the overview ---');
const ov = O.readOverview(ANSWER);
t('it is read through its envelope', ov && ov.source === 'overview' && ov.company.name === 'Calder Valley Vets');
t('seats, cycle and dates', ov.company.seats === 14 && ov.company.planDuration === 1 && ov.company.planExpirationDate === '2026-10-12');
t('the plan and what it was bought at', ov.plan.name === 'Professional' && ov.plan.productLine === 'BUSINESS' && ov.plan.costBoughtAt === 24);
t('four add-ons held', ov.addons.length === 4);
t('a waiting change', ov.pending && ov.pending.planName === 'Starter');
t('the history', ov.history.length === 2);
t('a detail sent as an object is not printed as [object Object]', ov.history[1].detail === null);
t('the bare object is read too', O.readOverview(ANSWER.data).company.uuid === 'c-1');
t('the sendSuccess envelope is read too', O.readOverview({ data: { message: 'x', result: ANSWER.data } }).company.uuid === 'c-1');
t('nothing to read is null', O.readOverview({ data: { message: 'x' } }) === null && O.readOverview(null) === null);
t('is_trial as Y is read', O.readOverview({ company: { is_trial: 'Y' }, plan: {} }).company.isTrial === true);
t('a pending request that is null is "nothing waiting"', O.readOverview({ company: {}, plan: {}, pending_request: null }).pending === null);
t('one that was never sent is "not said"', O.readOverview({ company: {}, plan: {} }).pending === undefined);
t('add-ons never sent is "not said", not "holds nothing"', O.readOverview({ company: {}, plan: {} }).addons === null);
t('no next bill sent is no next bill', O.readOverview({ company: {}, plan: {} }).nextBill === null);

console.log('  --- the final shapes: what can be null ---');
const thin = O.readOverview({ success: true, message: 'Overview', data: {
  company: { uuid: 'c-9', name: 'No Plan Ltd', status: 'SUSPENDED', is_trial: 'N', plan_status: 'INACTIVE', plan_expiration_date: '2026-09-30', plan_duration: 1, seats: 2 },
  plan: null, next_bill: null, addons: null, pending_request: null, history: null } });
t('a company with no plan is read', thin !== null && thin.plan.name === null && thin.plan.uuid === null);
t('and says No plan', O.planTerms(thin).find((x) => x.key === 'plan').value === 'No plan');
t('add-ons that could not be read are null, not an empty list', thin.addons === null);
t('a history that could not be read is null, not an empty list', thin.history === null);
t('no next bill is null', thin.nextBill === null);
t('nothing waiting is null', thin.pending === null);
t('suspended is suspended, though it is stored as INACTIVE', O.planTerms(thin).find((x) => x.key === 'status').value === 'Suspended');
t('"N" is not a trial', thin.company.isTrial === false);
const none = O.readOverview({ company: {}, plan: null, addons: [], history: [] });
t('none held is an empty list, not null', Array.isArray(none.addons) && none.addons.length === 0 && Array.isArray(none.history) && none.history.length === 0);
const cancel = O.readOverview({ company: { plan_status: 'ACTIVE' }, plan: { name: 'Starter' }, pending_request: { type: 'CANCEL', plan_uuid: null, plan_name: null, effective_on: '2026-10-12' } });
t('a cancellation carries no plan and says so plainly', O.pendingWords(cancel.pending).headline === 'A cancellation is waiting' && /12 Oct 2026/.test(O.pendingWords(cancel.pending).detail));

console.log('  --- "could not be read" is not "none" ---');
/* The server keeps its nulls and names, in `unread`, the parts it could not read. */
const BASE = { company: { uuid: 'c-1', name: 'X', status: 'ACTIVE', is_trial: 'N', plan_status: 'ACTIVE', plan_expiration_date: '2026-10-12', plan_duration: 1, seats: 4 }, plan: { uuid: 'p-1', name: 'Professional', product_line: 'BUSINESS', status: 'A', cost_bought_at: 24 } };
const unreadAll = O.readOverview({ success: true, message: 'Overview', data: Object.assign({}, BASE, {
  next_bill: { plan_amount: 96, addons: null, addons_amount: null, total: null },
  addons: null, pending_request: null, history: null,
  unread: ['pending_request', 'addons', 'history', 'next_bill.addons'] }) });
t('the unread list is read', unreadAll.unread.join() === 'pending_request,addons,history,next_bill.addons');
t('a pending request that could not be read is flagged', unreadAll.pending === null && unreadAll.pendingUnread === true);
let pw = O.pendingWords(unreadAll.pending, unreadAll.pendingUnread);
t('and says "Could not be read"', pw.headline === 'Could not be read' && pw.unread === true && pw.waiting === false);
t('not "No plan change or cancellation is waiting"', pw.headline !== O.NOTHING_WAITING && /not the same as nothing waiting/.test(pw.detail));
t('with a cancellation possibly waiting, the date does not promise a renewal', O.planTerms(unreadAll).find((x) => x.key === 'renews').label === 'Period ends on');
t('the add-on lines of the bill are flagged', unreadAll.nextBill.addonsUnread === true && unreadAll.nextBill.addons.length === 0);
let bl = O.nextBillLines(unreadAll.nextBill, { planName: 'Professional' });
t('and the bill says they could not be read', bl.length === 3 && bl[1].kind === 'addon' && bl[1].value === 'The add-on lines could not be read' && bl[1].inWords === true);
t('between the plan line and the total', bl[0].value === '$96.00' && bl[2].kind === 'total' && bl[2].value === 'Could not be worked out');
t('held add-ons that could not be read stay null, not an empty list', unreadAll.addons === null);
t('and so does the history', unreadAll.history === null);

const asBefore = O.readOverview({ success: true, message: 'Overview', data: Object.assign({}, BASE, {
  next_bill: { plan_amount: 96, addons: null, addons_amount: 0, total: 96 }, addons: [], pending_request: null, history: [] }) });
t('without the list nothing is flagged', asBefore.unread.length === 0 && asBefore.pendingUnread === false && asBefore.nextBill.addonsUnread === false);
t('a null pending request is "nothing waiting", as before', O.pendingWords(asBefore.pending, asBefore.pendingUnread).headline === O.NOTHING_WAITING);
t('called the old way it is the same', O.pendingWords(null).headline === O.NOTHING_WAITING && O.pendingWords(null).unread === false);
t('the date still says Renews on', O.planTerms(asBefore).find((x) => x.key === 'renews').label === 'Renews on');
bl = O.nextBillLines(asBefore.nextBill, { planName: 'Professional' });
t('a bill with no add-on lines has only the plan and the total, as before', bl.length === 2 && bl[1].value === '$96.00');
const named = O.readOverview(Object.assign({}, BASE, { next_bill: { plan_amount: 96, addons: [{ addon_id: 'fax', name: 'Fax line', qty: 1, unit_price: 12, amount: 12, included: false }], addons_amount: 12, total: 108 }, pending_request: { type: 'CANCEL', plan_uuid: null, plan_name: null, effective_on: '2026-10-12' }, unread: ['pending_request', 'next_bill.addons'] }));
t('a pending request that WAS sent is shown, whatever the list says', named.pendingUnread === false && O.pendingWords(named.pending, named.pendingUnread).headline === 'A cancellation is waiting');
t('and add-on lines that WERE sent are shown', named.nextBill.addonsUnread === false && O.nextBillLines(named.nextBill).length === 3);
t('an empty list of names flags nothing', O.readOverview(Object.assign({}, BASE, { pending_request: null, unread: [] })).pendingUnread === false);
t('a list that is not a list flags nothing', O.readOverview(Object.assign({}, BASE, { pending_request: null, unread: 'pending_request' })).pendingUnread === false);
t('a server without the overview has nothing flagged', O.overviewFromCompanyRecord({ uuid: 'c', name: 'X' }).pendingUnread === false && O.overviewFromCompanyRecord({ uuid: 'c', name: 'X' }).unread.length === 0);

console.log('  --- the plan and its terms ---');
let terms = O.planTerms(ov);
const term = (key, list = terms) => list.find((x) => x.key === key);
t('in the order the specification lists them', terms.map((x) => x.key).join() === 'plan,line,cycle,price,renews,status,trial,seats');
t('the plan', term('plan').value === 'Professional' && term('plan').detail === null);
t('its line, in words', term('line').value === 'Business phone');
t('monthly', term('cycle').value === 'Monthly');
t('the price it bought at', term('price').value === '$24.00' && term('price').inWords === false);
t('renews on', term('renews').label === 'Renews on' && term('renews').value === '12 Oct 2026');
t('active', term('status').value === 'Active' && term('status').tone === 'good');
t('not a trial', term('trial').value === 'Not a trial');
t('seats', term('seats').value === '14');
/* The words are the back office's one vocabulary, lib/planState: this page says what the Plans list and the plan change say. */
const PS = require('./bundle-source.cjs')('src/lib/planState.ts');
t('a cycle is worded as lib/planState words it, whatever the length', [1, 3, 6, 12, 24, 0, null].every((m) => O.cycleWords(m) === PS.cycleWords(m)));
t('and a product line likewise', ['BUSINESS', 'SELL', 'CX', 'SUPPORT', 'AI', 'ai', 'LOGISTICS', null].every((l) => O.productLineWords(l) === PS.productLineWords(l)));
t('every line lib/planState lists has its word here', PS.PRODUCT_LINES.every((line) => O.productLineWords(line.key) === line.label));
t('every cycle it lists has its word here', PS.CYCLES.every((cycle) => O.cycleWords(cycle.months) === cycle.label));
{
  const source = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/components/CompanyPlanDetails/overview.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  t('this module keeps no word of its own for a line or a cycle', !/Business phone|Contact centre|Sales dialer|AI agents?|"Annual"|"Yearly"|"Monthly"/.test(source) && /from "@\/lib\/planState"/.test(source));
}
t('twelve months is Annual, as the Plans list, the plan change and the pricing page say', O.cycleWords(12) === 'Annual' && O.cycleWords(12) !== 'Yearly');
t('three and six months in the checkout\'s words', O.cycleWords(3) === 'Every 3 months' && O.cycleWords(6) === 'Every 6 months');
t('a length nobody named is still said', O.cycleWords(24) === 'Every 24 months');
t('Sell is Sell, not Sales dialer', O.productLineWords('SELL') === 'Sell');
t('AI is AI agents', O.productLineWords('AI') === 'AI agents');
t('Business phone', O.productLineWords('BUSINESS') === 'Business phone' && O.productLineWords('business') === 'Business phone');
t('a word that is on every object is not a product line', O.productLineWords('constructor') === 'constructor' && O.productLineWords('toString') === 'toString');
t('a cycle that is not set is not "Monthly"', O.cycleWords(null) === null && O.cycleWords(0) === null);
t('Support is Support, not Business phone', O.productLineWords('CX') === 'Support');
t('Contact centre', O.productLineWords('SUPPORT') === 'Contact centre');
t('a line nobody named is printed as sent, never as Business phone', O.productLineWords('LOGISTICS') === 'LOGISTICS');
t('no line is no line', O.productLineWords(null) === null);

const bare = O.readOverview({ company: { uuid: 'c-2', name: 'X', status: null, is_trial: null, plan_status: null, plan_expiration_date: null, plan_duration: null, seats: null }, plan: { uuid: null, name: null, product_line: null, status: null, cost_bought_at: null }, next_bill: null, addons: [], pending_request: null, history: [] });
terms = O.planTerms(bare);
t('no plan says so', term('plan').value === 'No plan' && term('plan').inWords === true);
t('a price that is not set says Not set', term('price').value === 'Not set' && term('price').inWords === true);
t('not $0.00', !terms.some((x) => /\$0/.test(x.value)));
t('seats not set says Not set, not 0', term('seats').value === 'Not set');
t('a cycle not set says Not set', term('cycle').value === 'Not set');
t('a date not set says Not set', term('renews').value === 'Not set');
t('no figure of nought anywhere in it', !terms.some((x) => x.value === '0' || x.value === '$0.00'));
t('control: seats of 0 that WERE sent are printed', term('seats', O.planTerms(O.readOverview({ company: { seats: 0 }, plan: {} }))).value === '0');

const deactivated = O.readOverview({ company: { plan_status: 'INACTIVE', status: 'SUSPENDED', is_trial: true, plan_expiration_date: '2026-10-12' }, plan: { name: 'Old', status: 'D' } });
terms = O.planTerms(deactivated);
t('a plan deactivated in the plan list says so', term('plan').detail === 'Deactivated in the plan list');
t('suspended is shown, with what it is stored as', term('status').value === 'Suspended' && term('status').detail === 'stored as deactivated');
t('on a trial', term('trial').value === 'On a trial');
t('a company that is not active does not "renew"', term('renews').label !== 'Renews on');
const expired = O.planTerms(O.readOverview({ company: { plan_status: 'EXPIRED', plan_expiration_date: '2026-09-01' }, plan: {} }));
t('an expired one says expired on', term('renews', expired).label === 'Expired on' && term('status', expired).tone === 'bad');
const cancelling = O.planTerms(O.readOverview({ company: { plan_status: 'ACTIVE', plan_expiration_date: '2026-10-12' }, plan: {}, pending_request: { type: 'CANCEL', effective_on: '2026-10-12' } }));
t('with a cancellation waiting it ends, it does not renew', term('renews', cancelling).label === 'Ends on');
t('a status nobody named is printed as sent', O.statusWords('FROZEN').words === 'FROZEN');

console.log('  --- what it holds ---');
let held = O.heldAddonRows(ov.addons);
t('quantity and price with what it is per', held[0].quantity === '2' && held[0].price === '$12.00 per line' && held[0].priceInWords === false);
t('active with no end date', held[0].status === 'Active' && held[0].endsOn === 'No end date' && held[0].tone === 'good');
t('a cancelled one says when it ends', held[1].status === 'Cancelled' && held[1].endsOn === '12 Oct 2026' && held[1].tone === 'warn');
t('an included one says so', held[2].price === O.INCLUDED_TEXT && held[2].included === true);
t('and shows no price, though its row carries one', !/\$/.test(held[2].price));
t('a price that is not set says Not set, not $0.00', held[3].price === 'Not set' && held[3].priceInWords === true);
t('a quantity not sent is not 0', O.heldAddonRows([{ key: 'k', name: 'X', qty: null, unitPrice: 1, per: null, status: null, endsAt: null, included: false }])[0].quantity === 'Not sent');
t('a status not sent says so', O.heldAddonRows([{ key: 'k', name: 'X', qty: 1, unitPrice: 1, per: null, status: null, endsAt: null, included: false }])[0].status === 'Status not sent');
t('a genuine price of nothing is printed', O.heldAddonRows([{ key: 'k', name: 'X', qty: 1, unitPrice: 0, per: 'seat', status: 'ACTIVE', endsAt: null, included: false }])[0].price === '$0.00 per seat');

console.log('  --- the next bill ---');
let lines = O.nextBillLines(ov.nextBill, { planName: ov.plan.name, seats: ov.company.seats });
t('the plan, each add-on, the total', lines.map((x) => x.kind).join() === 'plan,addon,addon,addon,addon,total');
t('the plan line is the server\'s amount', lines[0].label === 'Professional' && lines[0].value === '$336.00' && lines[0].detail === '14 seats');
t('seats are said, not multiplied', lines[0].value !== '$4,704.00');
t('an add-on with its amount and what each costs', lines[1].label === '3 × Fax line' && lines[1].value === '$36.00' && lines[1].detail === '$12.00 each');
t('an included one says so and shows no charge', lines[2].detail === O.INCLUDED_TEXT && lines[2].value === O.NO_CHARGE_TEXT && lines[2].inWords === true);
t('not $0.00', lines[2].value !== '$0.00');
t('one held at no charge is not called included', lines[3].value === O.NO_CHARGE_TEXT && lines[3].detail === null);
t('an amount that could not be worked out is said in words', lines[4].value === 'Could not be worked out' && lines[4].inWords === true);
t('and so is the total', lines[5].label === 'Total, before tax' && lines[5].value === 'Could not be worked out' && lines[5].inWords === true);
t('no null part is printed as a zero', !lines.some((x) => x.inWords === false && /\$0\.00/.test(x.value)));
t('the total is not added up here', !lines.some((x) => x.value === '$372.00'));
lines = O.nextBillLines({ planAmount: 336, addons: [], addonsAmount: 0, total: 336 }, { planName: null });
t('a bill the server did work out prints its total', lines[lines.length - 1].value === '$336.00' && lines[lines.length - 1].inWords === false);
t('with no plan name the line is called Plan, and no seats are claimed', lines[0].label === 'Plan' && lines[0].detail === null);
lines = O.nextBillLines({ planAmount: 0, addons: [], addonsAmount: 0, total: 0 });
t('a genuine total of nothing IS printed', lines[lines.length - 1].value === '$0.00');
lines = O.nextBillLines({ planAmount: null, addons: [], addonsAmount: null, total: null });
t('a plan amount that is null is said in words', lines[0].value === 'Could not be worked out');
t('a negative amount is not a charge', O.readOverview({ company: {}, plan: {}, next_bill: { plan_amount: -5, addons: [], total: -5 } }).nextBill.planAmount === null);
t('an add-on with no name and no key is left out', O.readOverview({ company: {}, plan: {}, next_bill: { addons: [{ qty: 1 }, { name: 'Y' }] } }).nextBill.addons.length === 1);
t('"before tax" is said', O.BEFORE_TAX === 'before tax');

console.log('  --- a plan change or cancellation that is waiting ---');
let w = O.pendingWords(ov.pending);
t('a change names the plan and the direction', w.waiting && w.headline === 'A plan change is waiting: to Starter (a downgrade)' && w.cancellation === false);
t('and when it takes effect', /Takes effect on 13 Oct 2026\./.test(w.detail));
w = O.pendingWords({ type: 'CANCEL', planUuid: null, planName: null, effectiveOn: '2026-10-12' });
t('a cancellation', w.cancellation === true && w.headline === 'A cancellation is waiting');
w = O.pendingWords({ type: 'UPGRADE', planUuid: 'p', planName: null, effectiveOn: null });
t('a plan the server did not name, and a date it did not send, are said', /did not name/.test(w.headline) && /was not sent/.test(w.detail));
w = O.pendingWords(null);
t('nothing waiting says so', w.waiting === false && w.headline === O.NOTHING_WAITING);

console.log('  --- recent administrator actions ---');
let rows = O.historyRows(ov.history);
t('when, who, what', rows[0].when === '1 Oct 2026, 14:22 UTC' && rows[0].who === 'ops@provider.example' && rows[0].action === 'Plan changed');
t('with its detail as text', rows[0].detail === 'Professional · 14 seats');
t('an administrator nobody recorded is said', rows[1].who === 'Administrator not recorded');
t('an action nobody named a word for is printed as sent', O.actionWords('export') === 'export' && O.actionWords(null) === 'Action not recorded');
t('suspended and deactivated are told apart', O.actionWords('status:SUSPENDED') === 'Suspended' && O.actionWords('status:INACTIVE') === 'Deactivated');

console.log('  --- a server without the overview ---');
const RECORD = { uuid: 'c-1', name: 'Calder Valley Vets', plan_uuid: 'p-1', plan_duration: 12, plan_start_date: '2026-01-12', plan_expiration_date: '2027-01-12', is_trial: 'N', plan_status: 'ACTIVE', amount: '42.5000', licenses: 14, did_count: 9, plan: { uuid: 'p-1', plan_name: 'Professional', free_storage: 10, per_gb_price: '0.50' } };
const fb = O.overviewFromCompanyRecord(RECORD);
t('the company record gives the plan, its cycle, dates and seats', fb.source === 'record' && fb.plan.name === 'Professional' && fb.company.planDuration === 12 && fb.company.seats === 14 && fb.company.isTrial === false);
terms = O.planTerms(fb);
t('the line and the price bought at are left out, not guessed', !term('line') && !term('price'));
t('what it does know is printed', term('plan').value === 'Professional' && term('cycle').value === 'Annual' && term('renews').value === '12 Jan 2027' && term('seats').value === '14');
t('no plan cost of $0 is invented', !terms.some((x) => /\$/.test(x.value)));
t('what it holds is unknown, not empty', fb.addons === null);
t('its next bill is unknown', fb.nextBill === null);
t('a waiting change is "not said"', fb.pending === undefined);
t('no record is no overview', O.overviewFromCompanyRecord(null) === null);
t('the one sentence names what is missing', /product line/.test(O.MISSING_WITHOUT_OVERVIEW) && /next bill/.test(O.MISSING_WITHOUT_OVERVIEW) && /holds/.test(O.MISSING_WITHOUT_OVERVIEW));

const OPS = { success: true, message: 'History', data: [
  { id: 31, action: 'plan', admin_email: 'ops@provider.example', reason: 'customer asked', before_state: { licenses: 10 }, after_state: { plan_name: 'Professional', licenses: 14 }, created_at: '2026-10-01T14:22:05.000Z' },
  { id: 30, action: 'funds:add', admin_email: 'billing@provider.example', reason: 'goodwill', before_state: { amount: '25.0000' }, after_state: { amount: '42.5000' }, created_at: '2026-09-18T09:03:41.000Z' },
  { id: 29, action: 'status:SUSPENDED', admin_email: null, reason: null, before_state: { plan_status: 'ACTIVE' }, after_state: { plan_status: 'INACTIVE' }, created_at: '2026-09-02T16:40:00.000Z' },
  { id: 28, action: 'validity', admin_email: 'a@b.c', reason: 'extension', before_state: { plan_expiration_date: '2026-09-12' }, after_state: { plan_expiration_date: '2026-10-12T00:00:00.000Z' }, created_at: '2026-09-01T10:00:00.000Z' },
  { id: 27, action: 'funds:deduct', admin_email: 'a@b.c', reason: 'correction', before_state: {}, after_state: { amount: 0 }, created_at: '2026-08-30T10:00:00.000Z' },
] };
rows = O.historyFromOpsRows(OPS);
t('the existing history route is read', rows.length === 5 && rows[0].action === 'Plan changed' && rows[0].who === 'ops@provider.example');
t('a plan change says the plan, the seats and the reason', rows[0].detail === 'Professional · 14 seats — customer asked');
t('funds say before and after', rows[1].detail === '$25.00 → $42.50 — goodwill');
t('a suspension is told apart from what it is stored as', rows[2].action === 'Suspended' && rows[2].detail === 'Active → Suspended');
t('with no administrator recorded', rows[2].who === 'Administrator not recorded');
t('validity says the two dates', rows[3].detail === '12 Sep 2026 → 12 Oct 2026 — extension');
t('a balance the row does not carry is not $0.00', rows[4].detail === 'not recorded → $0.00 — correction');
t('an empty history is empty', O.historyFromOpsRows({ success: true, message: 'History', data: [] }).length === 0);
t('no list is null', O.historyFromOpsRows({ data: { message: 'x' } }) === null);

console.log('  --- a plan id is an opaque key, not a GUID ---');
/* Three live plans (Starter, Professional, Ultimate) carry ids of GUID shape
   with letters outside hex. An id is kept and sent back as the exact string:
   never validated, parsed, trimmed or case-folded. */
const ODD_PLAN = 'PROFESS1-onal-4XyZ-9qrs-UVWXYZghijkl';
const ODD_OTHER = 'starter0-PLAN-4xyz-9QRS-uvwxyzGHIJKL';
const ODD_COMPANY = 'calderv0-vets-4xyz-9qrs-uvwxyzghijkl';
t('the test id really is GUID-shaped with letters outside hex', /^[0-9A-Za-z]{8}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{12}$/.test(ODD_PLAN) && !/^[0-9a-f-]{36}$/i.test(ODD_PLAN));
const odd = O.readOverview({ success: true, message: 'Overview', data: Object.assign({}, ANSWER.data, {
  company: Object.assign({}, ANSWER.data.company, { uuid: ODD_COMPANY }),
  plan: Object.assign({}, ANSWER.data.plan, { uuid: ODD_PLAN }),
  pending_request: { type: 'DOWNGRADE', plan_uuid: ODD_OTHER, plan_name: 'Starter', effective_on: '2026-10-13' },
}) });
t('the overview is read', odd !== null && odd.source === 'overview');
t('the plan id is kept exactly - case and all', odd.plan.uuid === ODD_PLAN);
t('and the company id', odd.company.uuid === ODD_COMPANY);
t('and the id of the plan it is moving to', odd.pending.planUuid === ODD_OTHER);
terms = O.planTerms(odd);
t('the plan\'s name is shown', term('plan').value === 'Professional' && term('plan').inWords === false);
t('with its terms', term('line').value === 'Business phone' && term('price').value === '$24.00' && term('seats').value === '14');
lines = O.nextBillLines(odd.nextBill, { planName: odd.plan.name });
t('its next bill is shown', lines[0].label === 'Professional' && lines[0].value === '$336.00' && lines[1].value === '$36.00' && lines.length === 6);
held = O.heldAddonRows(odd.addons);
t('and its add-ons', held.length === 4 && held[0].name === 'Fax line' && held[0].price === '$12.00 per line' && held[2].price === O.INCLUDED_TEXT);
t('and the waiting change names its plan', O.pendingWords(odd.pending).headline === 'A plan change is waiting: to Starter (a downgrade)');
const oddRecord = O.overviewFromCompanyRecord(Object.assign({}, { uuid: ODD_COMPANY, name: 'X', plan_uuid: ODD_PLAN, plan_status: 'ACTIVE', licenses: 3, plan: { uuid: ODD_PLAN, plan_name: 'Professional' } }));
t('a server without the overview keeps the id exactly too', oddRecord.plan.uuid === ODD_PLAN && oddRecord.plan.name === 'Professional' && oddRecord.company.uuid === ODD_COMPANY);
t('an id with a space or a capital is not tidied', O.readOverview({ company: { uuid: ' Ab C ' }, plan: { uuid: 'Zz-99 ' } }).plan.uuid === 'Zz-99 ' && O.readOverview({ company: { uuid: ' Ab C ' }, plan: {} }).company.uuid === ' Ab C ');
t('an add-on\'s id is kept exactly', O.readOverview({ company: {}, plan: {}, addons: [{ uuid: 'ADDON-zz-Q', addon_id: 'Fax_Line', name: 'Fax line' }] }).addons[0].key === 'ADDON-zz-Q' && O.readOverview({ company: {}, plan: {}, addons: [{ addon_id: 'Fax_Line', name: 'Fax line' }] }).addons[0].addonId === 'Fax_Line');
t('no plan id at all is still "No plan" only when there is no name', term('plan', O.planTerms(O.readOverview({ company: {}, plan: { uuid: ODD_PLAN, name: null } }))).value === 'No plan');

console.log('  --- in step with the tenant\'s Billing ---');
const tenant = path.join(__dirname, '..', '..', 'src', 'lib', 'next-bill.ts');
if (fs.existsSync(tenant)) {
  const text = fs.readFileSync(tenant, 'utf8');
  t('"before tax" is the tenant\'s', text.includes(`'${O.BEFORE_TAX}'`));
  t('"No charge" is the tenant\'s', text.includes(`'${O.NO_CHARGE_TEXT}'`));
  t('the fields read are the ones the tenant reads', ['plan_amount', 'addons_amount', 'unit_price', 'included', 'total'].every((f) => text.includes(f)));
} else {
  console.log('    SKIP  the customer portal\'s source is not beside this one; its wording was not compared');
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
