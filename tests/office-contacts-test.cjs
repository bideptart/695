/* Lane V — per-office billing contact and emergency address.
 *
 * Every uuid below is a REAL row read from `mycountrymobile_db.sites` on the
 * backend host 104.131.68.96 (hostname `Unified-Backend`) on 29 Sep 2026, not
 * an invented one. Two of them belong to DIFFERENT companies on purpose: the
 * whole point of the wrong-company category is that `sites.uuid` is a primary
 * key shared by all 84 tenants on that one box, so an office uuid on its own
 * proves nothing about who owns it.
 *
 *   59cfc526-7758-4b26-9735-ffa9ea8955a4  company 828a44f5-…  "Capanicus"
 *   8b30708e-8856-4895-a502-de7c1d9577fb  company d1718d40-…  "TestersCompany"
 *
 * Nine categories are covered and each is named in its test titles:
 *   allowed · denied · wrong company · wrong office · missing permission ·
 *   stale/concurrent save · empty/default · failure and recovery · audit evidence
 */

const {
  OFFICE_CONTACTS_SECTION,
  EMERGENCY_COPY,
  BILLING_COPY,
  emergencyStatusLine,
  looksLikePoBox,
  normalisePhone,
  parseBlob,
  emptyOfficeContacts,
  readOfficeContacts,
  readAllOfficeContacts,
  normaliseBillingContact,
  normaliseEmergencyAddress,
  mergeOfficeContacts,
  forgetOfficeContacts,
  decideOfficeContactsSave,
  classifySaveFailure,
  officeSteps,
  walkableSteps,
} = require('./office-contacts.build.cjs');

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

/* ------------------------------------------------------- real shapes */

const CAPANICUS = {
  uuid: '59cfc526-7758-4b26-9735-ffa9ea8955a4',
  company_uuid: '828a44f5-1ac8-4181-bc3f-6444f4a15ef7',
  name: 'Capanicus',
};
const TESTERS = {
  uuid: '8b30708e-8856-4895-a502-de7c1d9577fb',
  company_uuid: 'd1718d40-d53f-40c9-b0a1-dc4e8c220ea8',
  name: 'TestersCompany',
};

const ADMIN = {
  user_uuid: '6a0e2f18-1d4c-4a2f-9a76-3f0f2b7c5e91',
  company_uuid: CAPANICUS.company_uuid,
  name: 'Priya Raman',
  can_view: true,
  can_edit: true,
};
const VIEWER = { ...ADMIN, can_edit: false };

const NOW = '2026-09-29T05:40:00.000Z';
const STAMP = { at: NOW, by: ADMIN.user_uuid, by_name: ADMIN.name };

const GOOD_BILLING = {
  use_company_billing: false,
  full_name: 'Arun Mehta',
  email: 'Arun.Mehta@Example.COM',
  phone: '+91 (22) 4000 1234',
  job_title: 'Finance Manager',
  purchase_order_ref: 'PO-2026-0041',
};

const GOOD_EMERGENCY = {
  address_line_1: '12 Turner Road',
  address_line_2: 'Floor 3',
  city: 'Mumbai',
  state: 'MH',
  postal_code: '400050',
  country: 'in',
  callback_number: '+91 22 4000 1200',
};

const base = (over) => ({
  actor: ADMIN,
  office: CAPANICUS,
  offices: [CAPANICUS],
  blob: {},
  now: NOW,
  ...over,
});

/* =================================================== 1. ALLOWED */

{
  const d = decideOfficeContactsSave(
    base({ billing: GOOD_BILLING, emergency: GOOD_EMERGENCY, acknowledged: true }),
  );
  ok('allowed: a complete save is permitted', d.allowed === true && d.refusal === null);
  is('allowed: only the office_contacts section is touched', d.only, [OFFICE_CONTACTS_SECTION]);

  const stored = readOfficeContacts(d.settings, CAPANICUS.uuid);
  is('allowed: email is lower-cased on the way in', stored.billing_contact.email, 'arun.mehta@example.com');
  is('allowed: phone separators are stripped, not refused', stored.billing_contact.phone, '+912240001234');
  is('allowed: country is upper-cased to an ISO code', stored.emergency_address.country, 'IN');
  is('allowed: callback number is normalised', stored.emergency_address.callback_number, '+912240001200');

  /* The single most important assertion in this file. */
  is('allowed: routed is FALSE on a stored emergency address', stored.emergency_address.routed, false);
  is(
    'allowed: the acknowledgement is recorded with the address',
    stored.emergency_address.acknowledged_not_routed,
    true,
  );
  is(
    'allowed: the status line never claims the address routes',
    emergencyStatusLine(stored.emergency_address),
    'Stored for reference. Not registered for emergency calls.',
  );
  ok(
    'allowed: the copy states plainly that responders are NOT sent here',
    /do NOT register it|will NOT send responders/.test(EMERGENCY_COPY.whatItDoes),
  );
  ok(
    'allowed: the billing copy denies that it splits the bill',
    /does not split the bill/.test(BILLING_COPY.whatItDoes),
  );

  /* Saving only one part leaves the other untouched. */
  const second = decideOfficeContactsSave(
    base({ blob: d.settings, billing: { use_company_billing: true } }),
  );
  const after = readOfficeContacts(second.settings, CAPANICUS.uuid);
  is('allowed: saving billing alone keeps the emergency address', after.emergency_address.address_line_1, '12 Turner Road');
  is('allowed: "use the company contact" clears the office fields', after.billing_contact.full_name, '');
  is('allowed: "use the company contact" is stored as a choice', after.billing_contact.use_company_billing, true);
}

/* =================================================== 2. DENIED */

{
  const noTick = decideOfficeContactsSave(
    base({ emergency: GOOD_EMERGENCY, acknowledged: false }),
  );
  ok('denied: an unacknowledged emergency address is refused', noTick.allowed === false);
  is('denied: the refusal names the acknowledgement', noTick.refusal.code, 'NOT_ACKNOWLEDGED');
  is('denied: nothing is written', noTick.settings, null);

  /* The acknowledgement is checked BEFORE field validation, so an admin who has
     not been told the address does not route is not sent to fix a postcode. */
  const noTickAndBadPostcode = decideOfficeContactsSave(
    base({ emergency: { ...GOOD_EMERGENCY, postal_code: '' }, acknowledged: false }),
  );
  is(
    'denied: acknowledgement outranks field errors',
    noTickAndBadPostcode.refusal.code,
    'NOT_ACKNOWLEDGED',
  );

  const poBox = decideOfficeContactsSave(
    base({
      emergency: { ...GOOD_EMERGENCY, address_line_1: 'P.O. Box 118' },
      acknowledged: true,
    }),
  );
  is('denied: a PO box cannot be an emergency address', poBox.refusal.code, 'INVALID');
  ok(
    'denied: the PO box message says why',
    /PO box cannot be an emergency address/.test(poBox.refusal.errors.address_line_1),
  );
  ok('denied: PO box detector catches the spellings', [
    'PO Box 4',
    'P.O. Box 4',
    'post office box 4',
    'PMB #12',
  ].every(looksLikePoBox));
  ok('denied: PO box detector does not fire on a street', !looksLikePoBox('12 Turner Road'));
  /* CONTROL of the same shape: a street name containing the letters p and o. */
  ok('denied: CONTROL — "Poplar Road" is not a PO box', !looksLikePoBox('4 Poplar Road'));

  const badEmail = decideOfficeContactsSave(
    base({ billing: { ...GOOD_BILLING, email: 'arun.mehta' } }),
  );
  is('denied: a malformed billing email is refused', badEmail.refusal.code, 'INVALID');
  ok('denied: the email field is named', !!badEmail.refusal.errors.email);

  const noName = decideOfficeContactsSave(
    base({ billing: { ...GOOD_BILLING, full_name: '   ' } }),
  );
  ok('denied: a whitespace-only name is refused', !!noName.refusal.errors.full_name);
}

/* =================================================== 3. WRONG COMPANY */

{
  /* The office exists and is real — it belongs to somebody else. */
  const d = decideOfficeContactsSave(
    base({ office: TESTERS, offices: [CAPANICUS, TESTERS], billing: GOOD_BILLING }),
  );
  ok('wrong company: refused even though the office is in the list', d.allowed === false);
  is('wrong company: the refusal code is WRONG_COMPANY', d.refusal.code, 'WRONG_COMPANY');
  is('wrong company: nothing is written', d.settings, null);

  /* The wording must not confirm that the other company's office exists. */
  const unknown = decideOfficeContactsSave(
    base({ office: { uuid: 'a2d94c60-0000-4000-8000-000000000000' }, billing: GOOD_BILLING }),
  );
  is(
    'wrong company: refusal reads the same as an office that does not exist',
    d.refusal.message,
    unknown.refusal.message,
  );

  /* A tampered office object whose own company_uuid is somebody else's is
     refused even when the list row looks fine. */
  const tampered = decideOfficeContactsSave(
    base({
      office: { ...CAPANICUS, company_uuid: TESTERS.company_uuid },
      billing: GOOD_BILLING,
    }),
  );
  is('wrong company: a tampered company_uuid is refused', tampered.refusal.code, 'WRONG_COMPANY');

  /* CONTROL of the same shape: the same call with the right company succeeds,
     so the refusals above are the scoping working and not the call failing. */
  const control = decideOfficeContactsSave(
    base({ offices: [CAPANICUS, TESTERS], billing: GOOD_BILLING }),
  );
  ok('wrong company: CONTROL — the owner of the office is allowed', control.allowed === true);
}

/* =================================================== 4. WRONG OFFICE */

{
  const d = decideOfficeContactsSave(
    base({ office: TESTERS, offices: [CAPANICUS], billing: GOOD_BILLING }),
  );
  is('wrong office: an office not in my list is refused', d.refusal.code, 'UNKNOWN_OFFICE');

  const none = decideOfficeContactsSave(base({ office: null, billing: GOOD_BILLING }));
  is('wrong office: no office chosen is its own refusal', none.refusal.code, 'NO_OFFICE_SELECTED');

  const blankUuid = decideOfficeContactsSave(
    base({ office: { uuid: '  ' }, billing: GOOD_BILLING }),
  );
  is('wrong office: a blank uuid is not treated as an office', blankUuid.refusal.code, 'NO_OFFICE_SELECTED');

  /* One office's contacts never reach another's. */
  const first = decideOfficeContactsSave(base({ billing: GOOD_BILLING }));
  const both = decideOfficeContactsSave({
    actor: { ...ADMIN, company_uuid: TESTERS.company_uuid },
    office: TESTERS,
    offices: [TESTERS],
    blob: first.settings,
    billing: { ...GOOD_BILLING, full_name: 'Sara Okafor', email: 'sara@example.com' },
    now: NOW,
  });
  const all = readAllOfficeContacts(both.settings);
  is('wrong office: office A keeps its own contact', all[CAPANICUS.uuid].billing_contact.full_name, 'Arun Mehta');
  is('wrong office: office B has its own contact', all[TESTERS.uuid].billing_contact.full_name, 'Sara Okafor');
  is('wrong office: exactly two offices are stored', Object.keys(all).length, 2);
}

/* =================================================== 5. MISSING PERMISSION */

{
  const d = decideOfficeContactsSave(base({ actor: VIEWER, billing: GOOD_BILLING }));
  is('missing permission: a read-only admin is refused', d.refusal.code, 'NO_PERMISSION');
  is('missing permission: nothing is written', d.settings, null);
  is('missing permission: no audit row is produced', d.audit, null);

  /* Permission is checked before the office is resolved, so a refusal cannot be
     used to find out which offices exist. */
  const unknownOffice = decideOfficeContactsSave(
    base({ actor: VIEWER, office: TESTERS, offices: [], billing: GOOD_BILLING }),
  );
  is(
    'missing permission: refusal comes before office resolution',
    unknownOffice.refusal.code,
    'NO_PERMISSION',
  );

  /* CONTROL of the same shape: flip only can_edit and the same call is allowed. */
  const control = decideOfficeContactsSave(base({ billing: GOOD_BILLING }));
  ok('missing permission: CONTROL — can_edit true is allowed', control.allowed === true);
}

/* =================================================== 6. STALE / CONCURRENT SAVE */

{
  const stale = decideOfficeContactsSave(
    base({ billing: GOOD_BILLING, loadedVersion: 4, serverVersion: 5 }),
  );
  is('stale save: a moved version is refused', stale.refusal.code, 'STALE_SAVE');
  ok('stale save: the message tells them to reload', /Reload and try again/.test(stale.refusal.message));
  is('stale save: nothing is written', stale.settings, null);

  const same = decideOfficeContactsSave(
    base({ billing: GOOD_BILLING, loadedVersion: 5, serverVersion: 5 }),
  );
  ok('stale save: CONTROL — an unmoved version is allowed', same.allowed === true);

  const unknownVersion = decideOfficeContactsSave(
    base({ billing: GOOD_BILLING, loadedVersion: null, serverVersion: 5 }),
  );
  ok(
    'stale save: a server that reports no version does not block the save',
    unknownVersion.allowed === true,
  );

  /* The server's own 409 says the same thing in the same words. */
  const conflict = classifySaveFailure({ response: { status: 409 } });
  is('stale save: a 409 is classified as stale', conflict.kind, 'stale');
  is('stale save: 409 and the local check give the same message', conflict.message, stale.refusal.message);
  is('stale save: a stale save must not be retried blind', conflict.retryable, false);
  is('stale save: a stale save forces a reload', conflict.mustReload, true);
}

/* =================================================== 7. EMPTY / DEFAULT */

{
  is('empty: an empty blob reads as an empty record', readOfficeContacts({}, CAPANICUS.uuid), emptyOfficeContacts());
  is('empty: a missing office reads as an empty record', readOfficeContacts({ office_contacts: {} }, CAPANICUS.uuid), emptyOfficeContacts());
  is('empty: null reads as an empty record', readOfficeContacts(null, CAPANICUS.uuid), emptyOfficeContacts());
  is('empty: a blank uuid reads as an empty record', readOfficeContacts({}, ''), emptyOfficeContacts());
  is('empty: unparseable JSON reads as empty, never throws', parseBlob('{not json'), {});
  is('empty: a JSON string blob is parsed', parseBlob('{"a":1}'), { a: 1 });
  is('empty: nothing stored reports nothing stored', emergencyStatusLine(null), 'No emergency address stored for this office.');

  /* An office with no contacts at all is a legitimate resting state. */
  const nothingAsked = decideOfficeContactsSave(base({}));
  ok('empty: a save with nothing to save is allowed and is a no-op', nothingAsked.allowed === true);
  is('empty: a no-op touches no section', nothingAsked.only, []);
  is('empty: a no-op produces no audit row', nothingAsked.audit, null);

  /* Other keys in the company blob survive untouched. */
  const withNeighbours = mergeOfficeContacts(
    { emergency_address: { address_line_1: 'company level' }, greetings: { a: 1 } },
    CAPANICUS.uuid,
    { billing_contact: normaliseBillingContact(GOOD_BILLING, STAMP).value },
  );
  is('empty: the company-level emergency address is not disturbed', withNeighbours.emergency_address.address_line_1, 'company level');
  is('empty: unrelated keys survive', withNeighbours.greetings, { a: 1 });

  const forgotten = forgetOfficeContacts(withNeighbours, CAPANICUS.uuid);
  is('empty: forgetting one office empties only that office', Object.keys(forgotten[OFFICE_CONTACTS_SECTION]).length, 0);
  is('empty: forgetting an office leaves the neighbours', forgotten.greetings, { a: 1 });

  /* A stored record whose `routed` was somehow written true reads back false.
     A blob is free-form text on the wire, so this is defended, not assumed. */
  const tampered = readOfficeContacts(
    { office_contacts: { [CAPANICUS.uuid]: { emergency_address: { routed: true, city: 'Mumbai' } } } },
    CAPANICUS.uuid,
  );
  is('empty: a stored routed:true is read back as false', tampered.emergency_address.routed, false);

  is('empty: phone normalisation of nothing is an empty string', normalisePhone(undefined), '');
}

/* =================================================== 8. FAILURE AND RECOVERY */

{
  const network = classifySaveFailure({ message: 'Network Error' });
  is('failure: no status is a network failure', network.kind, 'network');
  is('failure: a network failure may be retried', network.retryable, true);

  const denied = classifySaveFailure({ response: { status: 403 } });
  is('failure: a 403 is denied', denied.kind, 'denied');
  is('failure: denied is not retryable', denied.retryable, false);

  const absent = classifySaveFailure({ response: { status: 404 } });
  is('failure: a 404 means this server cannot store contacts', absent.kind, 'absent');
  ok(
    'failure: the absent message admits the office saved and the contacts did not',
    /office itself was saved; the contact details were not/.test(absent.message),
  );

  const server = classifySaveFailure({ response: { status: 500, data: { message: 'boom' } } });
  is('failure: a 500 is a server failure', server.kind, 'server');
  is('failure: the server’s own words are used when it gives them', server.message, 'boom');
  is('failure: a 500 may be retried', server.retryable, true);

  const serverNoWords = classifySaveFailure({ response: { status: 502 } });
  ok('failure: a silent 5xx still says something useful', serverNoWords.message.length > 0);

  /* Recovery: after a failure the draft is unchanged, so the same decision run
     again produces the same payload — nothing was consumed by the attempt. */
  const first = decideOfficeContactsSave(base({ billing: GOOD_BILLING }));
  const retry = decideOfficeContactsSave(base({ billing: GOOD_BILLING }));
  is('failure: retrying an unchanged draft produces the same payload', retry.settings, first.settings);
}

/* =================================================== 9. AUDIT EVIDENCE */

{
  const d = decideOfficeContactsSave(
    base({ billing: GOOD_BILLING, emergency: GOOD_EMERGENCY, acknowledged: true }),
  );
  const a = d.audit;
  ok('audit: an allowed save produces an audit row', !!a);
  is('audit: the action is named', a.action, 'office_contacts.save');
  is('audit: the office is named by uuid', a.site_uuid, CAPANICUS.uuid);
  is('audit: the office is named in words', a.site_name, 'Capanicus');
  is('audit: the company is recorded', a.company_uuid, ADMIN.company_uuid);
  is('audit: the person is recorded', a.actor_uuid, ADMIN.user_uuid);
  is('audit: the person is named', a.actor_name, 'Priya Raman');
  is('audit: the time is recorded', a.at, NOW);
  is('audit: both parts are listed', a.parts, ['billing_contact', 'emergency_address']);

  /* Field NAMES only. An audit row gets read by people who are not entitled to
     the contact's phone number, so no value may appear in it. */
  const asText = JSON.stringify(a);
  ok('audit: the contact email does not appear in the audit row', !asText.includes('arun.mehta@example.com'));
  ok('audit: the callback number does not appear in the audit row', !asText.includes('912240001200'));
  ok('audit: the street does not appear in the audit row', !asText.includes('Turner Road'));
  ok('audit: field names DO appear', a.fields_changed.includes('emergency_address.address_line_1'));
  ok('audit: the billing fields are named too', a.fields_changed.includes('billing_contact.email'));
  ok(
    'audit: the stamp fields are not reported as changes',
    !a.fields_changed.some((name) => /updated_at|updated_by|schema_version/.test(name)),
  );

  /* A second save that changes one field reports one field. */
  const second = decideOfficeContactsSave(
    base({ blob: d.settings, billing: { ...GOOD_BILLING, job_title: 'Head of Finance' } }),
  );
  is('audit: an unchanged re-save reports only what moved', second.audit.fields_changed, ['billing_contact.job_title']);

  /* Every stored record carries who wrote it, so the blob itself is evidence. */
  const stored = readOfficeContacts(d.settings, CAPANICUS.uuid);
  is('audit: the stored billing record carries its author', stored.billing_contact.updated_by, ADMIN.user_uuid);
  is('audit: the stored emergency record carries its author', stored.emergency_address.updated_by_name, 'Priya Raman');
  is('audit: the stored record carries its time', stored.emergency_address.updated_at, NOW);

  is('audit: the version the save was based on is recorded', d.audit.based_on_version, null);
  const versioned = decideOfficeContactsSave(
    base({ billing: GOOD_BILLING, loadedVersion: 7, serverVersion: 7 }),
  );
  is('audit: a known version is carried into the audit row', versioned.audit.based_on_version, 7);
}

/* ============================================== the step model itself */

{
  const full = walkableSteps(true);
  is('steps: four steps when the store is there', full.map((s) => s.id), [
    'details',
    'billing',
    'emergency',
    'review',
  ]);
  is('steps: they are numbered 1..4', full.map((s) => s.number), [1, 2, 3, 4]);

  const reduced = walkableSteps(false);
  is('steps: two steps when the store is missing', reduced.map((s) => s.id), ['details', 'review']);
  is('steps: and they renumber to 1..2, not 1 and 4', reduced.map((s) => s.number), [1, 2]);
  is('steps: the labels renumber with them', reduced.map((s) => s.label), ['Step 1', 'Step 2']);

  const declared = officeSteps(false);
  is('steps: the unavailable steps are still declared, not deleted', declared.length, 4);
  is('steps: and are marked unavailable', declared.filter((s) => !s.available).map((s) => s.id), [
    'billing',
    'emergency',
  ]);
  ok(
    'steps: the emergency step says what it does not do, on the step itself',
    /will NOT send responders/.test(declared[2].blurb),
  );
}

console.log(`office-contacts: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
