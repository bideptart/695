/* The reporting line: loops refused, and nobody hidden when their manager goes.
 *
 * The spec's test is "a report groups by manager"; its control is "a person
 * with no manager is LISTED as Unassigned, not hidden". Both are here, and so
 * is the longer cycle (A -> B -> C -> A) that a self-reference check alone
 * would let through.
 */

const {
  wouldCycle,
  checkManager,
  eligibleManagers,
  groupByManager,
  orphanedReports,
  reportingChain,
  isManagerUsable,
  UNASSIGNED_LABEL,
} = require('./manager-line.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

const C = 'company-1';
const person = (uuid, name, manager, extra) => ({
  uuid, name, manager_uuid: manager || null, company_uuid: C, status: 'ACTIVE', ...(extra || {}),
});

/* ---- Cycles --------------------------------------------------------------- */

{
  const people = [person('a', 'Asha'), person('b', 'Ben', 'a')];
  ok('A -> B -> A is a loop', wouldCycle('a', 'b', people) === true);
  ok('CONTROL: B -> A is not', wouldCycle('b', 'a', [person('a', 'Asha'), person('b', 'Ben')]) === false);
}

{
  // The long chain a self-check would miss: A reports to B, B to C, now C to A.
  const people = [person('a', 'Asha', 'b'), person('b', 'Ben', 'c'), person('c', 'Cara')];
  ok('A -> B -> C -> A is a loop', wouldCycle('c', 'a', people) === true);
  const refusal = checkManager(people[2], 'a', people);
  is('the long loop is refused with CYCLE', refusal.code, 'CYCLE');
  ok('the refusal draws the chain', refusal.message.includes('→'));
}

ok('somebody cannot be their own manager', checkManager(person('a', 'Asha'), 'a', [person('a', 'Asha')]).code === 'SELF');

{
  // A chain that is ALREADY circular in the data must not hang the check, and
  // joining onto it is refused: the line above Cara would never terminate.
  const people = [person('a', 'Asha', 'b'), person('b', 'Ben', 'a'), person('c', 'Cara')];
  ok('an existing loop does not hang the walk, it refuses',
    wouldCycle('c', 'a', people) === true);
  is('the chain walk stops on a loop', reportingChain('a', people).length, 2);
}

/* ---- Same company, usable ------------------------------------------------- */

{
  const outsider = { uuid: 'x', name: 'Xan', manager_uuid: null, company_uuid: 'other', status: 'ACTIVE' };
  const people = [person('a', 'Asha'), outsider];
  is('a manager in another company is refused', checkManager(people[0], 'x', people).code, 'OTHER_COMPANY');
}

is('a manager who does not exist is refused',
  checkManager(person('a', 'Asha'), 'nobody', [person('a', 'Asha')]).code, 'NOT_FOUND');

{
  const people = [person('a', 'Asha'), person('s', 'Sam', null, { status: 'SUSPENDED' })];
  is('a suspended manager is refused', checkManager(people[0], 's', people).code, 'NOT_USABLE');
  ok('the refusal names them', checkManager(people[0], 's', people).message.includes('Sam'));
}

is('clearing the manager is always allowed',
  checkManager(person('a', 'Asha', 'b'), null, [person('a', 'Asha', 'b'), person('b', 'Ben')]), { ok: true });

ok('an active person can manage', isManagerUsable(person('a', 'A')) === true);
ok('a removed person cannot', isManagerUsable(person('a', 'A', null, { status: 'REMOVED' })) === false);

/* ---- The picker offers only what the server accepts ---------------------- */

{
  const people = [
    person('a', 'Asha', 'b'),
    person('b', 'Ben'),
    person('c', 'Cara', 'a'),
    person('s', 'Sam', null, { status: 'SUSPENDED' }),
    { uuid: 'x', name: 'Xan', manager_uuid: null, company_uuid: 'other', status: 'ACTIVE' },
  ];
  const offered = eligibleManagers(people[0], people).map((entry) => entry.uuid).sort();
  is('the picker offers only same-company, usable, loop-free people', offered, ['b']);
  offered.forEach((uuid) => {
    ok(`the server accepts ${uuid} too`, checkManager(people[0], uuid, people).ok === true);
  });
}

/* ---- THE TEST: the report groups by manager ------------------------------ */

{
  const people = [
    person('boss', 'Bina'),
    person('a', 'Asha', 'boss'),
    person('b', 'Ben', 'boss'),
    person('c', 'Cara'),
  ];
  const groups = groupByManager(people);
  is('two groups: Bina and Unassigned', groups.length, 2);
  is('the first group is headed by the manager', groups[0].label, 'Bina');
  is('two people report to Bina', groups[0].people.length, 2);

  /* ---- THE CONTROL: no manager means Unassigned, never hidden ------------- */
  const unassigned = groups[groups.length - 1];
  is('the last group is Unassigned', unassigned.label, UNASSIGNED_LABEL);
  is('Unassigned carries a manager_uuid of null', unassigned.manager_uuid, null);
  is('Bina and Cara are both in it', unassigned.people.map((entry) => entry.name).sort(), ['Bina', 'Cara']);

  const listed = groups.reduce((total, group) => total + group.people.length, 0);
  is('CONTROL: every person appears exactly once', listed, people.length);
}

{
  // The Unassigned bucket is not emitted when nobody is in it.
  const groups = groupByManager([person('boss', 'Bina', null), person('a', 'Asha', 'boss')]);
  ok('Unassigned still appears because Bina has no manager',
    groups.some((group) => group.label === UNASSIGNED_LABEL));
}

/* ---- A manager who leaves ------------------------------------------------- */

{
  const people = [
    person('boss', 'Bina', null, { status: 'REMOVED' }),
    person('a', 'Asha', 'boss'),
  ];
  const groups = groupByManager(people);
  is('a removed manager heads no group', groups.length, 1);
  is('their reports fall into Unassigned', groups[0].label, UNASSIGNED_LABEL);
  is('nobody is lost', groups[0].people.length, 2);
}

{
  const people = [person('boss', 'Bina'), person('a', 'Asha', 'boss'), person('c', 'Cara')];
  const orphans = orphanedReports('boss', people);
  is('the delete path is told who needs clearing', orphans.map((p) => p.uuid), ['a']);
  ok('it never returns the manager', orphans.every((p) => p.uuid !== 'boss'));
}

console.log(`manager-line: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
