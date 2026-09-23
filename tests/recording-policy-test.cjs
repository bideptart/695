/* Will this call be recorded?
 *
 * Every node in this file is a REAL shape read from 181 on 20 Sep 2026, not an
 * invented one. Two of them are checked against what the live switch actually
 * logged for a real call, which is the only reason this mirror can be trusted:
 *
 *   06:16:39  source=company locked_by=company mode=off
 *   06:36:51  source=company locked_by=company mode=all
 *
 * Both are the owner's own tenant, mcm_1788249250757. If this file ever
 * disagrees with the switch, the switch is right and src/lib/recording-policy.ts
 * is the bug.
 */

const {
  ruleFlags,
  resolvePolicyNode,
  recordingMode,
  shouldRecord,
  effectiveRecordingMode,
  willThisCallRecord,
  recordingControlState,
} = require('./recording-policy.build.cjs');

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

/* ------------------------------------------------- the owner's real records */

/* mcm_1788249250757 company_settings.recording, read 06:36 UTC 20 Sep 2026. */
const OWNER_COMPANY_ON_LOCKED = {
  apply: true,
  locked: true,
  override: true,
  automatic: { label: 'All', value: 'all', enabled: true, recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3' },
  on_demand: { enabled: false, recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3', recording_Off: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3' },
};

/* The same row at 06:16, before the owner switched it on. */
const OWNER_COMPANY_OFF_LOCKED = {
  apply: true,
  locked: true,
  override: true,
  automatic: { label: 'Incoming', value: 'incoming', enabled: false, recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3' },
  on_demand: { enabled: false },
};

/* users.settings.recording for 97f6ac8b… — the untouched factory default that
   4,162 of 4,164 live people are sitting on. */
const OWNER_PERSON_DEFAULT_OFF = {
  automatic: { label: 'All', value: 'all', enabled: false, recording_on: 'ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3' },
  on_demand: { enabled: false },
};

/* ------------------------------------- THE TWO CASES THE SWITCH ALREADY RULED */

is('06:36 REAL CALL: company on + locked beats the person -> all',
  effectiveRecordingMode({
    companyRecording: OWNER_COMPANY_ON_LOCKED,
    officeRecording: null,
    userRecording: OWNER_PERSON_DEFAULT_OFF,
  }), 'all');

is('06:16 REAL CALL: company off + locked beats the person -> off',
  effectiveRecordingMode({
    companyRecording: OWNER_COMPANY_OFF_LOCKED,
    officeRecording: null,
    userRecording: OWNER_PERSON_DEFAULT_OFF,
  }), 'off');

/* THE BUG THIS WHOLE FILE EXISTS FOR. The badge said Off on this exact call
   while FreeSWITCH was assigning it a recording file. */
const ownerLiveCall = willThisCallRecord({
  companyRecording: OWNER_COMPANY_ON_LOCKED,
  officeRecording: null,
  userRecording: OWNER_PERSON_DEFAULT_OFF,
  direction: 'outbound',
});
ok('THE BADGE MUST NOW READ ON FOR THE OWNER\'S 06:36 CALL', ownerLiveCall.recording === true);
is('and it says the company decided it', ownerLiveCall.locked, true);
is('and the reason names the company', ownerLiveCall.reason,
  'Automatic recording is on, set by your company and locked.');
const ownerControl = recordingControlState({
  policy: ownerLiveCall,
  sessionRecording: false,
  sessionLocked: false,
});
is('company automatic recording stays red even if live status has not confirmed it',
  ownerControl.recording, true);
is('company automatic recording uses a stable Recording label',
  ownerControl.buttonLabel, 'Recording');
is('company automatic recording is not stoppable when policy is locked',
  ownerControl.locked, true);

/* ------------------------------------------------------------- the rule flags */

is('override:true means the person MAY override (apply on, lock off)',
  ruleFlags({ override: true }), { apply: true, locked: false });
is('override:false means the person may NOT (apply off, lock ON)',
  ruleFlags({ override: false }), { apply: false, locked: true });
is('explicit apply/locked beat the legacy flag',
  ruleFlags({ override: false, apply: true, locked: false }), { apply: true, locked: false });
is('a node with no flags at all applies nothing',
  ruleFlags({}), { apply: false, locked: false });
is('a non-boolean apply falls back rather than being trusted',
  ruleFlags({ apply: 'yes' }), { apply: false, locked: false });

/* ---------------------------------------------------------------- the modes */

is('enabled true with value all', recordingMode({ automatic: { enabled: true, value: 'all' } }), 'all');
is('enabled must be exactly true, not truthy',
  recordingMode({ automatic: { enabled: 'true', value: 'all' } }), 'off');
is('an unknown direction falls back to off',
  recordingMode({ automatic: { enabled: true, value: 'sideways' } }), 'off');
is('case and padding are tolerated',
  recordingMode({ automatic: { enabled: true, value: '  Incoming ' } }), 'incoming');
is('no node at all is off', recordingMode(null), 'off');

is('all records both ways', [shouldRecord('all', 'inbound'), shouldRecord('all', 'outbound')], [true, true]);
is('incoming records only inbound', [shouldRecord('incoming', 'inbound'), shouldRecord('incoming', 'outbound')], [true, false]);
is('outgoing records only outbound', [shouldRecord('outgoing', 'inbound'), shouldRecord('outgoing', 'outbound')], [false, true]);
is('off records nothing', [shouldRecord('off', 'inbound'), shouldRecord('off', 'outbound')], [false, false]);

/* ------------------------------------------------ THE GATE, and why it exists */

/* Tenant mcm_1787814329776: a company node carrying ONLY the legacy flag, with
   recording switched on. `override:false` makes apply FALSE, so sending this
   through the resolver with an absent person returns nothing and reports "off"
   — switching recording off for a company that has it on. The gate is what
   stops that, and this assertion is the regression guard for it. */
const LEGACY_ONLY_COMPANY = {
  override: false,
  automatic: { enabled: true, value: 'all' },
};
is('GATE: person saved nothing -> the company mode is used directly, not resolved',
  effectiveRecordingMode({ companyRecording: LEGACY_ONLY_COMPANY, officeRecording: null, userRecording: null }),
  'all');
is('without the gate this same node would resolve to off — proving the gate matters',
  resolvePolicyNode(LEGACY_ONLY_COMPANY, null, null).value, null);

/* ------------------------------------------------ the person actually winning */

const OPEN_COMPANY = { apply: true, locked: false, automatic: { enabled: true, value: 'all' } };
const PERSON_OPTED_OUT = { automatic: { enabled: false, value: 'all' } };
const PERSON_OPTED_IN = { automatic: { enabled: true, value: 'all' } };

is('company on but NOT locked: the person opts out and wins',
  effectiveRecordingMode({ companyRecording: OPEN_COMPANY, officeRecording: null, userRecording: PERSON_OPTED_OUT }),
  'off');
is('company OFF entirely: the person opts in and wins',
  effectiveRecordingMode({ companyRecording: { automatic: { enabled: false } }, officeRecording: null, userRecording: PERSON_OPTED_IN }),
  'all');
is('company applied AND locked: the person opts out and LOSES, by design',
  effectiveRecordingMode({ companyRecording: OWNER_COMPANY_ON_LOCKED, officeRecording: null, userRecording: PERSON_OPTED_OUT }),
  'all');

/* -------------------------------------------------------- manual recording */

const manual = willThisCallRecord({
  companyRecording: { automatic: { enabled: false } },
  officeRecording: null,
  userRecording: null,
  direction: 'outbound',
  manuallyRecording: true,
});
ok('pressing Record on a call that is not automatically recorded shows On', manual.recording === true);
is('and says so', manual.reason, 'You started recording this call.');
is('manual recording remains stoppable', recordingControlState({ policy: manual }).buttonLabel,
  'Stop recording');

const manualOff = willThisCallRecord({
  companyRecording: { automatic: { enabled: false } },
  officeRecording: null,
  userRecording: null,
  direction: 'outbound',
});
is('recording off uses the normal Record action',
  recordingControlState({ policy: manualOff }).buttonLabel, 'Record');

/* ------------------------------------------------------- uncertainty is off */

is('unreadable company settings resolve to off, never on',
  effectiveRecordingMode({ companyRecording: 'not json at all', officeRecording: null, userRecording: null }), 'off');
is('settings held as encoded text still parse',
  effectiveRecordingMode({
    companyRecording: JSON.stringify(OWNER_COMPANY_ON_LOCKED),
    officeRecording: null,
    userRecording: JSON.stringify(OWNER_PERSON_DEFAULT_OFF),
  }), 'all');

/* An outbound-only company rule must not light the badge on an inbound call. */
const outboundOnly = willThisCallRecord({
  companyRecording: { apply: true, locked: true, automatic: { enabled: true, value: 'outgoing' } },
  officeRecording: null,
  userRecording: null,
  direction: 'inbound',
});
ok('an outgoing-only rule leaves an inbound call unrecorded', outboundOnly.recording === false);
is('and the mode still reports what the rule says', outboundOnly.mode, 'outgoing');

console.log(`recording-policy: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
