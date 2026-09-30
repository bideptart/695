/* The caller's chosen skill, from the menu key to the queue picker (row 37).
 *
 * Every fixture below was read from 104.194.8.181 ("reliablesite") on
 * 20 Sep 2026. The two menu rows are verbatim `ivrs.ivr_option` entries — they
 * are the only two keys on the whole platform that ask for a skill, out of 31
 * menus across 83 tenant databases.
 *
 * The rendered menu entry is what the live IVR config service actually emitted
 * when asked for tenant 1789462060143's menu through the shim on :9002.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const M = require('./menu-skill-contract.build.cjs');

/* --------------------------------------------------------- live fixtures */

/* mcm_1789462060143 · menu "testing" · 115a4493-aedf-4b7b-a6ce-155990915529 */
const TESTING_MENU = [
  { key: 1, type: 'EXTENSION', label: 'ashraf dalai', value: '7308' },
  {
    key: 2,
    type: 'QUEUE',
    label: 'Inbound - Sales',
    skill: '6aaa29eb7adc63677429ecbc',
    value: '6aaa80bb7adc6367743b2522~6aaa29eb7adc63677429ecbc',
    skill_label: 'General · Sales',
  },
  { key: 3, type: 'VOICEMAIL', label: 'vivek gupta', value: '4251' },
  { key: 4, type: 'callback', label: 'Dental Care Receptionist', value: '82942a8d-6634-4e91-93b9-d51eef6e27c1' },
];

/* mcm_1789463620315 · menu "callqueuetest" · b4f7d9be-da74-4189-b2dd-19f27cead2f8 */
const CALLQUEUETEST_MENU = [
  {
    key: 3,
    type: 'QUEUE',
    label: 'Inbound - CallQueuetest',
    skill: '6aacd59d7adc636774030659',
    value: '6aad02447adc63677419db93~6aacd59d7adc636774030659',
    skill_label: 'Language · english',
  },
];

/* What fs-configuration-manager emitted for key 2 of the testing menu, read
   back from the live service. The `~` survives the render intact — this string
   is the proof the Go service is not the place the skill is lost. */
const LIVE_RENDERED_KEY_2 =
  "execute_extension export:ivr_digit_pressed=2,export:forward_name='Inbound - Sales'," +
  "export:sip_h_X-ForwardType='QUEUE'," +
  "export:sip_h_X-ForwardValue='6aaa80bb7adc6367743b2522~6aaa29eb7adc63677429ecbc'," +
  "transfer:'6aaa80bb7adc6367743b2522~6aaa29eb7adc63677429ecbc XML queue' inline";

/* ------------------------------------------- 1 · the happy path, end to end */

test('a live skill key reaches the picker', () => {
  const reading = M.readMenuKey(TESTING_MENU[1]);
  assert.equal(reading.verdict, 'reaches-the-picker');
  assert.equal(reading.target, '6aaa80bb7adc6367743b2522');
  assert.equal(reading.selectedSkill, '6aaa29eb7adc63677429ecbc');
});

test('the other live skill key reaches the picker too', () => {
  const reading = M.readMenuKey(CALLQUEUETEST_MENU[0]);
  assert.equal(reading.verdict, 'reaches-the-picker');
  assert.equal(reading.target, '6aad02447adc63677419db93');
  assert.equal(reading.selectedSkill, '6aacd59d7adc636774030659');
});

test('the dialplan action is the one the live service emits', () => {
  assert.deepEqual(M.skillActionsFor(TESTING_MENU[1]), [
    { application: 'set', data: 'cc_selected_skill=6aaa29eb7adc63677429ecbc' },
  ]);
});

test('the picker is asked for exactly that skill', () => {
  assert.equal(M.pickerQueryFor(TESTING_MENU[1]), 'skill=6aaa29eb7adc63677429ecbc');
});

/* -------------------------- 2 · parity with what the switch actually rendered */

test('the rendered transfer carries the joined value, unchanged', () => {
  const stored = String(TESTING_MENU[1].value);
  assert.ok(
    LIVE_RENDERED_KEY_2.includes(`transfer:'${stored} XML queue'`),
    'the live render must contain the stored value verbatim',
  );
  /* And the thing the dialplan then splits is that same string. */
  const fromRender = LIVE_RENDERED_KEY_2.match(/transfer:'([^ ]+) XML queue'/)[1];
  assert.deepEqual(M.splitAsTheSwitchDoes(fromRender), {
    target: '6aaa80bb7adc6367743b2522',
    skill: '6aaa29eb7adc63677429ecbc',
  });
});

test('control: the same render has three keys with NO skill, and none is invented', () => {
  for (const row of [TESTING_MENU[0], TESTING_MENU[2], TESTING_MENU[3]]) {
    assert.equal(M.skillActionsFor(row).length, 0, `key ${row.key} must set no skill`);
  }
});

/* ------------------------------------------------ 3 · the split, byte for byte */

test('only the first separator counts, exactly as split_menu_skill does', () => {
  assert.deepEqual(M.splitAsTheSwitchDoes('q~a~b'), { target: 'q', skill: 'a~b' });
});

test('no separator means no skill', () => {
  assert.deepEqual(M.splitAsTheSwitchDoes('6aaa80bb7adc6367743b2522'), {
    target: '6aaa80bb7adc6367743b2522',
    skill: '',
  });
});

test('both halves are trimmed, as the Python trims them', () => {
  assert.deepEqual(M.splitAsTheSwitchDoes('  q  ~  s  '), { target: 'q', skill: 's' });
});

test('a trailing separator asks for no skill, it does not ask for an empty one', () => {
  assert.deepEqual(M.splitAsTheSwitchDoes('q~'), { target: 'q', skill: '' });
  assert.deepEqual(M.skillActionsFor({ key: 1, type: 'QUEUE', value: 'q~' }), []);
});

/* --------------------------------------------- 4 · malformed and defensive */

for (const bad of [null, undefined, '', '   ', 0, false, {}, []]) {
  test(`a ${JSON.stringify(bad)} value does not throw and asks for nothing`, () => {
    assert.deepEqual(M.splitAsTheSwitchDoes(bad).skill, '');
  });
}

test('a key with no value at all is unroutable, not silently skill-less', () => {
  const reading = M.readMenuKey({ key: 9, type: 'QUEUE', value: '' });
  assert.equal(reading.verdict, 'unroutable');
  assert.equal(reading.selectedSkill, '');
});

test('a skill with no destination is unroutable — the dialplan answers not-found', () => {
  const reading = M.readMenuKey({ key: 9, type: 'QUEUE', value: '~6aaa29eb7adc63677429ecbc' });
  assert.equal(reading.verdict, 'unroutable');
  assert.equal(reading.selectedSkill, '', 'no skill may be set on a call that cannot route');
});

test('a key with no type is unroutable', () => {
  assert.equal(M.readMenuKey({ key: 9, value: 'q~s' }).verdict, 'unroutable');
});

/* ------------------------------- 5 · the rule that only a queue keeps a skill */

for (const type of ['EXTENSION', 'VOICEMAIL', 'DEPARTMENT', 'IVR', 'NUMBER', 'MESSAGE', 'HANGUP']) {
  test(`a ${type} key has its skill discarded, as dialplan_service.py:4668 discards it`, () => {
    const reading = M.readMenuKey({ key: 5, type, value: 'dest~6aaa29eb7adc63677429ecbc' });
    assert.equal(reading.verdict, 'discarded-not-a-queue');
    assert.equal(reading.selectedSkill, '');
    assert.equal(reading.target, 'dest', 'the call still routes, on the destination alone');
  });
}

test('queue matching is case-insensitive, because the Go renderer upper-cases the type', () => {
  assert.equal(M.readMenuKey({ key: 2, type: 'queue', value: 'q~s' }).verdict, 'reaches-the-picker');
});

/* ------------------------------------- 6 · screen and switch must not disagree */

test('a stored skill that contradicts the destination is flagged, not obeyed', () => {
  const reading = M.readMenuKey({
    key: 2,
    type: 'QUEUE',
    value: '6aaa80bb7adc6367743b2522~AAAA',
    skill: 'BBBB',
  });
  assert.equal(reading.verdict, 'stored-skill-ignored');
  assert.equal(reading.selectedSkill, 'AAAA', 'the switch follows the joined value');
});

test('a stored skill with no separator in the value is flagged too', () => {
  const reading = M.readMenuKey({ key: 2, type: 'QUEUE', value: 'q', skill: 'BBBB' });
  assert.equal(reading.verdict, 'stored-skill-ignored');
  assert.equal(reading.selectedSkill, '', 'nothing arrives, whatever the screen shows');
});

test('the two live rows do NOT disagree — the screen and the switch match', () => {
  for (const row of [TESTING_MENU[1], CALLQUEUETEST_MENU[0]]) {
    assert.notEqual(M.readMenuKey(row).verdict, 'stored-skill-ignored');
  }
});

/* --------------------------------------------------- 7 · idempotency / purity */

test('reading the same key twice gives the same answer, and mutates nothing', () => {
  const row = { ...TESTING_MENU[1] };
  const before = JSON.stringify(row);
  const first = M.readMenuKey(row);
  const second = M.readMenuKey(row);
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(row), before, 'the stored row must not be touched');
});

/* ------------------------------------------- 8 · tenant / scope independence */

test('the same skill id under two tenants reads identically — no cross-tenant state', () => {
  const a = M.readMenuKey({ key: 2, type: 'QUEUE', value: 'qA~S1' });
  const b = M.readMenuKey({ key: 2, type: 'QUEUE', value: 'qB~S1' });
  assert.equal(a.selectedSkill, b.selectedSkill);
  assert.notEqual(a.target, b.target, 'the destination is what separates the tenants');
});

test('nothing here resolves a skill id — it is carried, never looked up', () => {
  /* If this module ever needed to know what a skill *is*, it would need a
     tenant to look it up in, and that is how cross-tenant leaks start. */
  const reading = M.readMenuKey({ key: 2, type: 'QUEUE', value: 'q~not-a-real-skill-id' });
  assert.equal(reading.selectedSkill, 'not-a-real-skill-id');
});

/* ------------------------------------------- 9 · the census, and the finding */

test('the live "testing" menu: four keys, one queue key, one skill, and it arrives', () => {
  const census = M.censusMenu(TESTING_MENU);
  assert.deepEqual(census, {
    keys: 4,
    queueKeys: 1,
    keysAskingForASkill: 1,
    keysWhoseSkillReachesThePicker: 1,
    broken: [],
  });
});

test('the live "callqueuetest" menu: one key, and it arrives', () => {
  const census = M.censusMenu(CALLQUEUETEST_MENU);
  assert.equal(census.keysWhoseSkillReachesThePicker, 1);
  assert.deepEqual(census.broken, []);
});

test('the original finding, restated: a menu with no skill key explains an empty picker log', () => {
  /* 29 of the 31 saved menus look like this. "caller_skill" is empty on all
     13,466 queue lookups because almost no menu asks for a skill — not
     because the chain drops it. */
  const census = M.censusMenu([
    { key: 1, type: 'QUEUE', value: '6aaa80bb7adc6367743b2522' },
    { key: 2, type: 'EXTENSION', value: '7308' },
  ]);
  assert.equal(census.queueKeys, 1);
  assert.equal(census.keysAskingForASkill, 0);
  assert.equal(census.keysWhoseSkillReachesThePicker, 0);
  assert.deepEqual(census.broken, [], 'nothing is broken; nothing was asked for');
});

test('a menu that WOULD be a real defect is separated out and named', () => {
  const census = M.censusMenu([
    { key: 1, type: 'DEPARTMENT', value: 'd~S1', skill: 'S1' },
    { key: 2, type: 'QUEUE', value: 'q', skill: 'S2' },
    { key: 3, type: 'QUEUE', value: 'q~S3', skill: 'S3' },
  ]);
  assert.equal(census.keysAskingForASkill, 3);
  assert.equal(census.keysWhoseSkillReachesThePicker, 1);
  assert.deepEqual(
    census.broken.map((row) => [row.key, row.verdict]),
    [['1', 'discarded-not-a-queue'], ['2', 'stored-skill-ignored']],
  );
});

test('an empty or absent menu is a census of nothing, not a crash', () => {
  for (const input of [[], null, undefined]) {
    assert.equal(M.censusMenu(input).keys, 0);
    assert.deepEqual(M.censusMenu(input).broken, []);
  }
});

/* ------------------- control: the separator is not something else by accident */

test('control: the separator this module uses is the one both ends use', () => {
  assert.equal(M.MENU_SKILL_SEPARATOR, '~');
  assert.equal(M.SKILL_BEARING_FORWARD_TYPE, 'QUEUE');
  /* A value using any other punctuation is NOT split — proving the test above
     passes because of `~` specifically, not because any separator works. */
  for (const other of ['|', ':', '-', '/', ',']) {
    assert.deepEqual(M.splitAsTheSwitchDoes(`q${other}s`), { target: `q${other}s`, skill: '' });
  }
});
