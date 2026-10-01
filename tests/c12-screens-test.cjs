/* All six C12 screens are behind the probe, and none of them lies when the
 * answer is no.
 *
 * WHAT THIS CATCHES THAT NOTHING ELSE DOES
 *
 * The API and this app deploy separately, so every C12 control has to work in
 * two states: the server has the routes, or it has not. The failure is not a
 * crash. It is a screen that looks live against a server that cannot save,
 * and an admin who types a caller-ID name, sees no error, and finds out weeks
 * later on a call. Nothing in a type check or a render test sees that.
 *
 * So this reads the screens as TEXT and holds each one to four things:
 *
 *   1. it asks - probeC12 through the one shared query key, remembered for the
 *      page rather than asked per render;
 *   2. it BRANCHES on the answer, rather than importing the probe and ignoring
 *      it, which is how a control gets unlocked by accident;
 *   3. the honest label for the absent state is still in the file. A label is
 *      never removed in the same change as the fix that would justify it;
 *   4. nobody writes their own softer wording of a sentence that has one place.
 *
 * It is a static check and it says so: it proves the wiring is there, not that
 * the rendered screen is right. tests/c12-api-test.cjs proves the probe's own
 * decisions.
 *
 * Exit codes: 0 passed, 1 failed, 2 could not run - never read a 2 as a pass.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

/* The six, by the setup each one is for. If a screen moves, this list is the
   thing that has to move with it. */
/* `absent` says what the screen does when the server has NOT got the routes.
     'label'  it keeps a visible read-only control, so it must wear the one
              shared not-yet label - a control with no label is a dead control.
     'hide'   it adds nothing at all. These two pickers work perfectly well
              without C12; a "coming soon" line on a member list somebody uses
              every day is noise, and the honest choice is silence. */
const SCREENS = {
  'the company caller-ID name': {
    file: 'src/pages/admin-settings/company/company-caller-id-name.tsx', absent: 'label' },
  'a number\'s own caller-ID name': {
    file: 'src/pages/admin-settings/numbers/number-caller-id-name.tsx', absent: 'label' },
  'the person form: manager and extension': {
    file: 'src/pages/admin-settings/people/update-forwarding/basic-information/index.tsx', absent: 'label' },
  'the office editor: prefix and default office': {
    file: 'src/pages/admin-settings/company/new-site-steps/site-info/index.tsx', absent: 'label' },
  'the contact-centre member picker: licences': {
    file: 'src/pages/admin-settings/phone-systems/call-queue/add-edit-call-queue/add-members/index.tsx', absent: 'hide' },
  'the department member picker: rooms': {
    file: 'src/pages/admin-settings/phone-systems/departments/new-department/add-members.tsx', absent: 'hide' },
};

/* The People list's "By manager" grouping is a seventh place the probe is
   read. It is not one of the six setups, so it is checked separately. */
const GROUPING = 'src/pages/admin-settings/people/people-screen.tsx';

let passed = 0;
let failed = 0;
const ok = (label, fn) => {
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    failed += 1;
    console.log(`  FAIL ${label}: ${error && error.message}`);
  }
};

for (const { file } of Object.values(SCREENS)) {
  if (!fs.existsSync(path.join(REPO, file))) {
    console.error(`REFUSED: ${file} is missing - the screen list is stale.`);
    process.exit(2);
  }
}

console.log('c12 screens: every control is behind the probe');

/* ---- 1. Every screen asks, and asks once ---------------------------------- */

for (const [what, screen] of Object.entries(SCREENS)) {
  ok(`asks the server: ${what}`, () => {
    const code = read(screen.file);
    assert.match(code, /from ['"]@\/lib\/c12-api['"]/, 'does not import the probe module');
    assert.match(code, /\bprobeC12\b/, 'does not call probeC12');
    assert.match(code, /C12_AVAILABILITY_QUERY_KEY/, 'does not use the shared query key');
    assert.match(code, /staleTime:\s*Infinity/, 'would re-probe: staleTime is not Infinity');
  });
}

/* ---- 2. Every screen BRANCHES on the answer ------------------------------- */

for (const [what, screen] of Object.entries(SCREENS)) {
  ok(`uses the answer rather than only asking: ${what}`, () => {
    const code = read(screen.file);
    /* The screen reads `present` off the answer, keeps it in a named flag, and
       uses that flag more than once - at least to decide the control and to
       decide what is said about it. A file that reads it and uses it nowhere
       is a file where the probe is decoration. */
    const named = /const\s+(has[A-Za-z]*)\s*=\s*[^;]*\.present\s*===\s*true/.exec(code);
    assert.ok(named, 'does not keep `present === true` in a named flag');
    const uses = (code.match(new RegExp(`\\b${named[1]}\\b`, 'g')) || []).length;
    assert.ok(uses >= 2, `${named[1]} is used ${uses} time(s); deciding a control and its wording is two`);
  });
}

/* ---- 3. The honest label for the absent state is still there -------------- */

for (const [what, screen] of Object.entries(SCREENS)) {
  ok(`says the right thing when the server has not got the routes: ${what}`, () => {
    const code = read(screen.file);
    const named = /const\s+(has[A-Za-z]*)\s*=\s*[^;]*\.present\s*===\s*true/.exec(code);
    if (screen.absent === 'label') {
      assert.match(code, /NOT_YET_LABEL/, 'a visible control with no not-yet label is a dead control');
    } else {
      /* Nothing is added, so nothing has to be labelled - but the screen must
         then really render nothing rather than a control that cannot save. */
      assert.doesNotMatch(code, /NOT_YET_LABEL/, 'this screen hides its C12 parts; it should not carry the label');
      /* The C12 parts have to sit behind the flag, either way round. */
      const guarded = new RegExp(`(!\\s*${named[1]}\\b)|(\\b${named[1]}\\s*\\?)|(\\b${named[1]}\\s*&&)`);
      assert.match(code, guarded, 'does not put its C12 parts behind the flag');
    }
  });
}

ok('the label has ONE wording, and no screen writes a softer one', () => {
  const { spawnSync } = require('child_process');
  const label = 'Available after the next release';
  /* grep exits 1 when it finds nothing, which here is the passing case. */
  const find = (include, where) => {
    const run = spawnSync('grep', ['-rn', `--include=${include}`, label, path.join(REPO, where)], { encoding: 'utf8' });
    return String(run.stdout || '').trim().split('\n').filter(Boolean);
  };
  /* Anybody may render the constant. Nobody may type the sentence. */
  const typed = find('*.tsx', 'src');
  assert.deepStrictEqual(typed, [], `the sentence is typed out in: ${typed.join(' | ')}`);
  /* CONTROL: the sentence really does exist, in its one place - so the zero
     above is a reading and not a grep that found nothing because the words
     changed underneath it. */
  assert.ok(find('*.ts', 'src/lib').length >= 1, 'the label is nowhere in src/lib');
});

/* ---- 4. The two labels that never come off -------------------------------- */

ok('the carrier / CNAM caveat is on BOTH caller-ID screens, and is the module\'s own words', () => {
  const caveat = read('src/lib/caller-id-name.ts');
  assert.match(caveat, /CALLER_ID_DISPLAY_CAVEAT/);
  assert.match(caveat, /decided by their phone company, not by us/, 'the caveat has been rewritten');
  assert.match(caveat, /and Canada the name is not carried with the call at all/, 'the caveat has been rewritten');
  for (const rel of [
    'src/pages/admin-settings/company/company-caller-id-name.tsx',
    'src/pages/admin-settings/numbers/number-caller-id-name.tsx',
  ]) {
    assert.match(read(rel), /CALLER_ID_DISPLAY_CAVEAT/, `${rel} does not render the caveat`);
  }
});

ok('the room note on the department picker is the module\'s own words', () => {
  const module = read('src/lib/room-operators.ts');
  assert.match(module, /ROOM_MEMBER_NOTE/);
  assert.match(module, /it can never be a supervisor/, 'the note has been rewritten');
  assert.match(
    read('src/pages/admin-settings/phone-systems/departments/new-department/add-members.tsx'),
    /ROOM_MEMBER_NOTE/,
    'the department picker does not render the room note',
  );
});

/* ---- 5. The screens refuse in the SERVER's words --------------------------- */

ok('a refusal is the server\'s sentence, not a second wording of the same rule', () => {
  /* Every screen that saves reads the refusal through describeC12Error, which
     prefers the server's own message - because the server and the screens
     read the same decision modules and refuse in the same words. */
  const saving = [
    'src/pages/admin-settings/numbers/number-caller-id-name.tsx',
    'src/pages/admin-settings/people/update-forwarding/basic-information/index.tsx',
    'src/pages/admin-settings/company/new-site-steps/site-info/index.tsx',
  ];
  for (const rel of saving) {
    const code = read(rel);
    assert.ok(
      /describeC12Error/.test(code) || /error\?\.response\?\.data\?\.message/.test(code),
      `${rel} does not surface the server's own message`,
    );
  }
});

/* ---- 6. The grouping, and the bucket that must never be dropped ------------ */

ok('the People list\'s grouping is behind the probe and keeps the Unassigned bucket', () => {
  const code = read(GROUPING);
  assert.match(code, /probeC12/, 'the grouping is not behind the probe');
  assert.match(code, /readPeopleByManager/, 'the grouping does not read the server\'s grouping');
  assert.match(code, /unassigned_label/, 'the grouping does not use the server\'s Unassigned label');
});

/* ---- 7. A mutant, so the checks above can be seen to fail ------------------ */

ok('MUTANT: a screen with the probe taken out is caught', () => {
  const code = read('src/pages/admin-settings/company/company-caller-id-name.tsx');
  const without = code.replace(/probeC12/g, 'somethingElse');
  assert.notStrictEqual(without, code, 'the mutant changed nothing');
  assert.throws(
    () => assert.match(without, /\bprobeC12\b/),
    'the check cannot tell a screen with the probe from one without',
  );
});

ok('MUTANT: a screen that keeps the probe but drops the label is caught', () => {
  const code = read('src/pages/admin-settings/company/company-caller-id-name.tsx');
  const without = code.replace(/NOT_YET_LABEL/g, '');
  assert.notStrictEqual(without, code, 'the mutant changed nothing');
  assert.throws(() => assert.match(without, /NOT_YET_LABEL/));
});

console.log(`c12 screens: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
