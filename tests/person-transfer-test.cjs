/* Moving one person to another office.
 *
 * Nine categories, because this project has been bitten by the gaps between
 * them: allowed, denied, wrong company, wrong office or group, missing
 * permission, stale or concurrent save, empty and default state, failure and
 * recovery, and audit evidence.
 *
 * The two that carry the most weight here are the stale-save cases and the
 * empty-state cases. Eleven screens on this platform already save blank over
 * real data after a failed load, and a transfer screen that does it moves a
 * person to an office called "" — so a plan built from a half-loaded screen
 * must refuse, not proceed.
 */

const {
  planTransfer,
  sortTransfer,
  blocksTransfer,
  countByLevel,
  summariseTransfer,
  buildTransferWrite,
  sameCountry,
  samePriceLevel,
  personName,
} = require('./person-transfer.build.cjs');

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

const codes = (lines) => lines.map((line) => line.code);
const has = (lines, code) => lines.some((line) => line.code === code);
const find = (lines, code) => lines.find((line) => line.code === code);

/* ------------------------------------------------------------- the fixture */

const LONDON = { uuid: 'site-london', name: 'London', country: 'GB', price_level: '1' };
const LEEDS = { uuid: 'site-leeds', name: 'Leeds', country: 'GB', price_level: '1' };
const AUSTIN = { uuid: 'site-austin', name: 'Austin', country: 'US', price_level: '1' };
const MUMBAI = { uuid: 'site-mumbai', name: 'Mumbai', country: 'IN', price_level: '3' };

const SAM = {
  uuid: 'user-sam',
  first_name: 'Sam',
  last_name: 'Okoro',
  email: 'sam@example.com',
  extension: '1042',
  site_uuid: 'site-london',
  status: 'ACTIVE',
  deleted_at: null,
  role: 'AGENT',
};

const base = (over = {}) => ({
  person: SAM,
  from: LONDON,
  to: LEEDS,
  numbers: [{ did_number: '+442071234567', site_uuid: 'site-london', country: 'GB', kind: 'local' }],
  devices: [],
  memberships: [],
  callerRole: 'ADMIN',
  planAllowsTransfer: true,
  ...over,
});

/* ------------------------------------------------------------- 1. ALLOWED */

{
  const lines = planTransfer(base());
  ok('an owner may move somebody between two UK offices', !blocksTransfer(lines));
  ok('their number goes with them', has(lines, 'number-moves'));
  ok('their extension is kept', has(lines, 'extension-kept'));
  is('nothing is lost', countByLevel(lines, 'loses'), 0);
  is('the summary says so', summariseTransfer(lines), 'Everything they have goes with them.');
}

{
  /* A people admin is an administrator too. The screen must not be stricter
     than the server, or it hides a verb the API would have allowed. */
  ['ADMIN', 'MANAGER', 'SUB-ADMIN'].forEach((role) => {
    const lines = planTransfer(base({ callerRole: role }));
    ok(`${role} may move somebody`, !has(lines, 'not-an-admin'));
  });
  /* The control for that loop: a role that is NOT an administrator is refused,
     so the loop above is proving something rather than passing vacuously. */
  ok('AGENT may not', has(planTransfer(base({ callerRole: 'AGENT' })), 'not-an-admin'));
}

/* -------------------------------------------------------------- 2. DENIED */

{
  const lines = planTransfer(base({ callerRole: 'AGENT' }));
  ok('an agent is blocked', blocksTransfer(lines));
  is('and told why', find(lines, 'not-an-admin').level, 'blocked');
  is('the summary refuses', summariseTransfer(lines), 'This move cannot go ahead yet.');
  is('a blocked plan yields no write', buildTransferWrite(base({ callerRole: 'AGENT' })), null);
}

{
  const lines = planTransfer(base({ planAllowsTransfer: false }));
  ok('a plan without multi-office management blocks the move', has(lines, 'plan-excludes'));
  ok('and it is a block, not a warning', blocksTransfer(lines));
}

{
  const removed = planTransfer(base({ person: { ...SAM, deleted_at: '2026-09-19T10:00:00Z' } }));
  ok('a removed person cannot be moved', has(removed, 'person-removed'));
  ok('restore is named as the way round', /Restore them first/.test(find(removed, 'person-removed').message));
}

/* ------------------------------------------------------- 3. WRONG COMPANY */

{
  /* A site that belongs to another tenant arrives here as a target the caller
     never had. The plan cannot see tenants — that is the server's job — but it
     must not INVENT a same-office shortcut that would make a foreign uuid look
     harmless. Sam is at site-london; a foreign uuid is a genuine move, so the
     plan proceeds and the server's company filter is what refuses it. This
     test exists to pin that division of labour, so nobody later "helpfully"
     silences a cross-tenant target here and calls it handled. */
  const foreign = { uuid: 'site-other-tenant', name: 'Someone else s office', country: 'GB', price_level: '1' };
  const lines = planTransfer(base({ to: foreign }));
  ok('a foreign office is not silently treated as the same office', !has(lines, 'same-office'));
  ok('and the plan does not pretend to authorise it', !blocksTransfer(lines) || has(lines, 'not-an-admin'));
}

/* ------------------------------------------------ 4. WRONG OFFICE OR GROUP */

{
  const lines = planTransfer(base({ to: LONDON }));
  ok('moving somebody to the office they are already at is blocked', has(lines, 'same-office'));
  is('and nothing else is offered', codes(lines), ['same-office']);
}

{
  const lines = planTransfer(
    base({
      memberships: [
        { uuid: 'q1', name: 'London Support', site_uuid: 'site-london', kind: 'queue' },
        { uuid: 'g1', name: 'London Sales', site_uuid: 'site-london', kind: 'group' },
        { uuid: 'q2', name: 'Leeds Support', site_uuid: 'site-leeds', kind: 'queue' },
        { uuid: 'q3', name: 'Everyone', kind: 'queue' },
      ],
    }),
  );
  is('the two memberships at the old office are named', countByLevel(lines, 'loses'), 2);
  ok('the queue at the destination is not flagged', !/Leeds Support/.test(JSON.stringify(lines)));
  ok('a company-wide queue with no office is not flagged', !/Everyone/.test(JSON.stringify(lines)));
  const flagged = lines.filter((line) => line.code === 'membership-other-office');
  ok('the queue line talks about answering calls', /answering calls/.test(flagged[0].message));
  ok('the group line says "group", not "queue"', /group/.test(flagged[1].message));
}

/* --------------------------------------------- 5. MISSING PERMISSION */

{
  /* No role at all — a caller whose role could not be resolved. Fails closed:
     the same way the server's roleGuard does. */
  const lines = planTransfer(base({ callerRole: '' }));
  ok('an unresolvable role is refused', has(lines, 'not-an-admin'));
  const undef = planTransfer(base({ callerRole: undefined }));
  ok('an absent role is refused too', has(undef, 'not-an-admin'));
}

/* ------------------------------------------- 6. STALE / CONCURRENT SAVE */

{
  /* The office list failed to load, so the target select holds a label with no
     uuid. This is the exact shape that has emptied fields on eleven screens.
     The plan must refuse, not move Sam to an office called "". */
  const lines = planTransfer(base({ to: { uuid: '', name: 'Leeds' } }));
  ok('a target with no id is refused', has(lines, 'no-target'));
  is('and nothing else is offered', codes(lines), ['no-target']);
  is('no write can be built from it', buildTransferWrite(base({ to: { uuid: '', name: 'Leeds' } })), null);
}

{
  /* The person record arrived without its current office — a partial load. The
     plan must not conclude "already there" from two blanks and block the move
     as a no-op; nor may it claim the old office by name. */
  const lines = planTransfer(base({ person: { ...SAM, site_uuid: '' }, from: null }));
  ok('a person with no known office can still be moved', !blocksTransfer(lines));
  ok('and the unknown old office is not named as a real place', /that office/.test(JSON.stringify(lines)));
}

{
  /* Two admins moving the same person to two different offices. The plan is
     pure, so the second one simply plans from whatever it was given; what must
     NOT happen is a plan built from person A and office B silently agreeing. */
  const first = buildTransferWrite(base({ to: LEEDS }));
  const second = buildTransferWrite(base({ to: AUSTIN }));
  ok('two concurrent plans name two different destinations', first.site_uuid !== second.site_uuid);
  is('and each write names the person it was built for', first.user_uuid, 'user-sam');
}

/* --------------------------------------------- 7. EMPTY / DEFAULT STATE */

{
  is('no person at all yields no plan', planTransfer({ person: null }), []);
  is('no target yields exactly one line', codes(planTransfer({ person: SAM })), ['no-target']);
}

{
  /* A brand-new person with nothing: no number, no device, no membership. */
  const lines = planTransfer(base({ numbers: [], devices: [], memberships: [] }));
  ok('an empty person still moves', !blocksTransfer(lines));
  ok('and nothing is claimed to move with them', !has(lines, 'number-moves'));
  ok('history is still mentioned', has(lines, 'history-stays'));
}

{
  const pending = planTransfer(base({ person: { ...SAM, status: 'PENDING' } }));
  ok('somebody who has not accepted yet can be moved', !blocksTransfer(pending));
  ok('and is told the invite still stands', /invite itself still stands/.test(find(pending, 'person-pending').message));
}

{
  /* An office row with no country. Treating that as "different country" would
     release a working number over missing reference data. */
  ok('a blank country counts as the same country', sameCountry(LONDON, { uuid: 'x', name: 'X' }));
  ok('two blanks count as the same country', sameCountry({}, {}));
  ok('two different countries do not', !sameCountry(LONDON, AUSTIN));
  ok('a blank price level is not a mismatch', samePriceLevel(LONDON, { uuid: 'x', name: 'X' }));
  ok('two different price levels are', !samePriceLevel(LONDON, MUMBAI));
  const unknownCountry = planTransfer(base({ to: { uuid: 'site-x', name: 'New office' } }));
  ok('so a number is not released over a blank country', has(unknownCountry, 'number-moves'));
  ok('and never released', !has(unknownCountry, 'number-released-abroad'));
}

/* ------------------------------------------ 8. FAILURE AND RECOVERY */

{
  /* Cross-border: the number cannot follow. The admin must be told where it
     went and that the person is left with nothing to be called on. */
  const lines = planTransfer(base({ to: AUSTIN }));
  ok('the number is released on a cross-border move', has(lines, 'number-released-abroad'));
  const line = find(lines, 'number-released-abroad');
  ok('the recovery is named: it is in unused numbers', /unused numbers/.test(line.message));
  ok('and the consequence is named: they have no number', /no number/.test(line.message));
  ok('it still costs money, and that is said', /stays on your bill/.test(line.message));
  is('the summary counts the loss', summariseTransfer(lines), 'One thing does not survive this move.');
  const write = buildTransferWrite(base({ to: AUSTIN }));
  is('the write releases it rather than re-stamping it', write.number_site_updates, []);
  is('and names it for release', write.release_numbers, ['+442071234567']);
}

{
  /* Cross-border AND a price-level mismatch: blocked before anything is
     released, so a refused move cannot half-happen. */
  const lines = planTransfer(base({ to: MUMBAI }));
  ok('a price-level mismatch blocks', has(lines, 'price-level-mismatch'));
  ok('and the block sorts above the loss', sortTransfer(lines)[0].level === 'blocked');
  is('so no write is produced at all', buildTransferWrite(base({ to: MUMBAI })), null);
}

{
  /* The write must be complete: every row a transfer touches, named once. A
     caller that forgets one of these is how a person ends up half-moved. */
  const write = buildTransferWrite(
    base({
      devices: [
        { uuid: 'dev-1', label: 'Desk phone', site_uuid: 'site-london' },
        { uuid: 'dev-2', label: 'Spare handset', site_uuid: 'site-london' },
      ],
    }),
    ['dev-1'],
  );
  is('the person is moved', write.site_uuid, 'site-leeds');
  is("the number's own office is re-stamped too", write.number_site_updates, [
    { did_number: '+442071234567', site_uuid: 'site-leeds' },
  ]);
  is('only the handset the admin confirmed moves', write.device_site_updates, [
    { uuid: 'dev-1', site_uuid: 'site-leeds' },
  ]);
  is('and nothing is released', write.release_numbers, []);
}

{
  /* Devices default to staying. A transfer that moved every handset on paper
     would put a London phone on the Leeds books. */
  const write = buildTransferWrite(base({ devices: [{ uuid: 'dev-1', label: 'Desk phone' }] }));
  is('no handset moves unless it is named', write.device_site_updates, []);
  const lines = planTransfer(base({ devices: [{ uuid: 'dev-1', label: 'Desk phone' }] }));
  ok('and the admin is asked about it', has(lines, 'device-left-behind'));
}

/* -------------------------------------------------- 9. AUDIT EVIDENCE */

{
  /* Everything a later reader needs in order to say what was done, to whom,
     and what it touched, has to be present in the write itself. An audit row
     that says only "transferred" cannot be checked against anything. */
  const write = buildTransferWrite(
    base({ devices: [{ uuid: 'dev-1', label: 'Desk phone' }] }),
    ['dev-1'],
  );
  ok('the write names the person', Boolean(write.user_uuid));
  ok('the write names the destination', Boolean(write.site_uuid));
  is(
    'and every kind of row it touches is listed, not summarised',
    Object.keys(write).sort(),
    ['device_site_updates', 'number_site_updates', 'release_numbers', 'site_uuid', 'user_uuid'],
  );
}

{
  /* The plan itself is the evidence of what the admin was shown before they
     agreed. Each line has to carry a stable code, so an audit row can quote
     the code rather than the prose, which will be reworded. */
  const lines = planTransfer(base({ to: AUSTIN }));
  ok('every line has a code', lines.every((line) => typeof line.code === 'string' && line.code));
  ok('every line has a level', lines.every((line) => typeof line.level === 'string' && line.level));
  ok('every line has a message', lines.every((line) => line.message.length > 10));
  ok(
    'no line leaks a column name at the reader',
    !lines.some((line) => /site_uuid|did_numbers|sip_devices|user_uuid/.test(line.message)),
  );
}

/* ------------------------------------------------------------- housekeeping */

is('a person with no name falls back to their e-mail', personName({ email: 'x@y.z' }), 'x@y.z');
is('and with nothing at all, to a phrase', personName({}), 'this person');
is('sorting puts blocks first', sortTransfer(planTransfer(base({ to: MUMBAI })))[0].level, 'blocked');

console.log(`person-transfer: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
