'use strict';
/*
 * MCM_CAMPAIGN_TEAM_LEADS_V1 next to MCM_CAMPAIGN_RULES_V1 (apply-campaign-rules.sh,
 * the other kit on the same bundle and gateway router). On temp copies of the
 * live files, all four orders:
 *
 *   A  team on, team off                                    -> the live file again
 *   B  rules on, team on, team off, rules off               -> each step back to the one before
 *   C  team on, rules on, rules off, team off               -> the same
 *   D  team on, rules on, team off (rules stays), rules off -> rules alone, then live
 *
 * Every state is checked with node --check (the patchers also compile each
 * module they change). Then this kit's bundle and route tests are run again
 * against a copy that already carries the rules patch, and the rules kit's own
 * tests against a copy that already carries this one.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { BUNDLE, HELPER_ABS, PATCHER, MARK, skip, tmpDir } = require('./bundle-loader.cjs');

const RULES_DIR = path.join(__dirname, '..', '..', 'campaign-rules');
const RULES_PATCHER = path.join(RULES_DIR, 'patch_bundle.py');
const RULES_GW = path.join(RULES_DIR, 'patch_gateway.py');
const RULES_HELPER = '/var/www/prod/campaign-api/dist/mcm-campaign-rules.cjs';
const RULES_MARK = 'MCM_CAMPAIGN_RULES_V1';
const GW = '/var/www/prod/default-api/dist/routers/campaignRoute.js';
const TEAM_GW = path.join(__dirname, '..', 'patch_gateway.py');
const noRules = fs.existsSync(RULES_PATCHER) ? false : 'the rules kit is not in this checkout';

const tmp = (src, name) => {
  const f = path.join(tmpDir('mcm-team-order-'), name);
  fs.copyFileSync(src, f);
  return f;
};
const read = (f) => fs.readFileSync(f, 'utf8');
const nodeCheck = (f) => execFileSync('node', ['--check', f], { stdio: 'pipe' });
const team = (f, mode) => execFileSync('python3', [PATCHER, f, HELPER_ABS, mode], { stdio: 'pipe' }).toString();
const rules = (f, mode) => execFileSync('python3', [RULES_PATCHER, f, RULES_HELPER, mode], { stdio: 'pipe' }).toString();
const teamGw = (f, mode) => execFileSync('python3', [TEAM_GW, f, mode], { stdio: 'pipe' }).toString();
const rulesGw = (f, mode) => execFileSync('python3', [RULES_GW, f, mode], { stdio: 'pipe' }).toString();

const liveText = () => read(BUNDLE);
const bothAbsent = (t) => !t.includes(MARK) && !t.includes(RULES_MARK);

test('bundle: four orders with the rules kit, each step reverts to exactly the text before it', { skip: skip || noRules }, () => {
  const live = liveText();
  if (!bothAbsent(live)) return; // the live bundle already carries one of them: the orders are proved on the files they were written for
  const f = tmp(BUNDLE, 'index.js');
  // A
  team(f, '--apply'); nodeCheck(f);
  const teamOnly = read(f);
  assert.ok(teamOnly.includes(MARK));
  team(f, '--revert'); nodeCheck(f);
  assert.equal(read(f), live, 'A: team off gives back the live file');
  // B
  rules(f, '--apply'); nodeCheck(f);
  const rulesOnly = read(f);
  team(f, '--apply'); nodeCheck(f);
  const both = read(f);
  assert.ok(both.includes(MARK) && both.includes(RULES_MARK));
  team(f, '--revert'); nodeCheck(f);
  assert.equal(read(f), rulesOnly, 'B: team off leaves exactly the rules patch');
  rules(f, '--revert'); nodeCheck(f);
  assert.equal(read(f), live, 'B: then rules off gives back the live file');
  // C
  team(f, '--apply');
  assert.equal(read(f), teamOnly, 'C: team on the live file, same text as in A');
  rules(f, '--apply'); nodeCheck(f);
  assert.ok(read(f).includes(RULES_MARK), 'C: the rules kit still applies after this one');
  rules(f, '--revert'); nodeCheck(f);
  assert.equal(read(f), teamOnly, 'C: rules off leaves exactly the team patch');
  team(f, '--revert');
  assert.equal(read(f), live, 'C: then team off gives back the live file');
  // D
  team(f, '--apply');
  rules(f, '--apply');
  team(f, '--revert'); nodeCheck(f);
  assert.equal(read(f), rulesOnly, 'D: team off while rules stays = rules alone');
  rules(f, '--revert');
  assert.equal(read(f), live, 'D: then rules off gives back the live file');
  /* the two patches together: every module either touches still compiles (the second --apply checked it), and the file parses */
  const g = tmp(BUNDLE, 'index.js');
  rules(g, '--apply');
  assert.match(team(g, '--check'), /12 edits in 5 modules, all compile/);
});

test('gateway: four orders with the rules kit', { skip: (fs.existsSync(GW) ? false : 'no default-api here') || noRules }, () => {
  const live = read(GW);
  if (!bothAbsent(live)) return;
  const f = tmp(GW, 'campaignRoute.js');
  teamGw(f, '--apply'); nodeCheck(f);
  const teamOnly = read(f);
  teamGw(f, '--revert');
  assert.equal(read(f), live);
  rulesGw(f, '--apply');
  const rulesOnly = read(f);
  teamGw(f, '--apply'); nodeCheck(f);
  teamGw(f, '--revert');
  assert.equal(read(f), rulesOnly);
  rulesGw(f, '--revert');
  assert.equal(read(f), live);
  teamGw(f, '--apply');
  rulesGw(f, '--apply'); nodeCheck(f);
  rulesGw(f, '--revert');
  assert.equal(read(f), teamOnly);
  teamGw(f, '--revert');
  assert.equal(read(f), live);
  teamGw(f, '--apply');
  rulesGw(f, '--apply');
  teamGw(f, '--revert'); nodeCheck(f);
  assert.equal(read(f), rulesOnly);
  rulesGw(f, '--revert');
  assert.equal(read(f), live);
});

/* A fresh test run in its own process: without NODE_TEST_CONTEXT, so it reports
   plain TAP (inside a test run Node would otherwise talk to the parent runner). */
const runTests = (files, env, cwd) => {
  const clean = { ...process.env, ...env };
  delete clean.NODE_TEST_CONTEXT;
  return spawnSync('node', ['--test', '--test-reporter=tap', ...files], { cwd, env: clean, encoding: 'utf8', timeout: 240000 });
};
const passed = (r) => Number(((r.stdout || '').match(/^# pass (\d+)/m) || [])[1] || 0);
const summary = (r) => ((r.stdout || '').match(/^# (pass|fail|skipped) \d+/gm) || []).join(', ');

test("this kit's bundle and route tests pass on a copy that already carries the rules patch", { skip: skip || noRules }, () => {
  const live = liveText();
  const f = tmp(BUNDLE, 'index.js');
  if (!live.includes(RULES_MARK)) rules(f, '--apply');
  if (read(f).includes(MARK)) team(f, '--revert');
  const r = runTests(['test/bundle.test.cjs', 'test/routes.test.cjs'], { MCM_BUNDLE: f }, path.join(__dirname, '..'));
  assert.equal(r.status, 0, 'with the rules patch underneath: ' + summary(r) + '\n' + (r.stdout || '').split('\n').filter((l) => /^not ok|error:/.test(l)).join('\n'));
  assert.match(summary(r), /# fail 0/);
  assert.ok(passed(r) >= 20, 'the tests really ran: ' + summary(r));
});

test("the rules kit's own tests pass on a copy that already carries this patch", { skip: skip || noRules }, () => {
  const live = liveText();
  const f = tmp(BUNDLE, 'index.js');
  if (live.includes(RULES_MARK)) rules(f, '--revert');
  if (!read(f).includes(MARK)) team(f, '--apply');
  const files = ['test/helper.test.cjs', 'test/bundle.test.cjs', 'test/routes.test.cjs'].filter((x) => fs.existsSync(path.join(RULES_DIR, x)));
  const r = runTests(files, { MCM_BUNDLE: f }, RULES_DIR);
  assert.equal(r.status, 0, 'rules tests with this patch underneath: ' + summary(r) + '\n' + (r.stdout || '').split('\n').filter((l) => /^not ok|error:/.test(l)).join('\n'));
  assert.match(summary(r), /# fail 0/);
  assert.ok(passed(r) >= 10, 'the tests really ran: ' + summary(r));
});

/* The two kits already on the live bundle that roll back BY EDIT: their
   --revert must still work with this patch on, in either order. */
const OTHERS = [
  { name: 'MCM_DIALER_READY_AGENTS_V1', patcher: path.join(__dirname, '..', '..', 'dialer-ready-agents', 'patch_bundle.py'), args: ['/var/www/prod/campaign-api/dist/mcm-ready-agents.cjs'] },
  { name: 'MCM_CAMPAIGN_TARGETED_V1', patcher: path.join(__dirname, '..', '..', 'campaign-targeted', 'patch_dialer_board.py'), args: [] },
];
test('the kits on the live bundle that roll back by edit still do, before or after this one', { skip }, () => {
  const live = liveText();
  for (const k of OTHERS) {
    if (!fs.existsSync(k.patcher) || !live.includes(k.name)) continue;
    const other = (f, mode) => execFileSync('python3', [k.patcher, f, ...k.args, mode], { stdio: 'pipe' }).toString();
    const alone = tmp(BUNDLE, 'index.js');
    other(alone, '--revert');
    const withoutOther = read(alone);
    assert.equal(withoutOther.includes(k.name), false, k.name + ' reverts on the live file');
    /* theirs off while this one is on, then this one off */
    const f = tmp(BUNDLE, 'index.js');
    team(f, '--apply');
    other(f, '--revert'); nodeCheck(f);
    assert.ok(read(f).includes(MARK) && !read(f).includes(k.name), k.name + ' off, this patch kept');
    team(f, '--revert');
    assert.equal(read(f), withoutOther, k.name + ': both off = theirs alone off');
    /* this one off first, theirs after */
    const g = tmp(BUNDLE, 'index.js');
    team(g, '--apply');
    team(g, '--revert');
    other(g, '--revert');
    assert.equal(read(g), withoutOther);
  }
});
