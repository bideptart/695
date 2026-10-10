/* Proves the two rules that keep a label from doing damage.
 *
 * The interesting cases here are the refusals. Saving a label is a write to the
 * same column the switch reads for routing, so the tests that matter most are
 * the ones proving a label write never invents a routing blob, never drops a
 * field out of one, and never moves a number out of its site.
 */

const {
  LABEL_MAX_LENGTH,
  parseActions,
  normaliseLabel,
  checkLabel,
  labelOf,
  numberTypeOf,
  isSmsCapable,
  lineOf,
  isRouted,
  canEditLabel,
  buildLabelPatch,
  groupByLine,
  numbersWithoutLine,
  matchesLineSearch,
  isFaxLine,
  withoutFaxLines,
  anyNumberCouldBeMain,
  needsCallHandling,
  recordedFeatures,
  featureName,
  hasRecordedCapability,
  canAssignToPerson,
} = require('./number-labels.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) {
    passed += 1;
  } else {
    failed += 1;
    console.log(`FAIL  ${name}\n        expected ${b}\n        got      ${a}`);
  }
};

/* A number that rings the Support department, with a site and a full routing
   object — the ordinary case, and the one a patch must preserve exactly. */
const supportActions = {
  condition: {
    operational_hours: { type: '24_hours', holidays: [] },
    recording: { automatic: { enabled: true } },
    caller_id: '',
  },
  call_handling: {
    business_hours: {
      type: 'DEPARTMENT',
      value: 'dept-1',
      name: 'Support',
      label: 'Support',
      missed_call_action: { type: 'VOICEMAIL', value: '1001', personal: true },
    },
  },
  media: { welcome: { enabled: true, value: 'g-1', label: 'Welcome' } },
  did_info: { did_name: 'Support main', site: 'site-1' },
};

const support = {
  uuid: 'did-1',
  did_number: '+441134960001',
  did_type: 'L',
  did_name: 'Main DID',
  site_uuid: 'site-1',
  features: ['voice_in', 'sms_in'],
  forward_call_actions: JSON.stringify(supportActions),
};

/* Same line, second number, never renamed — still carries its purchase name. */
const supportTollFree = {
  uuid: 'did-2',
  did_number: '+448000000002',
  did_type: 'T',
  did_name: 'Main DID',
  features: ['voice_in'],
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'DEPARTMENT', value: 'dept-1', name: 'Support' } },
  }),
};

/* Rings a person, so it belongs to nobody's line. */
const personal = {
  uuid: 'did-3',
  did_number: '+441134960003',
  did_type: 'L',
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'EXTENSION', value: '1001' } },
  }),
};

/* Bought and never pointed anywhere. The one that must be refused. */
const spare = { uuid: 'did-4', did_number: '+441134960004', did_type: 'L', did_name: 'Main DID' };

const faxLine = {
  uuid: 'did-5',
  did_number: '+441134960005',
  did_type: 'L',
  is_fax_enabled: true,
  forward_call_actions: JSON.stringify({
    call_handling: { business_hours: { type: 'IVR', value: 'ivr-9', label: 'Front desk' } },
  }),
};

/* ---- reading the stored blob ------------------------------------------ */

is('a JSON string parses', parseActions('{"a":1}'), { a: 1 });
is('an object is passed through', parseActions({ a: 1 }), { a: 1 });
is('nothing is nothing', parseActions(null), null);
is('an empty string is nothing', parseActions(''), null);
/* A single malformed row must not throw during render — it blanks one cell,
   not the table. */
is('broken JSON is nothing, not a throw', parseActions('{oh dear'), null);
is('a JSON array is not a settings object', parseActions('[1,2]'), [1, 2]);

/* ---- what a label looks like ------------------------------------------ */

is('outer space goes', normaliseLabel('  Accounting  '), 'Accounting');
is('inner runs collapse', normaliseLabel('Main   desk'), 'Main desk');
is('a newline is just a space', normaliseLabel('Main\ndesk'), 'Main desk');
is('a tab is just a space', normaliseLabel('Main\tdesk'), 'Main desk');
is('nothing at all reads as empty', normaliseLabel(undefined), '');
is('a number reads as its digits', normaliseLabel(42), '42');

is('an ordinary label is fine', checkLabel('Accounting voicemail'), { ok: true });
is('clearing a label is allowed', checkLabel(''), { ok: true });
is('spaces only is clearing it', checkLabel('   '), { ok: true });
is('exactly the cap fits', checkLabel('x'.repeat(LABEL_MAX_LENGTH)), { ok: true });
is('one over the cap does not', checkLabel('x'.repeat(LABEL_MAX_LENGTH + 1)).ok, false);
/* The column is VARCHAR(30) and the server rejects markup, so both are refused
   while typing rather than after saving. */
is('the cap is the column width', LABEL_MAX_LENGTH, 30);
is('markup is refused', checkLabel('<b>Sales</b>').ok, false);
is('a lone bracket is refused too', checkLabel('Sales > Support').ok, false);

/* ---- which label wins -------------------------------------------------- */

is('the editable one wins over the bought one', labelOf(support), 'Support main');
is('an unrenamed number keeps its bought name', labelOf(supportTollFree), 'Main DID');
is('no label anywhere reads as empty', labelOf(personal), '');
is('a missing row does not throw', labelOf(undefined), '');

/* ---- type and texting -------------------------------------------------- */

is('local', numberTypeOf(support), 'Local');
is('toll free', numberTypeOf(supportTollFree), 'Toll free');
/* Fax beats did_type: a fax line stored as L would otherwise read "Local". */
is('fax beats the type letter', numberTypeOf(faxLine), 'Fax');
is('lower case still reads', numberTypeOf({ did_type: 't' }), 'Toll free');
is('an unknown letter is not guessed at', numberTypeOf({ did_type: 'Z' }), '--');
is('no type at all', numberTypeOf({}), '--');

is('inbound texting counts', isSmsCapable(support), true);
is('voice only does not', isSmsCapable(supportTollFree), false);
is('no features at all', isSmsCapable(spare), false);
is('a malformed features field is not an array', isSmsCapable({ features: 'sms_in' }), false);

/* ---- which line a number belongs to ------------------------------------ */

is('a department is a line', lineOf(support), {
  key: 'DEPARTMENT:dept-1',
  type: 'DEPARTMENT',
  value: 'dept-1',
  name: 'Support',
});
is('an IVR is a line, named by its label', lineOf(faxLine)?.name, 'Front desk');
is('a person is not a line', lineOf(personal), null);
is('an unrouted number is not a line', lineOf(spare), null);
/* A line with no id is not a line — grouping on '' would collect unrelated
   numbers under one heading. */
is(
  'a department with no id is not a line',
  lineOf({ forward_call_actions: { call_handling: { business_hours: { type: 'DEPARTMENT' } } } }),
  null,
);
/* Business hours only. A number whose out-of-hours branch points at a queue
   belongs to whatever answers it during the day. */
is(
  'the closed-hours branch does not decide the line',
  lineOf({
    forward_call_actions: {
      call_handling: { business_hours: { type: 'EXTENSION', value: '1001' } },
      condition: { operational_hours: { closed_hour_action: { type: 'QUEUE', value: 'q-1' } } },
    },
  }),
  null,
);

is('a routed number is routed', isRouted(support), true);
is('an extension counts as routed', isRouted(personal), true);
is('a spare number is not', isRouted(spare), false);

/* ---- when a label may be written --------------------------------------- */

is('a routed number can be labelled', canEditLabel(support), { ok: true });
is('a personal number can be labelled', canEditLabel(personal).ok, true);
/* The rule that protects the money: labelling a spare number would give it a
   routing blob, and Release is blocked on exactly that field. */
is('a spare number cannot be labelled', canEditLabel(spare).ok, false);
is('and it says why', canEditLabel(spare).reason.includes('Point this number somewhere first'), true);
is('a row with no uuid cannot be labelled', canEditLabel({ forward_call_actions: '{}' }).ok, false);
is('nothing at all cannot be labelled', canEditLabel(null).ok, false);

/* ---- the patch --------------------------------------------------------- */

const patch = buildLabelPatch(support, '  Accounting  voicemail ');

is('the patch names the row', patch.uuid, 'did-1');
is('the label is stored normalised', patch.forward_call_actions.did_info.did_name, 'Accounting voicemail');
/* The site is lifted out of did_info into the site_uuid column by the handler,
   so omitting it would move the number out of its site while renaming it. */
is('the site is carried across', patch.forward_call_actions.did_info.site, 'site-1');
/* Every other field comes back byte-for-byte. Rebuilding this object through
   the forwarding form is what erases fields the form does not read. */
is('routing is untouched', patch.forward_call_actions.call_handling, supportActions.call_handling);
is('conditions are untouched', patch.forward_call_actions.condition, supportActions.condition);
is('media is untouched', patch.forward_call_actions.media, supportActions.media);
is(
  'the missed-call action survives',
  patch.forward_call_actions.call_handling.business_hours.missed_call_action.type,
  'VOICEMAIL',
);

is('clearing a label is a real patch', buildLabelPatch(support, '').forward_call_actions.did_info.did_name, '');

/* No stored site: the key is left out rather than sent empty, because an empty
   string would be written into site_uuid. */
const noSitePatch = buildLabelPatch(supportTollFree, 'Freephone');
is('no site means no site key', 'site' in noSitePatch.forward_call_actions.did_info, false);

/* Falls back to the column when the blob has no did_info yet. */
is(
  'the row site is used when the blob has none',
  buildLabelPatch({ ...supportTollFree, site_uuid: 'site-2' }, 'Freephone').forward_call_actions
    .did_info.site,
  'site-2',
);

/* The refusals hold even if a caller skips canEditLabel. */
is('a spare number gets no patch', buildLabelPatch(spare, 'Anything'), null);
is('an over-long label gets no patch', buildLabelPatch(support, 'x'.repeat(LABEL_MAX_LENGTH + 1)), null);
is('markup gets no patch', buildLabelPatch(support, '<script>'), null);
is('nothing at all gets no patch', buildLabelPatch(null, 'x'), null);

/* Patching twice must not nest or duplicate did_info. */
const rePatched = buildLabelPatch(
  { ...support, forward_call_actions: JSON.stringify(patch.forward_call_actions) },
  'Second thoughts',
);
is('re-labelling replaces, not nests', rePatched.forward_call_actions.did_info, {
  did_name: 'Second thoughts',
  site: 'site-1',
});

/* ---- lines and their numbers -------------------------------------------- */

const all = [support, personal, supportTollFree, spare, faxLine];
const groups = groupByLine(all);

is('two lines are found', groups.length, 2);
/* Busiest first, so the line an admin is most likely looking for is at the top. */
is('the busiest line leads', groups[0].line.name, 'Support');
is('both of its numbers are under it', groups[0].numbers.map((d) => d.uuid), ['did-1', 'did-2']);
/* Position, not a stored flag: the first number is the line's primary. */
is('the first number is the primary', groups[0].numbers[0].did_number, '+441134960001');
is('the other line has one', groups[1].numbers.length, 1);
is('nothing at all groups to nothing', groupByLine(null), []);
is('an empty list groups to nothing', groupByLine([]), []);

is(
  'numbers without a line are the rest',
  numbersWithoutLine(all).map((d) => d.uuid),
  ['did-3', 'did-4'],
);

is('an empty search matches every line', matchesLineSearch(groups[0], ''), true);
is('the line name matches', matchesLineSearch(groups[0], 'supp'), true);
is('case does not matter', matchesLineSearch(groups[0], 'SUPPORT'), true);
is('one of its numbers matches', matchesLineSearch(groups[0], '960001'), true);
is('a label nobody set does not match', matchesLineSearch(groups[0], 'accounting'), false);
is('a label on a number matches', matchesLineSearch(groups[0], 'Support main'), true);
is('an unrelated search does not', matchesLineSearch(groups[0], 'warehouse'), false);


/* ---- owner columns (14 Sep 2026) ---- */
{
  const withCols = { forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: 'QUEUE', value: 'q-blob', name: 'Sales' } } }), owner_type: 'queue', owner_uuid: 'q-col' };
  const l = lineOf(withCols);
  is('owner columns win over the blob for the identity', l && `${l.type}|${l.value}|${l.key}`, 'QUEUE|q-col|QUEUE:q-col');
  is('the blob still supplies the name', l && l.name, 'Sales');
  is('a person-owned number is not a line even with a queue blob', lineOf({ ...withCols, owner_type: 'person', owner_uuid: 'u1' }), null);
  is('no columns falls back to the blob', lineOf({ forward_call_actions: withCols.forward_call_actions }).value, 'q-blob');
  is('owner group maps to DEPARTMENT', lineOf({ owner_type: 'group', owner_uuid: 'd1' }).type, 'DEPARTMENT');
}

/* ---- a fax line is not a voice number with something missing (1 Oct 2026) ---- */
{
  /* The first real fax line, as the numbers list sent it: bought for one
     person, no call routing because it takes no calls, `features: ["fax"]`.
     The list drew it with a NOT ROUTED warning and "None" under Features. */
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
  };
  const spareVoice = { uuid: 'did-v', did_number: '+15551234567', did_type: 'L', is_fax_enabled: 0, features: null, forward_call_actions: null };
  const routedVoice = { ...spareVoice, forward_call_actions: JSON.stringify(supportActions) };

  is('the live fax row is a fax line', isFaxLine(faxLine), true);
  is('true is a fax line', isFaxLine({ is_fax_enabled: true }), true);
  is('"1" is a fax line', isFaxLine({ is_fax_enabled: '1' }), true);
  is('0 is not', isFaxLine({ is_fax_enabled: 0 }), false);
  /* Truthy, and not a fax line: the reason the flag is read strictly. */
  is('"0" is not', isFaxLine({ is_fax_enabled: '0' }), false);
  is('a row without the flag is not', isFaxLine({}), false);
  is('nothing is not', isFaxLine(null), false);

  /* The badge, and every count behind it. */
  is('a fax line has no routing', isRouted(faxLine), false);
  is('and does not need any', needsCallHandling(faxLine), false);
  is('a voice number with no routing does', needsCallHandling(spareVoice), true);
  is('a routed voice number does not', needsCallHandling(routedVoice), false);
  is('an unassigned fax line still does not', needsCallHandling({ ...faxLine, user_uuid: null, owner_type: null }), false);
  is('only the voice number is counted as unrouted',
    [faxLine, spareVoice, routedVoice].filter(needsCallHandling).map((d) => d.uuid), ['did-v']);

  /* Features: nothing recorded is dropped for want of an icon. */
  is('["fax"] is Fax, not "None"', recordedFeatures(faxLine), [{ key: 'fax', name: 'Fax' }]);
  is('a fax line with nothing in the column still has Fax', recordedFeatures({ ...faxLine, features: null }), [{ key: 'fax', name: 'Fax' }]);
  is('and with an empty list', recordedFeatures({ ...faxLine, features: [] }), [{ key: 'fax', name: 'Fax' }]);
  is('fax is not listed twice', recordedFeatures({ ...faxLine, features: ['FAX', 'fax'] }), [{ key: 'fax', name: 'Fax' }]);
  is('so a fax line never reads "Not recorded"', hasRecordedCapability({ ...faxLine, features: null }), true);
  is('a voice number with nothing recorded is still "not recorded"', recordedFeatures(spareVoice), null);
  is('and says so', hasRecordedCapability(spareVoice), false);
  is('an empty list on a voice number is a real "none"', recordedFeatures({ ...spareVoice, features: [] }), []);
  is('the four carrier features keep their names',
    recordedFeatures({ features: ['sms_in', 'sms_out', 'voice_in', 'voice_out'] }).map((f) => f.name),
    ['SMS-IN', 'SMS-OUT', 'VOICE-IN', 'VOICE-OUT']);
  is('the column arriving as a JSON string is read', recordedFeatures({ features: '["fax","sms_in"]' }).map((f) => f.name), ['Fax', 'SMS-IN']);
  /* The general rule, not the fax case: tomorrow's feature is shown too. */
  is('a feature nobody has named yet is shown, not dropped', recordedFeatures({ features: ['mms_in'] }), [{ key: 'mms_in', name: 'Mms in' }]);
  is('an unknown key is tidied into words', featureName('emergency-calling'), 'Emergency calling');
  is('a blank key names nothing', featureName('  '), '');
  is('blank entries are not features', recordedFeatures({ features: ['', '  '] }), []);

  /* A person's own numbers, for a caller-ID or a "text from" picker. The rows
     those lists are built from do not say which is a fax line, so it is told
     apart by the person's fax lines. */
  const mine = [{ did_number: '+12135103420' }, { did_number: '+1 (614) 635-9495' }, { did_number: '+13235550177' }];
  is('a person\'s fax line is not one of the numbers they call from',
    withoutFaxLines(mine, [{ did_number: '+16146359495' }]).map((d) => d.did_number), ['+12135103420', '+13235550177']);
  is('with no fax lines nothing is taken out', withoutFaxLines(mine, []).length, 3);
  is('nor before the fax lines are known', withoutFaxLines(mine, undefined).length, 3);
  is('a row that carries the flag is taken out on the flag', withoutFaxLines([{ did_number: '+1', is_fax_enabled: 1 }, { did_number: '+2', is_fax_enabled: '0' }], []).map((d) => d.did_number), ['+2']);
  is('no numbers is no numbers', withoutFaxLines(null, [{ did_number: '+16146359495' }]), []);
  is('a fax line with no number takes nothing out', withoutFaxLines(mine, [{}]).length, 3);

  /* "No main number is set - pick one": only if there is one to pick. */
  is('a company whose only number is a fax line has no number that could be the main number', anyNumberCouldBeMain([faxLine]), false);
  is('several fax lines are still none', anyNumberCouldBeMain([faxLine, { ...faxLine, uuid: 'did-fax-2' }]), false);
  is('one voice number beside them is one', anyNumberCouldBeMain([faxLine, spareVoice]), true);
  is('a voice number alone is one', anyNumberCouldBeMain([spareVoice]), true);
  is('no numbers is none', anyNumberCouldBeMain([]), false);
  is('a list that did not arrive is none, not an error', [anyNumberCouldBeMain(undefined), anyNumberCouldBeMain(null)], [false, false]);

  /* Never through the number-assign a call number uses: it also writes call
     handling, the "included" billing type and a caller ID, and the server
     refuses it for a fax line. Whose fax line it is changes through its own
     action (lib/number-row-actions.ts). */
  const refusal = canAssignToPerson(faxLine);
  is('a fax line cannot be assigned as a call number', refusal.ok, false);
  is('and the reason says how it is given to somebody', /Assign fax line or Reassign fax line/.test(refusal.reason), true);
  is('an unassigned fax line is refused too', canAssignToPerson({ ...faxLine, user_uuid: null }).ok, false);
  is('a spare voice number still can be', canAssignToPerson(spareVoice).ok, true);
  is('the type shown for it is Fax', numberTypeOf(faxLine), 'Fax');
  is('and "0" does not make a voice number a fax', numberTypeOf({ did_type: 'L', is_fax_enabled: '0' }), 'Local');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
