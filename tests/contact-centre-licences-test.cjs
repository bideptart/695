/* A contact-centre seat is taken when an agent joins, and given back on the
 * last leave.
 *
 * The message is part of the test. "No contact-centre licences left" sends an
 * admin hunting; "5 of 5 in use" tells them what to buy, and the spec asks for
 * exactly that wording.
 */

const {
  usedSeats,
  freeSeats,
  planJoin,
  planBulkJoin,
  freesSeatOnLeave,
  seatSummary,
  LICENCES_LINK,
} = require('./contact-centre-licences.build.cjs');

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

const m = (queue, user) => ({ queue_uuid: queue, user_uuid: user });

const FULL = {
  licensed: 5,
  memberships: [m('q1', 'u1'), m('q1', 'u2'), m('q1', 'u3'), m('q2', 'u4'), m('q2', 'u5')],
};

/* ---- Counting people, not memberships ----------------------------------- */

is('one person in four queues is one seat',
  usedSeats([m('q1', 'u1'), m('q2', 'u1'), m('q3', 'u1'), m('q4', 'u1')]), 1);
is('five people are five seats', usedSeats(FULL.memberships), 5);
is('nobody is no seats', usedSeats([]), 0);

is('free seats is the ceiling minus the people', freeSeats({ licensed: 8, memberships: FULL.memberships }), 3);
is('no ceiling means no number to report', freeSeats({ licensed: null, memberships: [] }), null);
is('a ceiling already over-subscribed does not go negative',
  freeSeats({ licensed: 2, memberships: FULL.memberships }), 0);

/* ---- THE TEST: the add fails cleanly when none is free ------------------- */

{
  const plan = planJoin(FULL, 'u6');
  ok('a sixth person is refused', plan.ok === false);
  is('the refusal is the one the spec names', plan.message, 'No contact-centre licences left — 5 of 5 in use.');
  is('it carries the link to licences', plan.link, LICENCES_LINK);
  is('it says how many are in use', plan.used, 5);
  is('it says the ceiling', plan.licensed, 5);
}

/* ---- THE CONTROL: with a seat free, the add goes through ----------------- */

{
  const plan = planJoin({ licensed: 6, memberships: FULL.memberships }, 'u6');
  is('CONTROL: a free seat is accepted', plan.ok, true);
  is('and it consumes one', plan.consumes_seat, true);
}

{
  // Somebody already in another contact centre joins a second one.
  const plan = planJoin(FULL, 'u1');
  is('an agent already seated may join another queue even when full', plan.ok, true);
  is('and consumes nothing more', plan.consumes_seat, false);
}

is('with no ceiling set, nothing is refused',
  planJoin({ licensed: null, memberships: FULL.memberships }, 'u9').ok, true);
is('a ceiling of zero is read as no ceiling, not as a ban',
  planJoin({ licensed: 0, memberships: [] }, 'u1').ok, true);

/* ---- All or nothing on a bulk add ---------------------------------------- */

{
  const plan = planBulkJoin({ licensed: 6, memberships: FULL.memberships }, ['u6', 'u7']);
  ok('two into one free seat is refused', plan.ok === false);
  is('it says what it would need', plan.would_use, 7);
  ok('the refusal says how many more were asked for', plan.message.includes('Adding 2 more'));
}

{
  const plan = planBulkJoin({ licensed: 7, memberships: FULL.memberships }, ['u6', 'u7']);
  is('CONTROL: two into two free seats goes through', plan.ok, true);
  is('and would use seven', plan.would_use, 7);
}

{
  // People already seated do not count again in a bulk add.
  const plan = planBulkJoin(FULL, ['u1', 'u2']);
  is('re-adding people who already have seats is accepted when full', plan.ok, true);
  is('and needs no more seats', plan.would_use, 5);
}

/* ---- Giving the seat back ------------------------------------------------ */

ok('leaving your only contact centre frees the seat',
  freesSeatOnLeave([m('q1', 'u1')], 'u1', 'q1') === true);
ok('CONTROL: leaving one of two frees nothing',
  freesSeatOnLeave([m('q1', 'u1'), m('q2', 'u1')], 'u1', 'q1') === false);
ok('leaving a queue you are not in frees nothing',
  freesSeatOnLeave([m('q1', 'u1')], 'u1', 'q2') === false);

/* ---- The line above the picker ------------------------------------------- */

is('the summary reads as a person would say it', seatSummary(FULL), '5 of 5 contact-centre licences in use.');
is('with no ceiling it says so', seatSummary({ licensed: null, memberships: [m('q1', 'u1')] }),
  '1 in contact centres. No licence limit set.');

console.log(`contact-centre-licences: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
