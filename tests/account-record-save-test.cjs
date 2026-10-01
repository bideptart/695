/* Saving one column of your own user record.
 *
 * The failure these tests exist to stop: the read of `/api/user/info` fails, the
 * form falls back to its built-in defaults, the Save button stays live, and one
 * click writes those defaults over the person's real values.
 *
 * Preferences is the worst of the five, and the reason the empty-state group
 * below is as long as it is. `buildPreferencesPayload` protects the stored
 * voicemail PIN by falling back to the stored value — which, after a failed
 * load, is empty. The PIN guard is correct and still loses the PIN. Only
 * refusing to save at all stops it, which is what this gate does.
 *
 * Measured against the live API on 104.194.8.181, 20 Sep 2026:
 *   AuthController.updateUserSetting  -> User.update({ [key]: value })  (replace)
 *   updateUserSettingValidation       -> key in {settings, notification_settings,
 *                                                greetings, call_forwarding}
 */

const {
  ACCOUNT_COLUMNS,
  accountLoadState,
  accountRecordIsUsable,
  accountSaveGate,
  buildAccountColumnSave,
  isAccountColumn,
  LOAD_FAILED_REASON,
  STILL_LOADING_REASON,
} = require('./account-record-save.build.cjs');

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

/* A person's record as `/api/user/info` really returns it, trimmed to the parts
   the five account screens read. The voicemail PIN and international_calling
   are here because they are what is actually lost. */
const REAL_RECORD = {
  uuid: 'u-real-1',
  user_info: { uuid: 'u-real-1', first_name: 'Asha', extension: '1042', role: 'USER' },
  settings: {
    voicemail_pin: { value: '481920', users: [], voicemail_to_text: 'YES' },
    international_calling: { enabled: true, countries: ['GB', 'IN'] },
    recording: { automatic: { enabled: true, value: 'all' } },
    operational_hours: { type: '24_hours' },
  },
  greetings: {
    welcome: { enabled: true, label: 'Asha welcome', value: 'asha-welcome.wav' },
    voicemail: { enabled: true, label: 'Asha voicemail', value: 'asha-vm.wav' },
  },
  call_forwarding: {
    status: 'online',
    dnd: false,
    incoming_calls: { enabled: true, closed_hour_action: { type: 'VOICEMAIL' } },
  },
  notification_settings: { voicemail: { email: true, sms: true, phone: '447700900000' } },
};

/* ── 1. ALLOWED ─────────────────────────────────────────────────────────────
   A loaded record saves, and says nothing in the way. */

is('allowed: gate opens on a loaded record', accountSaveGate({ data: REAL_RECORD, isFetched: true }), {
  canSave: true,
  disabled: false,
  reason: null,
});

is(
  'allowed: the body is the column and the value, untouched',
  buildAccountColumnSave({
    loaded: REAL_RECORD,
    loadFailed: false,
    column: 'settings',
    value: { voicemail_pin: { value: '481920' } },
  }),
  { ok: true, payload: { key: 'settings', value: { voicemail_pin: { value: '481920' } } } },
);

for (const column of ACCOUNT_COLUMNS) {
  const built = buildAccountColumnSave({
    loaded: REAL_RECORD,
    loadFailed: false,
    column,
    value: { any: 'thing' },
  });
  ok(`allowed: ${column} is a column the server accepts`, built.ok === true && built.payload.key === column);
}

/* ── 2. DENIED ──────────────────────────────────────────────────────────────
   A failed load refuses, and the refusal carries a sentence to act on. */

const failedQuery = { data: undefined, isError: true, isFetched: true };

is('denied: a failed read fails the load', accountLoadState(failedQuery), {
  loading: false,
  loadFailed: true,
});

is('denied: the button is disabled with the reason', accountSaveGate(failedQuery), {
  canSave: false,
  disabled: true,
  reason: LOAD_FAILED_REASON,
});

const deniedBody = buildAccountColumnSave({
  loaded: undefined,
  loadFailed: true,
  column: 'settings',
  value: { anything: true },
});
ok('denied: no payload is built at all', deniedBody.ok === false);
ok('denied: nothing to send hides inside the refusal', deniedBody.payload === undefined);
is('denied: the two places say the same words', deniedBody.reason, LOAD_FAILED_REASON);

ok(
  'denied: the reason tells the person what to do',
  /reload the page/i.test(LOAD_FAILED_REASON) && /defaults/i.test(LOAD_FAILED_REASON),
);

/* ── 3. WRONG COMPANY / 4. WRONG OFFICE ─────────────────────────────────────
   Neither can be decided here, and this module must not pretend otherwise.
   `/api/update-user-setting` names no target: the running controller writes
   `User.update({ [key]: value }, { where: { uuid: req.auth.uuid } })`, so the
   signed-in person is the only row that can be written and there is no
   company or office to get wrong. What this layer CAN do is refuse to send a
   column the server does not accept, which is the only way a caller here could
   reach a field belonging to somebody else's scope. */

for (const smuggled of ['role', 'role_uuid', 'company_uuid', 'site_uuid', 'password', 'permissions']) {
  ok(`scope: "${smuggled}" is not an account column`, isAccountColumn(smuggled) === false);
  const built = buildAccountColumnSave({
    loaded: REAL_RECORD,
    loadFailed: false,
    column: smuggled,
    value: 'ADMIN',
  });
  ok(`scope: "${smuggled}" builds no payload`, built.ok === false);
  ok(`scope: "${smuggled}" is named in the refusal`, built.ok === false && built.reason.includes(smuggled));
}

/* ── 5. MISSING PERMISSION ──────────────────────────────────────────────────
   Same shape: these five screens are a person's own settings and carry no
   permission key, so the only refusal this layer owns is the column list. A
   record that loaded but belongs to a person with no settings yet is still
   allowed to save — being new is not being unauthorised. */

is(
  'permission: a person with an empty record may still save',
  accountSaveGate({ data: { uuid: 'u-new-1', user_info: { uuid: 'u-new-1' } }, isFetched: true }),
  { canSave: true, disabled: false, reason: null },
);

/* ── 6. STALE / CONCURRENT SAVE ─────────────────────────────────────────────
   A save already running does not get a second one on top of it. */

is('stale: a save in flight blocks another', accountSaveGate({ data: REAL_RECORD, isFetched: true }, { saving: true }), {
  canSave: false,
  disabled: true,
  reason: 'A save is already running.',
});

ok(
  'stale: a failed load outranks a save in flight',
  accountSaveGate(failedQuery, { saving: true }).reason === LOAD_FAILED_REASON,
);

is(
  'stale: a screen with nothing changed does not save',
  accountSaveGate({ data: REAL_RECORD, isFetched: true }, { dirty: false }).canSave,
  false,
);

is(
  'stale: a screen that does not track dirtiness is not blocked by it',
  accountSaveGate({ data: REAL_RECORD, isFetched: true }, { dirty: undefined }).canSave,
  true,
);

/* ── 7. EMPTY / DEFAULT STATE ───────────────────────────────────────────────
   The heart of it. Every one of these is the real form default of a real
   screen, and every one of them must be refused. */

const EMPTY_FORM_BODIES = {
  /* settings: what buildPreferencesPayload returns from an empty stored record.
     Note voicemail_pin.value: '' — the PIN guard's own fallback, correct and
     still destructive, because the stored record it falls back to is empty. */
  settings: {
    voicemail_pin: { value: '', users: [], voicemail_to_text: 'NO' },
    display_number: { incoming: {}, masking: {}, show_number_if_blocked: 'NO' },
    operational_hours: { type: '', value: {}, holidays: [], regional: {} },
  },
  greetings: {
    welcome: { enabled: false, label: undefined, value: undefined },
    voicemail: { enabled: false, label: undefined, value: undefined },
  },
  call_forwarding: { dnd: false, incoming_calls: {}, outgoing_calls: {} },
  notification_settings: { voicemail: { email: false, sms: false, phone: '' } },
};

for (const [column, body] of Object.entries(EMPTY_FORM_BODIES)) {
  const built = buildAccountColumnSave({ loaded: undefined, loadFailed: true, column, value: body });
  ok(`empty state: the blank ${column} body is refused`, built.ok === false);
}

ok(
  'empty state: the blank Preferences body would have cleared a real PIN',
  REAL_RECORD.settings.voicemail_pin.value === '481920' &&
    EMPTY_FORM_BODIES.settings.voicemail_pin.value === '',
);

ok(
  'empty state: the blank Preferences body would have dropped international_calling',
  Object.prototype.hasOwnProperty.call(REAL_RECORD.settings, 'international_calling') &&
    !Object.prototype.hasOwnProperty.call(EMPTY_FORM_BODIES.settings, 'international_calling'),
);

/* A 200 whose body is not the expected shape arrives as `undefined` with no
   error beside it. Same consequence, so it is treated the same way. */
is('empty state: a 200 with no record is a failed load', accountLoadState({ data: undefined, isFetched: true }), {
  loading: false,
  loadFailed: true,
});

is('empty state: a 200 with a non-object body is a failed load', accountLoadState({ data: 'ok', isFetched: true }), {
  loading: false,
  loadFailed: true,
});

is(
  'empty state: a record with no identity at all is a failed load',
  accountLoadState({ data: { settings: {} }, isFetched: true }),
  { loading: false, loadFailed: true },
);

ok('empty state: an empty user_info does not count as a record', accountRecordIsUsable({ user_info: {} }) === false);
ok('empty state: a uuid alone is enough', accountRecordIsUsable({ uuid: 'u-1' }) === true);
ok('empty state: null is not a record', accountRecordIsUsable(null) === false);
ok('empty state: an array is not a record', accountRecordIsUsable([{ uuid: 'u-1' }]) === false);

/* ── 8. FAILURE AND RECOVERY ────────────────────────────────────────────────
   A slow request is not a failure, and a retry that succeeds re-opens the
   button without a reload. */

is('recovery: in flight is loading, never failed', accountLoadState({ isPending: true }), {
  loading: true,
  loadFailed: false,
});

is('recovery: the waiting reason is about waiting', accountSaveGate({ isPending: true }).reason, STILL_LOADING_REASON);

is('recovery: isLoading is honoured as well as isPending', accountLoadState({ isLoading: true }), {
  loading: true,
  loadFailed: false,
});

is('recovery: a query that has not run yet is loading', accountLoadState({ isFetched: false }), {
  loading: true,
  loadFailed: false,
});

is('recovery: an absent query is loading, not failed', accountLoadState(undefined), {
  loading: true,
  loadFailed: false,
});

is(
  'recovery: a successful retry re-opens the button',
  accountSaveGate({ data: REAL_RECORD, isError: false, isFetched: true }).canSave,
  true,
);

ok(
  'recovery: an error beside stale data still refuses',
  accountSaveGate({ data: REAL_RECORD, isError: true, isFetched: true }).canSave === false,
);

/* ── 9. AUDIT EVIDENCE ──────────────────────────────────────────────────────
   Not an assertion about the server's audit trail — this layer has none, and
   saying otherwise would be the thing this project keeps having to withdraw.
   What is asserted is that a refusal is legible: it names the column, it
   carries a sentence, and it never returns a half-built payload somebody could
   send anyway. */

const refusals = [
  buildAccountColumnSave({ loaded: undefined, loadFailed: true, column: 'settings', value: {} }),
  buildAccountColumnSave({ loaded: REAL_RECORD, loadFailed: false, column: 'nonsense', value: {} }),
  buildAccountColumnSave({ loaded: null, loadFailed: false, column: 'settings', value: {} }),
];
for (const [index, refusal] of refusals.entries()) {
  ok(`audit: refusal ${index} carries a sentence`, refusal.ok === false && refusal.reason.length > 40);
  ok(`audit: refusal ${index} carries no payload`, refusal.payload === undefined);
  ok(`audit: refusal ${index} ends in a full stop`, refusal.ok === false && refusal.reason.trim().endsWith('.'));
}

/* CONTROL. A zero proves nothing until the same check finds what is there. The
   refusals above are only meaningful because the identical call with a real
   record DOES build a payload. */
const control = buildAccountColumnSave({
  loaded: REAL_RECORD,
  loadFailed: false,
  column: 'settings',
  value: REAL_RECORD.settings,
});
ok('CONTROL: the same call with a real record builds a payload', control.ok === true);
ok('CONTROL: and the payload carries the real PIN', control.payload.value.voicemail_pin.value === '481920');

console.log(`account-record-save: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
