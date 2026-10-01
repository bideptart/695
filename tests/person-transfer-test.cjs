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


const passedBeforeLaneP = passed;
const failedBeforeLaneP = failed;
console.log(`person-transfer (lane M plan): ${passed} passed, ${failed} failed`);

/* =============================================================================
 * LANE P — the enforcement half.
 *
 * Everything above is lane M's plan and is untouched. Below is
 * `decideOfficeTransfer`, which the endpoint mirrors, and which fails CLOSED:
 * where the plan shrugs at missing input, the decision refuses.
 *
 * Every category below carries a CONTROL — a case of the same shape that is
 * ALLOWED — because a refusal that refuses everything proves nothing. Where a
 * loop asserts a refusal, the control is the row outside the loop that passes.
 * ===========================================================================*/

const {
  decideOfficeTransfer,
  buildTransferRequest,
  buildTransferAudit,
  describeTransferFailure,
  scopeLocations,
  TRANSFER_STAGE_ORDER,
  TRANSFER_DENY_MESSAGES,
  PERSON_SETTINGS_KEYS,
} = require('./person-transfer.build.cjs');

const CO = 'company-acme';
const OTHER_CO = 'company-rival';

const siteP = (uuid, name, country, company = CO) => ({
  uuid,
  name,
  country,
  price_level: '1',
  company_uuid: company,
});

const P_LONDON = siteP('site-london', 'London', 'GB');
const P_LEEDS = siteP('site-leeds', 'Leeds', 'GB');
const P_AUSTIN = siteP('site-austin', 'Austin', 'US');
const P_FOREIGN = siteP('site-rival', 'Rival HQ', 'GB', OTHER_CO);

const SAM_P = {
  uuid: 'user-sam',
  first_name: 'Sam',
  last_name: 'Okoro',
  email: 'sam@example.com',
  extension: '1042',
  site_uuid: 'site-london',
  status: 'ACTIVE',
  deleted_at: null,
  role: 'AGENT',
  company_uuid: CO,
  updated_at: '2026-09-20T09:00:00Z',
};

const OWNER = { uuid: 'user-owner', company_uuid: CO, systemRole: 'ADMIN' };
const locationAdmin = (...sites) => ({
  uuid: 'user-manager',
  company_uuid: CO,
  systemRole: 'MANAGER',
  scope: { level: 'location', location_uuids: sites },
});
const groupAdmin = {
  uuid: 'user-groupadmin',
  company_uuid: CO,
  systemRole: 'SUB-ADMIN',
  scope: { level: 'group', group_uuids: ['group-sales'] },
};

/** The freshness token the screen loaded with. */
const FRESH = { site_uuid: 'site-london', updated_at: '2026-09-20T09:00:00Z' };

const decide = (over = {}) =>
  decideOfficeTransfer({
    caller: OWNER,
    person: SAM_P,
    destination: P_LEEDS,
    expected: FRESH,
    planAllowsTransfer: true,
    ...over,
  });

/* --------------------------------------------------------- P1. ALLOWED */

{
  const d = decide();
  ok('P1 the owner may move somebody between two offices', d.ok);
  is('P1 and the status is 200', d.status, 200);
  is('P1 and the reason says allowed', d.reason, 'allowed');
}

{
  /* A location admin who holds BOTH ends is allowed. This is the control for
     every scope refusal below: same role, same shape, one office added. */
  const d = decide({ caller: locationAdmin('site-london', 'site-leeds') });
  ok('P1 a location admin holding both offices may move between them', d.ok);
}

{
  /* A company-wide MANAGER — the owner explicitly widened them — is allowed. */
  const d = decide({ caller: { ...locationAdmin(), scope: { level: 'company' } } });
  ok('P1 a manager the owner made company-wide may move anybody', d.ok);
}

/* ---------------------------------------------------------- P2. DENIED */

{
  is('P2 an agent is refused', decide({ caller: { ...OWNER, systemRole: 'AGENT' } }).reason, 'not-an-admin');
  is('P2 with 403', decide({ caller: { ...OWNER, systemRole: 'AGENT' } }).status, 403);
  is(
    'P2 a supervisor is refused in their own words',
    decide({ caller: { ...OWNER, systemRole: 'SUPERVISOR' } }).reason,
    'supervisor-configures-nothing',
  );
  is(
    'P2 a caller whose role could not be read is refused, not defaulted',
    decide({ caller: { ...OWNER, systemRole: '' } }).reason,
    'unresolved-caller',
  );
  is(
    'P2 a removed person cannot be moved',
    decide({ person: { ...SAM_P, deleted_at: '2026-09-19T10:00:00Z' } }).reason,
    'person-removed',
  );
  is(
    'P2 and a removed person is a conflict, not a permission problem',
    decide({ person: { ...SAM_P, deleted_at: '2026-09-19T10:00:00Z' } }).status,
    409,
  );
  is(
    'P2 a plan without multi-office management refuses',
    decide({ planAllowsTransfer: false }).reason,
    'plan-excludes',
  );
  is(
    'P2 moving somebody to the office they are already at is refused',
    decide({ destination: P_LONDON }).reason,
    'same-office',
  );
}

{
  /* Nobody moves themselves, owner included. The control is the same owner
     moving somebody else, which is P1 above and passes. */
  const d = decide({ caller: { ...OWNER, uuid: 'user-sam' } });
  is('P2 an administrator cannot move themselves', d.reason, 'own-office');
  const control = decide({ caller: { ...OWNER, uuid: 'user-someone-else' } });
  ok('P2 CONTROL the same owner moving somebody else is allowed', control.ok);
}

/* --------------------------------------------------- P3. WRONG COMPANY */

{
  const d = decide({ destination: P_FOREIGN });
  is('P3 an office in another company is refused', d.reason, 'wrong-company');
  is('P3 as not-found, so it cannot be used to map another tenant', d.status, 404);
  is(
    'P3 and a person in another company is refused with the SAME sentence',
    decide({ person: { ...SAM_P, company_uuid: OTHER_CO } }).message,
    d.message,
  );
}

{
  /* A destination whose company nobody established is not assumed to be ours. */
  const bare = { uuid: 'site-unknown', name: 'Somewhere', country: 'GB' };
  is('P3 a destination with no company is refused', decide({ destination: bare }).reason, 'wrong-company');
  /* CONTROL: the identical office WITH our company on it is allowed. */
  ok('P3 CONTROL the same office stamped with our company is allowed', decide({ destination: { ...bare, company_uuid: CO } }).ok);
}

{
  is(
    'P3 a caller with no company of their own is refused',
    decide({ caller: { ...OWNER, company_uuid: '' } }).reason,
    'wrong-company',
  );
}

/* ------------------------------------------- P4. WRONG OFFICE OR GROUP */

{
  /* THE HOLE THIS LANE CLOSES. The live helper checks the SOURCE only; a
     London admin passes that and lands somebody in Leeds. */
  const d = decide({ caller: locationAdmin('site-london') });
  is('P4 a London admin cannot move a Londoner into Leeds', d.reason, 'destination-outside-scope');
  is('P4 with 403', d.status, 403);
  ok(
    'P4 and the refusal names the way round rather than the column',
    /Ask the account owner/.test(d.message) && !/site_uuid/.test(d.message),
  );
}

{
  /* The other end, which the live helper already gets right — asserted here so
     a future change cannot quietly drop it. */
  const d = decide({ caller: locationAdmin('site-leeds'), destination: P_LEEDS });
  is('P4 a Leeds admin cannot move somebody who is in London', d.reason, 'source-outside-scope');
}

{
  const d = decide({ caller: groupAdmin });
  is('P4 a group admin never moves a person between offices', d.reason, 'group-admin-identity');
  ok(
    'P4 and is told what they CAN do',
    /duty, skills and group membership/.test(d.message),
  );
  /* CONTROL: the same person, same destination, a location admin holding both
     ends — allowed. So the refusal is about the level, not about the fixture. */
  ok('P4 CONTROL the same move by a location admin holding both ends is allowed', decide({ caller: locationAdmin('site-london', 'site-leeds') }).ok);
}

{
  /* Both office lists are read, under either name. */
  is('P4 location_uuids is read', scopeLocations({ location_uuids: ['a', 'b'] }), ['a', 'b']);
  is('P4 site_uuids is read under the picker name', scopeLocations({ site_uuids: ['c'] }), ['c']);
  is(
    'P4 location_uuids wins when both are sent',
    scopeLocations({ location_uuids: ['a'], site_uuids: ['z'] }),
    ['a'],
  );
  is('P4 blanks and duplicates are dropped', scopeLocations({ location_uuids: ['a', '', 'a', '  '] }), ['a']);
  ok(
    'P4 a manager scoped by the picker name alone still works',
    decide({
      caller: { uuid: 'm', company_uuid: CO, systemRole: 'MANAGER', scope: { level: 'location', site_uuids: ['site-london', 'site-leeds'] } },
    }).ok,
  );
}

/* ------------------------------------------------- P5. MISSING PERMISSION */

{
  /* An unreadable scope is a refusal, not a default to company-wide. This is
     the difference between failing closed and failing open, so it is asserted
     for every spelling of "unreadable". */
  const noScope = { uuid: 'm', company_uuid: CO, systemRole: 'MANAGER' };
  is('P5 a manager with no scope at all is refused', decide({ caller: noScope }).reason, 'scope-unknown');
  is('P5 a null scope is refused', decide({ caller: { ...noScope, scope: null } }).reason, 'scope-unknown');
  is(
    'P5 a scope at a level nobody recognises is refused',
    decide({ caller: { ...noScope, scope: { level: 'galaxy' } } }).reason,
    'scope-unknown',
  );
  is(
    'P5 a location scope covering nowhere is refused',
    decide({ caller: { ...noScope, scope: { level: 'location', location_uuids: [] } } }).reason,
    'scope-covers-nobody',
  );
  /* CONTROL: the same manager, one office in the list at each end — allowed. */
  ok('P5 CONTROL the same manager with both offices in scope is allowed', decide({ caller: locationAdmin('site-london', 'site-leeds') }).ok);
}

{
  /* A location admin cannot move somebody who has no office, because "probably
     mine" is how an admin edits a stranger. */
  const d = decide({
    caller: locationAdmin('site-london', 'site-leeds'),
    person: { ...SAM_P, site_uuid: '' },
    expected: { site_uuid: '', updated_at: SAM_P.updated_at },
  });
  is('P5 a person with no office is out of a location admin reach', d.reason, 'person-has-no-office');
  /* CONTROL: the OWNER can move the same office-less person, because the owner
     is never scoped. So the refusal is about scope, not about the blank. */
  ok(
    'P5 CONTROL the owner can move the same office-less person',
    decide({ person: { ...SAM_P, site_uuid: '' }, expected: { site_uuid: '', updated_at: SAM_P.updated_at } }).ok,
  );
}

/* ------------------------------------------- P6. STALE / CONCURRENT SAVE */

{
  const d = decide({ expected: { site_uuid: 'site-leeds', updated_at: SAM_P.updated_at } });
  is('P6 a screen that loaded a different office is refused', d.reason, 'stale-record');
  is('P6 as a conflict', d.status, 409);
  ok('P6 and told to look again', /look at where they are now/.test(d.message));
}

{
  const d = decide({ expected: { site_uuid: 'site-london', updated_at: '2026-09-19T00:00:00Z' } });
  is('P6 a screen that loaded an older version is refused', d.reason, 'stale-record');
}

{
  is('P6 a request carrying no precondition at all is refused', decide({ expected: null }).reason, 'stale-record');
  is('P6 an empty precondition is refused', decide({ expected: {} }).reason, 'stale-record');
  /* Either half on its own is enough — a screen that only has one still works. */
  ok('P6 the office alone is an acceptable precondition', decide({ expected: { site_uuid: 'site-london' } }).ok);
  ok('P6 the timestamp alone is an acceptable precondition', decide({ expected: { updated_at: SAM_P.updated_at } }).ok);
}

{
  /* A screen that loaded somebody with no office says so explicitly. Without
     this the owner could never place them: blank is refused as "no precondition". */
  const officeless = { ...SAM_P, site_uuid: '' };
  ok('P6 "they had no office" is an acceptable precondition', decide({ person: officeless, expected: { no_office: true } }).ok);
  is(
    'P6 "they had no office" is refused once somebody gave them one',
    decide({ expected: { no_office: true } }).reason,
    'stale-record',
  );
  is(
    'P6 "no office" never overrides a named office that is out of date',
    decide({ person: officeless, expected: { no_office: true, site_uuid: 'site-leeds' } }).reason,
    'stale-record',
  );
}

{
  /* A stale request that ALSO has no permission hears about the permission,
     not the staleness: otherwise the admin refreshes and only then finds out
     they were never allowed. */
  const d = decide({ caller: locationAdmin('site-london'), expected: { site_uuid: 'site-leeds' } });
  is('P6 a refusal names the permission before the staleness', d.reason, 'destination-outside-scope');
}

{
  /* Opting out is possible but must be explicit, and is asserted so it cannot
     become the default by accident. */
  ok('P6 a caller may opt out of the freshness check only on purpose', decide({ expected: null, requirePrecondition: false }).ok);
}

/* --------------------------------------------------- P7. EMPTY / DEFAULT */

{
  is('P7 no person chosen', decide({ person: {} }).reason, 'no-person');
  is('P7 and that is the caller getting it wrong, not a refusal', decide({ person: {} }).status, 422);
  is('P7 no destination chosen', decide({ destination: null }).reason, 'no-destination');
  is('P7 a destination with a blank uuid is the same as none', decide({ destination: { uuid: '   ', company_uuid: CO } }).reason, 'no-destination');
}

{
  /* Every refusal has a sentence, and no sentence leaks a column name at the
     reader. The loop is over the whole message table, so a reason added later
     without a sentence fails here. */
  const reasons = Object.keys(TRANSFER_DENY_MESSAGES);
  ok('P7 there are refusal sentences at all', reasons.length >= 15);
  ok('P7 every refusal has a sentence longer than a label', reasons.every((r) => TRANSFER_DENY_MESSAGES[r].length > 20));
  ok(
    'P7 and none of them says a column name',
    !reasons.some((r) => /site_uuid|did_numbers|sip_devices|user_uuid|company_uuid/.test(TRANSFER_DENY_MESSAGES[r])),
  );
  /* CONTROL for that zero: the same regex DOES fire on a sentence that leaks. */
  ok('P7 CONTROL the leak check fires on a sentence that leaks', /site_uuid/.test('their site_uuid is wrong'));
}

/* ------------------------------------------- P8. FAILURE AND RECOVERY */

{
  is('P8 the person is written last', TRANSFER_STAGE_ORDER, ['numbers', 'devices', 'person', 'audit']);
  ok('P8 a failure on the first stage changed nothing', !describeTransferFailure('numbers').changed);
  ok('P8 and can simply be tried again', describeTransferFailure('numbers').retryable);
}

{
  ['devices', 'person'].forEach((stage) => {
    const r = describeTransferFailure(stage);
    ok(`P8 a failure at ${stage} leaves the person where they were`, !r.personMoved);
    ok(`P8 a failure at ${stage} can be finished by repeating`, r.retryable);
    ok(`P8 a failure at ${stage} says so plainly`, /still at their old office/.test(r.message));
  });
  /* CONTROL: a failure AFTER the person moved does NOT claim they are still at
     the old office, so the loop above is reading the stage rather than always
     saying the same thing. */
  ok('P8 CONTROL a log failure does not claim the move did not happen', describeTransferFailure('audit').personMoved);
  ok('P8 and it is not retryable, because the move is already done', !describeTransferFailure('audit').retryable);
  ok('P8 but the admin is told the log is missing', /activity log/.test(describeTransferFailure('audit').message));
}

{
  const done = describeTransferFailure(null);
  ok('P8 a clean run reports the move done', done.personMoved && done.changed && !done.retryable);
}

/* ------------------------------------------------- P9. AUDIT EVIDENCE */

{
  const ctx = base({ to: P_LEEDS, from: P_LONDON, person: SAM_P });
  const entry = buildTransferAudit(ctx, OWNER, decide(), []);
  is('P9 the action is named once and stably', entry.action, 'person.office.transfer');
  is('P9 the actor is recorded', entry.actor_uuid, 'user-owner');
  is('P9 where they came FROM is recorded, not only where they went', entry.from_site_uuid, 'site-london');
  is('P9 and where they went', entry.to_site_uuid, 'site-leeds');
  is('P9 the number that travelled is named', entry.numbers_moved, ['+442071234567']);
  is('P9 nothing was released', entry.numbers_released, []);
  is('P9 history is recorded as left behind, rather than left out', entry.history_left_at, 'site-london');
  ok('P9 the plan the admin was shown is quoted by code', entry.plan_codes.includes('number-moves'));
  ok(
    'P9 and the codes are codes, not prose',
    entry.plan_codes.every((c) => /^[a-z-]+$/.test(c)),
  );
}

{
  /* A cross-border move records the release. This is the audit case that
     matters most: a number came off somebody's account. */
  const ctx = base({ to: P_AUSTIN, from: P_LONDON, person: SAM_P });
  const d = decide({ destination: P_AUSTIN });
  const entry = buildTransferAudit(ctx, OWNER, d, []);
  is('P9 a released number is named in the record', entry.numbers_released, ['+442071234567']);
  is('P9 and nothing is recorded as having moved', entry.numbers_moved, []);
}

{
  ok('P9 a refused decision writes no audit row', buildTransferAudit(base(), OWNER, decide({ caller: groupAdmin })) === null);
}

/* ------------------------------ THE REQUEST BODY: what it must NOT carry */

{
  const req = buildTransferRequest(base({ to: P_LEEDS, person: SAM_P }), decide(), FRESH, []);
  is(
    'the request carries the office, the preconditions and nothing else',
    Object.keys(req).sort(),
    ['expected_site_uuid', 'expected_updated_at', 'move_device_uuids', 'numbers_follow', 'site_uuid', 'user_uuid'],
  );
  /* The five that exist only to prove a transfer does not delete someone
     else's data. `/api/user/update` replaces the whole record and this
     codebase has already erased a greeting that way; a transfer that never
     holds the settings blob cannot destroy a voicemail PIN with it. */
  PERSON_SETTINGS_KEYS.forEach((key) => {
    ok(`a transfer request does not carry settings.${key}`, !(key in req));
  });
  ['settings', 'profile', 'greetings', 'call_forwarding'].forEach((key) => {
    ok(`a transfer request does not carry ${key}`, !(key in req));
  });
  ok(
    'and the whole body, serialised, mentions none of them',
    !/voicemail_pin|greetings|call_forwarding|"profile"/.test(JSON.stringify(req)),
  );
  /* CONTROL for that zero: the same regex fires on a body that DOES carry one,
     so the assertion above is proving absence rather than passing vacuously. */
  ok(
    'CONTROL the leak check fires on a body that does carry the PIN',
    /voicemail_pin/.test(JSON.stringify({ ...req, settings: { voicemail_pin: '1234' } })),
  );
}

{
  is('the request repeats the freshness token it was built from', buildTransferRequest(base({ to: P_LEEDS, person: SAM_P }), decide(), FRESH).expected_site_uuid, 'site-london');
  ok('a refused decision produces no request at all', buildTransferRequest(base(), decide({ caller: groupAdmin }), FRESH) === null);
  const abroad = buildTransferRequest(base({ to: P_AUSTIN, person: SAM_P }), decide({ destination: P_AUSTIN }), FRESH);
  ok('a cross-border request says the number does NOT follow', abroad.numbers_follow === false);
  const home = buildTransferRequest(base({ to: P_LEEDS, person: SAM_P }), decide(), FRESH);
  ok('CONTROL a same-country request says it does', home.numbers_follow === true);
}


/* ------------------- P10. THE MONEY: a number taken off the account */

const WITH_NUMBER = [{ did_number: '+442071234567', site_uuid: 'site-london', country: 'GB', kind: 'local' }];

{
  /* Lane M's plan already says the number comes off them when the destination
     is in another country. Lane P adds only that the admin has to say so out
     loud, for the same reason lane M refused to BUY one silently. */
  const d = decide({ destination: P_AUSTIN, source: P_LONDON, numbers: WITH_NUMBER });
  is('P10 a cross-border move is held until the release is confirmed', d.reason, 'release-not-confirmed');
  is('P10 as a conflict, not a permission problem', d.status, 409);
  ok('P10 and the sentence says what it costs them', /takes their number off them/.test(d.message));

  const confirmed = decide({
    destination: P_AUSTIN,
    source: P_LONDON,
    numbers: WITH_NUMBER,
    confirmReleaseNumbers: true,
  });
  ok('P10 CONTROL and goes ahead once they confirm', confirmed.ok);
}

{
  /* The rule is about the NUMBER, not about the border. Somebody with no
     number crosses one without being asked anything. */
  ok(
    'P10 a person with no number crosses a border unasked',
    decide({ destination: P_AUSTIN, source: P_LONDON, numbers: [] }).ok,
  );
  /* CONTROL: the same border, the same offices, one number — held. So the
     line above is reading the number rather than always allowing. */
  is(
    'P10 CONTROL the same move with a number is held',
    decide({ destination: P_AUSTIN, source: P_LONDON, numbers: WITH_NUMBER }).reason,
    'release-not-confirmed',
  );
}

{
  /* Two offices in the same country never trigger it, confirmed or not. */
  ok(
    'P10 a move inside one country is never held for a release',
    decide({ destination: P_LEEDS, source: P_LONDON, numbers: WITH_NUMBER }).ok,
  );
  /* An office with no country recorded is treated as the SAME country, so
     missing reference data cannot cost somebody a working number. */
  ok(
    'P10 an office with no country recorded does not count as abroad',
    decide({
      destination: { uuid: 'site-x', name: 'Somewhere', company_uuid: CO },
      source: P_LONDON,
      numbers: WITH_NUMBER,
    }).ok,
  );
}

{
  /* And the request body says so, once, in the place that is auditable. */
  const abroadReq = buildTransferRequest(
    base({ to: P_AUSTIN, from: P_LONDON, person: SAM_P }),
    decide({ destination: P_AUSTIN, source: P_LONDON, numbers: WITH_NUMBER, confirmReleaseNumbers: true }),
    FRESH,
  );
  is('P10 the request carries the confirmation', abroadReq.confirm_release_numbers, true);
  const homeReq = buildTransferRequest(base({ to: P_LEEDS, person: SAM_P }), decide(), FRESH);
  ok('P10 CONTROL and a same-country request does not carry it at all', !('confirm_release_numbers' in homeReq));
}

/* =============================================================================
 * LANE P, PART TWO — the preview, the idempotency key, and the rollback that
 * fails. The owner's eight requirements, one block each where they are testable
 * in a pure module.
 * ===========================================================================*/

const {
  previewTransfer,
  previewWrites,
  decideTransferIdempotency,
  reportTransferFailure,
  TRANSFER_HISTORY_NOTE,
} = require('./person-transfer.build.cjs');

const QUEUES = [
  { uuid: 'queue-london-sales', name: 'London Sales', site_uuid: 'site-london', kind: 'queue' },
  { uuid: 'queue-allco', name: 'Everyone', site_uuid: '', kind: 'queue' },
];
const DEVICES = [
  { uuid: 'dev-1', label: 'Sam desk phone', site_uuid: 'site-london' },
  { uuid: 'dev-2', label: 'Spare handset', site_uuid: 'site-london' },
];

const previewCtx = (over = {}) =>
  base({ person: SAM_P, from: P_LONDON, to: P_LEEDS, devices: DEVICES, memberships: QUEUES, ...over });

/* ---------------- R1. PREVIEW NAMES EVERY RESOURCE, NOT A COUNT ---------- */

{
  const p = previewTransfer(previewCtx(), ['dev-1']);
  const labels = p.rows.map((r) => r.label);
  ok('R1 the person is named', labels.includes('Sam Okoro'));
  ok('R1 the number is named, not counted', labels.includes('+442071234567'));
  ok('R1 the handset that is going is named', labels.includes('Sam desk phone'));
  ok('R1 the handset that is staying is named too', labels.includes('Spare handset'));
  ok('R1 the queue is named', labels.includes('London Sales'));
  ok('R1 and history appears as a row of its own', p.rows.some((r) => r.kind === 'history'));
  ok('R1 every row says what happens to it', p.rows.every((r) => r.action && r.note.length > 20));
  ok(
    'R1 and no row says a column name at the reader',
    !p.rows.some((r) => /site_uuid|did_numbers|sip_devices|user_uuid/.test(r.note)),
  );
}

{
  const p = previewTransfer(previewCtx(), ['dev-1']);
  is(
    'R1 the preview names the three tables the write touches',
    p.writes,
    ['users.site_uuid', 'did_numbers.site_uuid', 'sip_devices.site_uuid'],
  );
  ok('R1 and names what it deliberately leaves alone', p.untouched.length === 2);
  ok('R1 including call history', p.untouched.some((s) => /call_history/.test(s)));
  ok('R1 and queue membership in MongoDB', p.untouched.some((s) => /MongoDB/.test(s)));
}

{
  /* The preview and the write are built from the SAME context, so they cannot
     describe different things. previewWrites is exactly what the transaction
     has to cover. */
  const ctx = previewCtx();
  const p = previewTransfer(ctx, ['dev-1']);
  const w = buildTransferWrite(ctx, ['dev-1']);
  const previewedNumbers = previewWrites(p).filter((r) => r.kind === 'number').map((r) => r.label);
  is(
    'R1 the numbers previewed are the numbers written',
    previewedNumbers,
    w.number_site_updates.map((r) => r.did_number),
  );
  const previewedDevices = previewWrites(p).filter((r) => r.kind === 'device').map((r) => r.uuid);
  is(
    'R1 the handsets previewed are the handsets written',
    previewedDevices,
    w.device_site_updates.map((r) => r.uuid),
  );
  /* CONTROL: the handset NOT going is in the preview but NOT in the write. So
     the two assertions above are comparing something, not two empty lists. */
  ok('R1 CONTROL the handset staying behind is previewed', p.rows.some((r) => r.uuid === 'dev-2'));
  ok('R1 CONTROL and is not written', !w.device_site_updates.some((r) => r.uuid === 'dev-2'));
}

/* ---------------- R5. HISTORY STAYS, AND THE RECORD SAYS SO -------------- */

{
  const p = previewTransfer(previewCtx(), []);
  const history = p.rows.find((r) => r.kind === 'history');
  is('R5 history is not touched', history.action, 'not-touched');
  ok('R5 and the preview says which office it stays at', /London/.test(history.note));
}

{
  const entry = buildTransferAudit(previewCtx(), OWNER, decide(), ['dev-1'], 'req-0001');
  is('R5 the audit carries the history sentence verbatim', entry.history_note, TRANSFER_HISTORY_NOTE);
  ok(
    'R5 and the sentence tells a future reader the split is deliberate',
    /deliberately left unchanged/.test(entry.history_note) && /not an unfinished change/.test(entry.history_note),
  );
  ok('R5 it is in the record, not only in the documentation', 'history_note' in entry);
}

/* ------------------ R6. THE AUDIT RECORDS THE FIVE THINGS ---------------- */

{
  const entry = buildTransferAudit(previewCtx(), OWNER, decide(), ['dev-1'], 'req-0001');
  ok('R6 the actor', entry.actor_uuid === 'user-owner');
  ok('R6 the person', entry.target_uuid === 'user-sam');
  ok('R6 the old location', entry.from_site_uuid === 'site-london');
  ok('R6 the new location', entry.to_site_uuid === 'site-leeds');
  ok('R6 the affected numbers', entry.numbers_moved.length === 1);
  ok('R6 the affected devices', entry.devices_moved.length === 1 && entry.devices_moved[0] === 'dev-1');
  is('R6 and the request uuid it was done under', entry.transfer_request_uuid, 'req-0001');
}

{
  /* The event and the record carry IDENTIFIERS, never the payload. The
     person's settings blob holds voicemail_pin, and this platform writes
     world-readable request logs, so a record carrying the blob puts a PIN in
     one. */
  const entry = buildTransferAudit(previewCtx(), OWNER, decide(), ['dev-1'], 'req-0001');
  const serialised = JSON.stringify(entry);
  PERSON_SETTINGS_KEYS.forEach((key) => {
    ok(`R6 the audit record does not carry settings.${key}`, !serialised.includes(key));
  });
  ok('R6 nor the settings blob itself', !/"settings"/.test(serialised));
  /* CONTROL: the same check fires when a blob IS present, so the zeros above
     are proving absence rather than passing vacuously. */
  ok(
    'R6 CONTROL the check fires on a record that does carry a PIN',
    JSON.stringify({ ...entry, settings: { voicemail_pin: '1234' } }).includes('voicemail_pin'),
  );
}

/* --------- R7. IDEMPOTENCY IS ON THE UUID, NEVER ON THE STATE ----------- */

{
  is(
    'R7 a request with no uuid of its own is refused',
    decideTransferIdempotency({}).outcome,
    'no-key',
  );
  is('R7 and refused as a bad request, not a conflict', decideTransferIdempotency({}).status, 400);
}

{
  /* THE DISTINCTION THAT NEEDS THE UUID. Both of these have the person already
     sitting at the destination. Only the uuid tells them apart. */
  const retry = decideTransferIdempotency({
    transferRequestUuid: 'req-0001',
    priorSucceeded: true,
    personAtDestination: true,
  });
  const unrelated = decideTransferIdempotency({
    transferRequestUuid: 'req-0002',
    priorSucceeded: false,
    personAtDestination: true,
  });
  is('R7 a retry of a finished move is a success that did nothing', retry.outcome, 'already-done');
  is('R7 and answers 200, because the state the caller asked for holds', retry.status, 200);
  ok('R7 and says nothing was done twice', /Nothing was changed a second time/.test(retry.message));
  is('R7 an unrelated request about somebody already there is a no-op', unrelated.outcome, 'nothing-to-do');
  is('R7 and answers 422', unrelated.status, 422);
  ok(
    'R7 the two are told apart by the uuid alone, since the state is identical',
    retry.outcome !== unrelated.outcome,
  );
}

{
  /* And a retry is recognised even when the person is NOT at the destination —
     because the check never looks at the state. */
  is(
    'R7 a prior success wins even if the state disagrees',
    decideTransferIdempotency({ transferRequestUuid: 'req-0001', priorSucceeded: true, personAtDestination: false }).outcome,
    'already-done',
  );
  is(
    'R7 CONTROL and a fresh uuid on a person who is elsewhere proceeds',
    decideTransferIdempotency({ transferRequestUuid: 'req-0003', priorSucceeded: false, personAtDestination: false }).outcome,
    'proceed',
  );
}

/* ---------------- R8. THE FOUR CASES THE OWNER NAMED --------------------- */

{
  /* 8a. Same location — a no-op, and it is not an error the admin caused. */
  is('R8 same-location is refused as nothing to do', decide({ destination: P_LONDON }).reason, 'same-office');
  is(
    'R8 and through the idempotency path too',
    decideTransferIdempotency({ transferRequestUuid: 'req-9', personAtDestination: true }).outcome,
    'nothing-to-do',
  );
}

{
  /* 8b. Unauthorized destination. */
  is(
    'R8 an unauthorised destination is refused',
    decide({ caller: locationAdmin('site-london') }).reason,
    'destination-outside-scope',
  );
  /* CONTROL: authorise the destination as well and the same request is allowed. */
  ok('R8 CONTROL authorising both ends allows it', decide({ caller: locationAdmin('site-london', 'site-leeds') }).ok);
}

{
  /* 8c. Concurrent transfer. */
  is(
    'R8 a concurrent change is refused as stale',
    decide({ expected: { site_uuid: 'site-leeds', updated_at: SAM_P.updated_at } }).reason,
    'stale-record',
  );
  is('R8 as 409, so a client can tell it apart from a permission refusal', decide({ expected: { site_uuid: 'site-leeds' } }).status, 409);
}

{
  /* 8d. ROLLBACK FAILURE — the case that actually leaves data wrong. */
  const clean = reportTransferFailure('devices', { rollbackFailed: false, who: 'Sam Okoro' });
  const broken = reportTransferFailure('devices', { rollbackFailed: true, who: 'Sam Okoro' });

  ok('R8 an ordinary failure can be retried', clean.retryable);
  ok('R8 and does not need a human', !clean.needsHumanCheck);

  ok('R8 a failed rollback is NEVER reported as a success', broken.status === 500);
  ok('R8 it is never retryable', !broken.retryable);
  ok('R8 it demands a human', broken.needsHumanCheck);
  ok('R8 it names the person so somebody can go and look', /Sam Okoro/.test(broken.message));
  ok('R8 it says the rows may now disagree', /may now disagree/.test(broken.message));
  ok('R8 and it tells the admin NOT to try again', /Do not try again/.test(broken.message));
  /* CONTROL: the ordinary failure at the same stage says the opposite, so the
     assertions above are reading the flag rather than the stage. */
  ok('R8 CONTROL the same stage without a failed rollback says try again', /Try again/.test(clean.message));
}

{
  /* A failed rollback is loud whichever stage it happened at. The loop is the
     assertion; the control is the same stages with the flag off. */
  ['numbers', 'devices', 'person'].forEach((stage) => {
    const r = reportTransferFailure(stage, { rollbackFailed: true, who: 'Sam Okoro' });
    ok(`R8 a failed rollback at ${stage} needs a human`, r.needsHumanCheck && r.status === 500 && !r.retryable);
    ok(`R8 CONTROL the same stage rolled back cleanly does not`, !reportTransferFailure(stage, {}).needsHumanCheck);
  });
}

{
  /* A clean run is a 200 and asks for nothing. */
  const done = reportTransferFailure(null, {});
  ok('R8 a clean run is a success', done.status === 200 && !done.needsHumanCheck);
}

console.log(
  `person-transfer (lane P enforcement): ${passed - passedBeforeLaneP} passed, ${failed - failedBeforeLaneP} failed`,
);

console.log(`person-transfer: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
