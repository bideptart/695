/* C10 TEST 4 — configuring a mailbox and listening to it are two grants.
 *
 * The specification's words: "Somebody who may configure a department's mailbox
 * gets 403 listening to its messages. CONTROL: the person holding the listening
 * grant gets 200."
 *
 * WHAT THIS PROVES, AND WHAT IT DOES NOT
 *
 * It drives the allowed/denied PAIR through BOTH halves of the decision and
 * asserts they agree:
 *
 *   the browser   src/lib/voicemail-grants.ts, which decides what a screen shows
 *   the server    backend-patches/c10-voicemail-levels/src/voicemailGrants.js,
 *                 the REAL module the patched route requires — loaded here as
 *                 the file that will be installed, not a copy of it
 *
 * It does NOT drive Express. The route-shape half — that `mediaRoute.js` really
 * does ask for this key when the media type is voicemail — is
 * `backend-patches/c10-voicemail-levels/tests/listen_grant_patch_test.py`,
 * which applies the patcher to the real live bytes and reads the result.
 *
 * WHY A PAIR AND NOT A REFUSAL
 *
 * A guard that refuses everybody passes any test that only checks a 403. The
 * two people below differ in exactly one thing — the listen grant — and the
 * only honest proof is that the same call answers differently for them.
 *
 * WHAT IS TRUE ON 181 TODAY: nothing stops the first person. `mediaRoute.js:27`
 * gates on `reports.action.call_recording_listen` only `when` the media type is
 * `"recording"`; `voicemail` is a separate type, takes the short-circuit at
 * `PermissionGuard.js:129`, and `MediaController.js:244` then checks only that
 * the company uuid matches. Read on 181, 21 September 2026.
 *
 * MUTANT RUN: `MCM_C10_MUTANT=1` drops the per-mailbox list from the browser
 * decision, leaving the key alone to decide. The assertions about somebody
 * holding the key but not being named must then fail.
 */

const {
  LISTEN_GRANT_PENDING_NOTE,
  VOICEMAIL_CONFIGURE_KEY,
  VOICEMAIL_KEYS,
  VOICEMAIL_KEY_DEFAULTS,
  VOICEMAIL_LISTEN_KEY,
  VOICEMAIL_SENTENCES,
  describeListenRefusal,
  mayConfigureMailbox,
  mayListenToMailbox,
  serverEnforcesListenGrant,
  voicemailColumnForRole,
  voicemailTreePath,
} = require('./voicemail-grants.build.cjs');

const {
  authoritativeListenControlCount,
  listenControls,
  readListenCapability,
} = require('./voicemail-listen-capability.build.cjs');

/* The REAL server module, as it will be installed at dist/lib/voicemailGrants.js.
   It has no dependencies on purpose, so this is the file itself and not a twin
   of it.

   Found through the `src` symlink rather than a relative path, because
   `scripts/test-core-regressions.mjs` runs this from an isolated fixture
   directory whose only link back to the repository is that symlink. */
const { readFileSync, realpathSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');

const REPO_ROOT = dirname(realpathSync(resolve(__dirname, '..', 'src')));

/* Evaluated rather than `require`d, for two reasons that are both about it
   being a DIST file and not one of ours. This repository's package.json says
   `"type": "module"`, so node reads any `.js` under it as ESM and refuses a
   CommonJS one; and default-api's dist, where this lands, has no such
   declaration. Evaluating the exact bytes in a CommonJS wrapper is what the
   patched `mediaRoute.js` will do to them, and it keeps the file's name and
   contents identical to what gets installed. */
const loadDistModule = (relativePath) => {
  const source = readFileSync(join(REPO_ROOT, relativePath), 'utf8');
  const module_ = { exports: {} };
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', '__filename', '__dirname', source)(
    module_.exports,
    require,
    module_,
    join(REPO_ROOT, relativePath),
    dirname(join(REPO_ROOT, relativePath)),
  );
  return module_.exports;
};

const server = loadDistModule('backend-patches/c10-voicemail-levels/src/voicemailGrants.js');

const MUTANT = process.env.MCM_C10_MUTANT === '1';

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

/* =================================================== THE TWO PEOPLE ====== */

/* The department's mailbox. Amara looks after it; Joel is on the listen list. */
const LISTENERS = ['uuid-joel'];

/* THE MUTANT: the key alone decides, and the mailbox's own list is ignored.
   This is the over-grant the specification names, expressed as code, so the
   suite has to be able to tell it from the real decision. */
const keyOnly = (input) => {
  if (input.isOwnMailbox) return true;
  const explicit = input.granted ? input.granted[VOICEMAIL_LISTEN_KEY] : undefined;
  return typeof explicit === 'boolean'
    ? explicit
    : VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_LISTEN_KEY][voicemailColumnForRole(input.role)] === true;
};

const browserMayListen = MUTANT ? keyOnly : mayListenToMailbox;

/* Amara: a contact-centre admin. She sets the greeting, she turns the mailbox
   on and off, she decides who is on the list. She is not on it herself. */
const amara = {
  role: 'CONTACT-CENTER-ADMIN',
  viewerUuid: 'uuid-amara',
  listeners: LISTENERS,
};

/* Joel: the same role, and the listen key ticked in his company's role tree,
   and named on this mailbox. */
const joel = {
  role: 'CONTACT-CENTER-ADMIN',
  viewerUuid: 'uuid-joel',
  granted: { [VOICEMAIL_LISTEN_KEY]: true },
  listeners: LISTENERS,
};

/* The HTTP answers those two decisions become. `mediaRoute.js` returns the
   refusal body from `listenRefusal()` with 403, and 200 is the redirect to the
   audio that `MediaController.js:261` already does. */
const status = (decision) => (decision ? 200 : 403);

/* ====================== 1 · THE SPEC TEST, AND ITS CONTROL =============== */

is('1 · Amara may configure the mailbox', mayConfigureMailbox(amara), true);
is('1 · and gets 403 listening to it', status(browserMayListen(amara)), 403);

is('1 · CONTROL: Joel holds the listening grant', browserMayListen(joel), true);
is('1 · CONTROL: and gets 200', status(browserMayListen(joel)), 200);

/* The two answers must DIFFER on the same mailbox. */
ok('1 · the same mailbox answers differently for the two of them',
  browserMayListen(amara) !== browserMayListen(joel));

/* And the server module, which is what actually runs, agrees on both. */
is('1 · the server refuses Amara',
  server.mayListen({ hasKey: false, role: amara.role, viewerUuid: amara.viewerUuid, listeners: LISTENERS }),
  false);
is('1 · CONTROL: and allows Joel',
  server.mayListen({ hasKey: true, role: joel.role, viewerUuid: joel.viewerUuid, listeners: LISTENERS }),
  true);

/* ================= 2 · BOTH HALVES ARE REQUIRED, NOT EITHER ============= */

/* The key with no list. This is the over-grant the specification calls the most
   common one in the whole area: one contact-centre admin hearing every
   department's messages. */
const keyButNotNamed = { ...joel, viewerUuid: 'uuid-nobody' };
is('2 · holding the key is not enough without being named',
  browserMayListen(keyButNotNamed), false);
is('2 · the server says the same',
  server.mayListen({ hasKey: true, role: 'CONTACT-CENTER-ADMIN', viewerUuid: 'uuid-nobody', listeners: LISTENERS }),
  false);

/* The list with no key. Being named by a colleague is not a permission. */
const namedButNoKey = { ...amara, viewerUuid: 'uuid-joel', granted: { [VOICEMAIL_LISTEN_KEY]: false } };
is('2 · being named is not enough without the key', browserMayListen(namedButNoKey), false);
is('2 · the server says the same',
  server.mayListen({ hasKey: false, role: 'CONTACT-CENTER-ADMIN', viewerUuid: 'uuid-joel', listeners: LISTENERS }),
  false);

/* CONTROL: both together. Without this the two refusals above would be
   satisfied by a function that always says no. */
is('2 · CONTROL: both together is a yes', browserMayListen(joel), true);

/* ===================== 3 · A PERSON'S OWN MAILBOX ====================== */

const own = { role: 'AGENT', viewerUuid: 'uuid-sam', listeners: [], isOwnMailbox: true };
is('3 · nobody needs a grant to hear their own messages', browserMayListen(own), true);
is('3 · or to set their own greeting', mayConfigureMailbox(own), true);
is('3 · the server agrees', server.mayListen({ isOwnMailbox: true, hasKey: false }), true);
is('3 · CONTROL: the same agent at somebody else\'s mailbox is refused',
  browserMayListen({ ...own, isOwnMailbox: false }), false);

/* ========================= 4 · THE DEFAULTS ============================= */

/* Nobody gets LISTEN by holding an admin role. That is the whole point of a
   listening grant: it is given per mailbox, to named people. */
is('4 · an ordinary admin does not get listen by default',
  VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_LISTEN_KEY].ADMIN, false);
is('4 · nor a contact-centre admin',
  VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_LISTEN_KEY]['CONTACT-CENTER-ADMIN'], false);
is('4 · nor a supervisor',
  VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_LISTEN_KEY].SUPERVISOR, false);
is('4 · the account owner does, because they hold everything',
  VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_LISTEN_KEY].OWNER, true);

/* CONTROL: the CONFIGURE key does reach an admin. Without this, a table of all
   falses would look like a working set of defaults. */
is('4 · CONTROL: a contact-centre admin DOES get configure',
  VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_CONFIGURE_KEY]['CONTACT-CENTER-ADMIN'], true);
is('4 · CONTROL: and an agent gets neither',
  [VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_CONFIGURE_KEY].AGENT,
   VOICEMAIL_KEY_DEFAULTS[VOICEMAIL_LISTEN_KEY].AGENT], [false, false]);

is('4 · a super admin reads the owner column', voicemailColumnForRole('SUPER-ADMIN'), 'OWNER');
is('4 · an unknown role reads the agent column', voicemailColumnForRole('whatever'), 'AGENT');

/* ==================== 5 · THE KEY SHAPE, AND THE TRAP ================== */

is('5 · a tree lookup uses underscores inside the key',
  voicemailTreePath(VOICEMAIL_LISTEN_KEY), 'voicemail.action.mailbox_listen');
is('5 · and for configure', voicemailTreePath(VOICEMAIL_CONFIGURE_KEY),
  'voicemail.action.mailbox_configure');

/* THE TRAP, ASSERTED. `permissionTree.js:107-110` splits on dots and walks the
   tree, so `voicemail.action.mailbox.listen` reads as "nobody has it" for every
   role rather than as an error. */
ok('5 · the tree path never carries a third dot inside the verb',
  voicemailTreePath(VOICEMAIL_LISTEN_KEY).split('.').length === 3);

/* The browser and the server must name the same keys. Two spellings of one key
   is the same failure as no key at all. */
is('5 · the browser and the server agree on the listen key',
  voicemailTreePath(VOICEMAIL_LISTEN_KEY), server.VOICEMAIL_LISTEN_KEY);
is('5 · and on the configure key',
  voicemailTreePath(VOICEMAIL_CONFIGURE_KEY), server.VOICEMAIL_CONFIGURE_KEY);

is('5 · both keys carry a sentence a person can read',
  VOICEMAIL_KEYS.map((key) => VOICEMAIL_SENTENCES[key].length > 0), [true, true]);

/* ================= 6 · THE ROUTE ONLY ASKS FOR VOICEMAIL =============== */

is('6 · a voicemail request is recognised',
  server.isVoicemailMedia({ params: { type: 'voicemail' } }), true);
is('6 · whatever the case', server.isVoicemailMedia({ params: { type: ' VoiceMail ' } }), true);
is('6 · CONTROL: a recording request is not this guard\'s business',
  server.isVoicemailMedia({ params: { type: 'recording' } }), false);
is('6 · CONTROL: nor a greeting',
  server.isVoicemailMedia({ params: { type: 'greeting' } }), false);
is('6 · a request with no type at all is not', server.isVoicemailMedia({}), false);

is('6 · the refusal names the key to ask for',
  server.listenRefusal().permission_key, 'voicemail.action.mailbox_listen');

/* ============ 6b · EXACTLY ONE CONTROL DECIDES WHO MAY HEAR ============= */

/* The same rule the C4/C13 lane settled for closed hours: a working control is
   never replaced by an inert one, and exactly one is actionable at a time.
   Without this there would be two people-pickers in one dialog and no way to
   tell which of them does anything. */
const off = listenControls(false);
const on = listenControls(true);

is('6b · with the server not reading it, the shared picker still decides',
  off.sharedPickerAuthoritative, true);
is('6b · and the new list is a read-only preview', off.listenerListReadOnly, true);
is('6b · which nothing may save', off.writesListeners, false);

is('6b · CONTROL: once the server reads it, the new list decides',
  on.sharedPickerAuthoritative, false);
is('6b · and becomes editable', on.listenerListReadOnly, false);
is('6b · and is saved', on.writesListeners, true);

/* The shared picker never disappears: telling people a message arrived is a
   real job and stays its job. */
is('6b · the shared picker is visible in both states',
  [off.sharedPickerVisible, on.sharedPickerVisible], [true, true]);

is('6b · exactly one control is authoritative, in both states',
  [authoritativeListenControlCount(off), authoritativeListenControlCount(on)], [1, 1]);

ok('6b · and the inert state says why in plain words',
  off.note.includes('not switched on yet') && off.note.includes('Shared Voicemail'));

/* Absent means false, in every shape a catalogue arrives in. */
is('6b · a catalogue that has never heard of this reads as off',
  [readListenCapability(undefined), readListenCapability([]), readListenCapability({})],
  [false, false, false]);
is('6b · CONTROL: a catalogue that names it reads as on',
  [
    readListenCapability(['voicemail_listen_grant']),
    readListenCapability({ capabilities: ['voicemail_listen_grant'] }),
    readListenCapability({ voicemail_listen_grant: true }),
  ],
  [true, true, true]);

/* ======================== 7 · HONESTY ON THE SCREEN ==================== */

is('7 · with no capability reported, the server is not enforcing this',
  serverEnforcesListenGrant(undefined), false);
is('7 · nor with an unrelated capability list',
  serverEnforcesListenGrant(['recording_scope']), false);
is('7 · CONTROL: it is when the server says so',
  serverEnforcesListenGrant(['recording_scope', 'voicemail_listen_grant']), true);
is('7 · and the browser and the server name that capability the same',
  'voicemail_listen_grant', server.VOICEMAIL_GRANT_CAPABILITY);
ok('7 · the pending note promises nothing it cannot do',
  LISTEN_GRANT_PENDING_NOTE.startsWith('Available after the next release'));

ok('8 · a refusal tells a configurer what they are missing',
  describeListenRefusal(amara).includes('two different permissions'));
ok('8 · and tells somebody with the key that they are not on the list',
  describeListenRefusal(keyButNotNamed).includes('not on the list'));
is('8 · CONTROL: somebody who may listen is told nothing', describeListenRefusal(joel), '');

console.log(`voicemail-grants${MUTANT ? ' [MUTANT]' : ''}: ${passed} passed, ${failed} failed`);
if (!MUTANT && failed > 0) process.exitCode = 1;
if (MUTANT && failed === 0) {
  console.error('MUTANT RUN PASSED — the suite cannot tell the per-mailbox list is gone.');
  process.exitCode = 1;
}
