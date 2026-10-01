/* Proves which actions a number's row offers, and what the row says about a
 * fax line.
 *
 * Two halves, and they pull in opposite directions on purpose.
 *
 *   A VOICE NUMBER must get exactly what it got before. The rules moved out of
 *   the table cell into a function; the old cell is written out again below as
 *   an oracle and the two are compared over every combination of row and
 *   permission. A refactor that changed one button for one kind of number
 *   fails here.
 *
 *   A FAX LINE must get something different: the two actions the API supports
 *   for it without side effects, none of the ones that would damage it, and a
 *   release warning that promises no way back.
 */

const {
  numberRowActions,
  faxLineDestination,
  releaseConfirmation,
  releaseFailure,
  canRename,
  holderName,
  isAssigned,
} = require('./number-row-actions.build.cjs');
const { canAssignToPerson, canEditLabel } = require('./number-labels.build.cjs');
const { routesTo, catchesUnanswered, numberExportRow, NUMBER_EXPORT_HEAD } = require('./number-export.build.cjs');

let passed = 0;
let failed = 0;
const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL  ${name}\n        expected ${b}\n        got      ${a}`);
  }
};

const routing = (type, value, name) =>
  JSON.stringify({ call_handling: { business_hours: { type, value, name } } });

const GRACE = { first_name: 'Grace', last_name: 'Hopper', email: 'grace@example.invalid', extension: '1002' };

/* The first real fax line, as the numbers list sent it. */
const faxLine = {
  uuid: 'did-fax',
  did_number: '+16146359495',
  did_name: 'Fax DID',
  is_fax_enabled: 1,
  type: 'P',
  did_type: 'L',
  features: ['fax'],
  forward_call_actions: null,
  owner_type: 'person',
  owner_uuid: 'user-1',
  user_uuid: 'user-1',
  monthly_cost: 0,
  User: GRACE,
};
const orphanFax = { ...faxLine, user_uuid: null, owner_type: null, owner_uuid: null, User: null };

const ALL = { assign_number: true, set_forwarding: true, update_forwarding: true, remove_forwarding: true, release: true };

/* ---- voice numbers: unchanged ------------------------------------------ */

/* The Action cell as it stood before the rules were moved, verbatim in logic
   and order (number-list/index.tsx at 8ea2aec0). */
const oracle = (data, may, isMain) => {
  const assign = !data.User && may.assign_number && canAssignToPerson(data).ok ? ['assign-number'] : [];
  const setForwarding = !data.forward_call_actions && !data.User
    ? [may.set_forwarding && 'set-forwarding', ...assign].filter(Boolean)
    : [];
  const updateForwarding = !data.User && data.forward_call_actions
    ? [may.update_forwarding && 'update-forwarding', may.remove_forwarding && 'remove-forwarding'].filter(Boolean)
    : [];
  const removeAssignment = data.User && may.assign_number ? ['swap-number', 'remove-assignment'] : [];
  const editLabel = canEditLabel(data).ok && may.update_forwarding ? ['edit-label'] : [];
  const makeMain = !isMain && may.set_forwarding ? ['make-main'] : [];
  const release = may.release ? ['release'] : [];
  return [...removeAssignment, ...setForwarding, ...updateForwarding, ...editLabel, ...makeMain, ...release];
};

const voiceRows = {
  spare: { uuid: 'v1', did_number: '+15551230001', did_type: 'L', forward_call_actions: null, User: null },
  'spare toll-free': { uuid: 'v2', did_number: '+18005550002', did_type: 'T', forward_call_actions: null, User: null },
  'rings a queue': { uuid: 'v3', did_number: '+15551230003', did_type: 'L', forward_call_actions: routing('QUEUE', 'q-1', 'Front desk'), User: null },
  'rings an extension': { uuid: 'v4', did_number: '+15551230004', did_type: 'L', forward_call_actions: routing('EXTENSION', '1002', 'Grace Hopper'), User: null },
  'a person\'s own, routed': { uuid: 'v5', did_number: '+15551230005', did_type: 'L', forward_call_actions: routing('EXTENSION', '1002', 'Grace Hopper'), User: GRACE, user_uuid: 'user-1' },
  'a person\'s own, routing removed': { uuid: 'v6', did_number: '+15551230006', did_type: 'L', forward_call_actions: null, User: GRACE, user_uuid: 'user-1' },
  'no record': { did_number: '+15551230007', did_type: 'L', forward_call_actions: routing('QUEUE', 'q-1', 'Front desk'), User: null },
  'an unreadable routing string': { uuid: 'v8', did_number: '+15551230008', did_type: 'L', forward_call_actions: '{not json', User: null },
};

const KEYS = Object.keys(ALL);
let compared = 0;
for (const [label, row] of Object.entries(voiceRows)) {
  for (let mask = 0; mask < 2 ** KEYS.length; mask += 1) {
    const may = Object.fromEntries(KEYS.map((key, bit) => [key, Boolean(mask & (1 << bit))]));
    for (const isMain of [false, true]) {
      compared += 1;
      const expected = oracle(row, may, isMain);
      const actual = numberRowActions(row, may, { isMainNumber: isMain });
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        is(`voice "${label}" with ${JSON.stringify(may)}${isMain ? ', main' : ''}`, actual, expected);
      } else passed += 1;
    }
  }
}
is('every voice row was compared under every permission set', compared, Object.keys(voiceRows).length * 32 * 2);

/* A few of them said out loud, so a reader can see the table without running it. */
is('a spare voice number: forward it, assign it, make it main, release it',
  numberRowActions(voiceRows.spare, ALL), ['set-forwarding', 'assign-number', 'make-main', 'release']);
is('a number that rings a queue: change or remove the forwarding, label it, make it main, release it',
  numberRowActions(voiceRows['rings a queue'], ALL), ['update-forwarding', 'remove-forwarding', 'edit-label', 'make-main', 'release']);
is('a person\'s own number: swap it or take it off them, label it, make it main, release it',
  numberRowActions(voiceRows["a person's own, routed"], ALL), ['swap-number', 'remove-assignment', 'edit-label', 'make-main', 'release']);
is('the main number is not offered "make main"',
  numberRowActions(voiceRows.spare, ALL, { isMainNumber: true }), ['set-forwarding', 'assign-number', 'release']);
is('no permissions, no actions', numberRowActions(voiceRows.spare, {}), []);
is('missing permissions are no permissions', numberRowActions(voiceRows.spare, undefined), []);

/* ---- a fax line -------------------------------------------------------- */

is('a fax line offers a label and a release', numberRowActions(faxLine, ALL), ['edit-label', 'release']);
is('the reported bug: with only the permissions a voice row needs, it had nothing',
  numberRowActions(faxLine, { set_forwarding: true, update_forwarding: true, remove_forwarding: true, release: true }),
  ['edit-label', 'release']);
is('an unassigned fax line offers the same two', numberRowActions(orphanFax, ALL), ['edit-label', 'release']);
is('being the main number changes nothing for it', numberRowActions(faxLine, ALL, { isMainNumber: true }), ['edit-label', 'release']);

/* What it must never be offered, under any permissions and in any state -
   including the state the old checkout leaves a fax line in, with an
   extension's call handling written onto it. */
const faxStates = {
  'as bought': faxLine,
  unassigned: orphanFax,
  'with call handling written onto it': { ...faxLine, forward_call_actions: routing('EXTENSION', '1002', 'Grace Hopper'), type: 'F' },
  'unassigned, with call handling': { ...orphanFax, forward_call_actions: routing('EXTENSION', '1002', 'Grace Hopper') },
};
const NEVER = ['assign-number', 'swap-number', 'remove-assignment', 'set-forwarding', 'update-forwarding', 'remove-forwarding', 'make-main'];
for (const [label, row] of Object.entries(faxStates)) {
  for (let mask = 0; mask < 2 ** KEYS.length; mask += 1) {
    const may = Object.fromEntries(KEYS.map((key, bit) => [key, Boolean(mask & (1 << bit))]));
    const actions = numberRowActions(row, may);
    const forbidden = actions.filter((action) => NEVER.includes(action));
    if (forbidden.length) is(`fax ${label} with ${JSON.stringify(may)} offers nothing that would damage it`, forbidden, []);
    else passed += 1;
    const expected = [...(may.update_forwarding ? ['edit-label'] : []), ...(may.release ? ['release'] : [])];
    if (JSON.stringify(actions) !== JSON.stringify(expected)) is(`fax ${label} with ${JSON.stringify(may)}`, actions, expected);
    else passed += 1;
  }
}

is('release needs the release permission', numberRowActions(faxLine, { update_forwarding: true }), ['edit-label']);
is('the label needs the permission that guards the write', numberRowActions(faxLine, { release: true }), ['release']);
is('a fax line with no record cannot be labelled', numberRowActions({ ...faxLine, uuid: undefined }, ALL), ['release']);

/* Naming it: its own column, never the call-handling record. */
is('a fax line can be renamed although it has no call handling', canRename(faxLine).ok, true);
is('which the older rule would refuse', canEditLabel(faxLine).ok, false);
is('a voice number keeps the older rule: no call handling, no label', canRename(voiceRows.spare).ok, false);
is('and can be labelled once it has some', canRename(voiceRows['rings a queue']).ok, true);

/* ---- what the row says -------------------------------------------------- */

is('the holder is named', holderName(faxLine), 'Grace Hopper');
is('an unassigned line has no holder', holderName(orphanFax), '');
is('a first name alone is enough', holderName({ User: { first_name: 'Grace' } }), 'Grace');
is('held by the join', isAssigned(faxLine), true);
is('held by the column when the join is missing', isAssigned({ user_uuid: 'user-1', User: null }), true);
is('held by nobody', isAssigned(orphanFax), false);

is('Forwarded to says where its faxes go', faxLineDestination(faxLine),
  { text: "Faxes go to Grace Hopper's Inbox", assigned: true });
is('and says so even when the name did not come with the row', faxLineDestination({ ...faxLine, User: null }),
  { text: "Faxes go to its owner's Inbox", assigned: true });
is('an unassigned line says it is nobody\'s', faxLineDestination(orphanFax),
  { text: 'Not assigned to anyone, so its faxes reach no Inbox', assigned: false });
for (const row of [faxLine, orphanFax]) {
  is('never a dash', faxLineDestination(row).text.includes('--'), false);
}

/* ---- releasing ---------------------------------------------------------- */

const faxRelease = releaseConfirmation(faxLine);
const has = (text, needle) => text.toLowerCase().includes(needle.toLowerCase());
is('a fax line is released as it stands, although somebody holds it', faxRelease.blocked, false);
is('the dialog names the number', has(faxRelease.text, '+16146359495'), true);
is('says it goes back to the carrier', has(faxRelease.text, 'gives the fax number back to the carrier'), true);
is('says it cannot be undone', has(faxRelease.text, 'cannot be undone'), true);
is('says it cannot be recovered', has(faxRelease.text, 'cannot be recovered'), true);
is('says who loses their fax line', has(faxRelease.text, 'Grace Hopper will no longer be able to send or receive faxes on it'), true);
/* A voice number is kept for 30 days and can be brought back. Nothing of the
   kind is promised for a fax line. */
is('promises no 30 days', has(faxRelease.text, '30 days'), false);
is('and no Released tab', has(faxRelease.text, 'Released tab'), false);
is('an unassigned line says nobody loses it', has(releaseConfirmation(orphanFax).text, 'Nobody is assigned to it'), true);
is('and is not blocked either', releaseConfirmation(orphanFax).blocked, false);
is('a fax line with call handling on it is still not blocked',
  releaseConfirmation(faxStates['with call handling written onto it']).blocked, false);

const voiceRelease = releaseConfirmation(voiceRows.spare);
is('a spare voice number can be released', voiceRelease.blocked, false);
is('and keeps its 30 days', has(voiceRelease.text, 'kept for 30 days'), true);
is('a routed voice number must be unrouted first', releaseConfirmation(voiceRows['rings a queue']).blocked, true);
is('an assigned one must be unassigned first', releaseConfirmation(voiceRows["a person's own, routing removed"]).blocked, true);
is('and is told so', has(releaseConfirmation(voiceRows['rings a queue']).text, 'remove the assignment or forwarding'), true);

/* A failed release must never read as a release. */
const failure = releaseFailure(faxLine, 'HTTP 404: Not Found');
is('a failed fax release says it was NOT released', has(failure, 'was NOT released'), true);
is('says the number is still on the account', has(failure, 'still on your account'), true);
is('and adds what the server said, after', failure.endsWith('(HTTP 404: Not Found)'), true);
is('with no server message it still says it', has(releaseFailure(faxLine), 'was NOT released'), true);
is('a voice number keeps the server\'s own message', releaseFailure(voiceRows.spare, 'Carrier refused.'), 'Carrier refused.');
is('or the standing sentence when there is none', has(releaseFailure(voiceRows.spare), 'has NOT been given back'), true);

/* ---- the export, which is the same list as a file ----------------------- */

is('the export does not say a fax line drops calls', routesTo(faxLine), "Fax — Grace Hopper's Inbox");
is('an unassigned fax line says so', routesTo(orphanFax), 'Fax — not assigned to anyone');
is('unanswered calls are not a question for a fax line', catchesUnanswered(faxLine), 'Not applicable — fax line');
is('a voice number with no routing still says its calls are dropped', routesTo(voiceRows.spare), 'Nowhere — calls are dropped');
is('and is still scored', catchesUnanswered(voiceRows.spare), 'No — no call handling');
const exported = Object.fromEntries(NUMBER_EXPORT_HEAD.map((head, i) => [head, numberExportRow(faxLine)[i]]));
is('the exported row: type', exported.Type, 'Fax');
is('the exported row: who it belongs to', exported['Belongs to'], 'Grace Hopper');
is('the exported row: where it goes', exported['Routes to'], "Fax — Grace Hopper's Inbox");

console.log(`\nnumber-row-actions: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
