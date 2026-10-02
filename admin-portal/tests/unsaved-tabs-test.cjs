/* What is entered on a tab of the company drawers and not saved yet. */
const U = require('./build/unsaved-tabs.cjs');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : fail++; console.log(`    ${c ? 'PASS' : 'FAIL'}  ${n}`); };

const opened = { statusTarget: null, statusReason: '', planChoice: null, currentPlan: 'plan-a', seats: '5', seatsOpened: '5', planReason: '', days: null, date: '', validityReason: '', amount: '', reference: '', fundsReason: '' };
const question = (over, who = 'Northwind Traders Ltd') => U.unsavedTabsQuestion(U.manageTabs({ ...opened, ...over }), who);

console.log('  --- the Manage drawer ---');
t('a drawer nobody entered anything into asks nothing', question({}) === null);
t('spaces are nothing', question({ planReason: '   ', statusReason: ' ' }) === null && U.typed('  ') === false && U.typed(0) === true);
t('a typed reason is unsaved, and the question names the tab and the company', question({ planReason: 'moved at their request' }) === 'What is entered on the Plan tab for Northwind Traders Ltd is not saved. Leave without saving it?');
t('a plan chosen that is not the company\'s own is unsaved', question({ planChoice: 'plan-b' }) !== null);
t('choosing the plan the company is already on is not a change', question({ planChoice: 'plan-a' }) === null);
t('a plan id is compared as it is - no trimming, no re-casing', question({ planChoice: 'Plan-A' }) !== null && question({ planChoice: 'a7b0c1d2-e3f4-5678-g9h0-123456789xyz', currentPlan: 'a7b0c1d2-e3f4-5678-g9h0-123456789xyz' }) === null);
t('seats that are not the company\'s are unsaved', question({ seats: '6' }) !== null && question({ seats: '' }) !== null);
t('and put back, they are not', question({ seats: '5' }) === null);
t('after a plan change the seats it was saved with are the company\'s: nothing is asked', question({ seats: '6', seatsOpened: '6' }) === null);
t('an action chosen on Status', /Status tab/.test(question({ statusTarget: 'SUSPENDED' })));
t('days or a date on Validity', /Validity tab/.test(question({ days: 30 })) && /Validity tab/.test(question({ date: '2026-12-31' })) && /Validity tab/.test(question({ days: -7 })));
t('an amount, a reference or a reason on Funds', /Funds tab/.test(question({ amount: '25' })) && /Funds tab/.test(question({ reference: 'INV-9' })) && /Funds tab/.test(question({ fundsReason: 'goodwill' })));
t('several tabs are named together', question({ planReason: 'x', amount: '5' }) === 'What is entered on the Plan and Funds tabs for Northwind Traders Ltd is not saved. Leave without saving it?');
t('all four', /on the Status, Plan, Validity and Funds tabs /.test(question({ statusTarget: 'ACTIVE', seats: '9', days: 7, reference: 'r' })));
t('with no company name it still asks', question({ planReason: 'x' }, '') === 'What is entered on the Plan tab is not saved. Leave without saving it?');

console.log('  --- Manage selected ---');
{
  const tabs = (over = {}, applied = {}) =>
    U.bulkTabs([
      { name: 'Status', now: [over.statusTarget ?? null], empty: [null], applied: applied.Status, reason: over.statusReason ?? '' },
      { name: 'Plan', now: [over.plan ?? null, over.seatsMode ?? 'keep', over.seatsMode === 'set' ? over.seats : null], empty: [null, 'keep', null], applied: applied.Plan, reason: over.planReason ?? '' },
      { name: 'Validity', now: [over.days ?? null, over.date ?? ''], empty: [null, ''], applied: applied.Validity, reason: over.validityReason ?? '' },
      { name: 'Funds', now: [over.amount ?? '', over.reference ?? ''], empty: ['', ''], applied: applied.Funds, reason: over.fundsReason ?? '' },
    ]);
  const ask = (over, applied) => U.unsavedTabsQuestion(tabs(over, applied), 'the 3 selected companies');
  t('nothing chosen asks nothing', ask({}) === null);
  t('a plan chosen and not run is unsaved', ask({ plan: 'plan-b' }) === 'What is entered on the Plan tab for the 3 selected companies is not saved. Leave without saving it?');
  t('seats asked to be set are unsaved', ask({ seatsMode: 'set', seats: '4' }) !== null);
  t('a run leaves its choice on screen: what it applied is not unsaved', ask({ plan: 'plan-b' }, { Plan: U.signature(['plan-b', 'keep', null]) }) === null);
  t('a different choice after the run is', ask({ plan: 'plan-c' }, { Plan: U.signature(['plan-b', 'keep', null]) }) !== null);
  t('a reason typed after the run is', ask({ plan: 'plan-b', planReason: 'again' }, { Plan: U.signature(['plan-b', 'keep', null]) }) !== null);
  t('one tab applied does not excuse another', /Validity tab/.test(ask({ plan: 'plan-b', days: 30 }, { Plan: U.signature(['plan-b', 'keep', null]) })));
  t('a signature treats nothing chosen the same however it is held', U.signature([undefined, '']) === U.signature([null, '']));
  t('while a run is part-way through, leaving says how far it got', U.runningQuestion({ done: 2, total: 7 }) === 'Changes are still being made: 2 of 7 companies done. Leave now and the rest are not changed?' && U.runningQuestion(null) === null);
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
