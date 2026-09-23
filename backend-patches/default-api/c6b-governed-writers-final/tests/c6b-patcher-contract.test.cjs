/* The two C6b patchers, exercised end to end against copies of the real live
 * bytes off 181.
 *
 * WHAT THIS PROVES, AND WHY EACH PART IS HERE
 *
 *   --check      writes NOTHING under the target. Checked by listing the whole
 *                target tree before and after, not by trusting the message.
 *   --apply      backs up in the same operation, and every written file parses.
 *   again        a second --apply is a no-op and takes NO second backup.
 *   --rollback   two-phase: md5 restored, the marker gone, and the module this
 *                patch INSTALLED removed with it.
 *   foreign      a file the patcher was not written for is refused, untouched.
 *   order        the DidController patcher refuses the ORIGINAL bytes and the
 *                post-C5 bytes, each time naming the one to run first.
 *   module load  the installed module is loaded from the bytes that land under
 *                the target and its exports are called.
 *   marker       every marker this suite knows about is one a rollback removes,
 *                and it is NOT C6's, because C6 patches one of the same files
 *                and a shared marker would make this patcher a silent no-op.
 *
 * THE CONTROL for "--check wrote nothing": the very next --apply on the same
 * tree DOES change it. A check that cannot write proves nothing about a checker
 * that never writes.
 */

const { execFileSync, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const PKG = path.join(__dirname, '..');
const C6 = path.join(PKG, '..', 'c6-governed-writers');
const C5 = path.join(PKG, '..', 'c5-settings-resolver');
const LIVE = path.join(C6, 'live');
const PATCHERS = path.join(PKG, 'patchers');

const MARKER = 'MCM_C6B_GOVERNED_FIELD';
const C6_MARKER = 'MCM_C6_GOVERNED_WRITE';
const GUARD_REL = 'dist/services/governedFieldGuard.js';

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};
const is = (name, actual, expected) =>
  ok(`${name} (got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)})`,
    JSON.stringify(actual) === JSON.stringify(expected));

const md5 = (file) => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex');

const treeOf = (dir) => {
  const out = [];
  const walk = (at) => {
    for (const name of fs.readdirSync(at).sort()) {
      const full = path.join(at, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else out.push(`${path.relative(dir, full)}:${md5(full)}`);
    }
  };
  walk(dir);
  return out;
};

const runPatcher = (script, root, args) =>
  spawnSync('python3', [path.join(PATCHERS, script), '--root', root, ...args], { encoding: 'utf8' });

const C7 = path.join(PKG, '..', 'c7-delete-keeps-routing');
/* C7 goes on UserController.js BEFORE patch_c6b_user_controller.py — RC2
   section 3 Step 5b, then Step 7 — and it takes --target, not --root, so the
   chain lists it as a sentinel rather than a script path. */
const C7_STEP = { c7: true };
const runC7 = (root) => execFileSync('python3',
  [path.join(C7, 'patch_c7_delete_keeps_routing.py'),
    '--target', path.join(root, 'dist/controllers/UserController.js'), '--apply'],
  { stdio: 'ignore' });

/** A tree with the live bytes in it, optionally with the upstream chain run. */
const freshRoot = (chain) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c6b-contract-'));
  fs.mkdirSync(path.join(root, 'dist/controllers/DID'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/services'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/middlewares'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/helpers'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/models'), { recursive: true });
  fs.copyFileSync(path.join(LIVE, 'DidController.live.js'), path.join(root, 'dist/controllers/DID/DidController.js'));
  fs.copyFileSync(path.join(LIVE, 'UserController.live.js'), path.join(root, 'dist/controllers/UserController.js'));
  fs.copyFileSync(path.join(C5, 'live/CompanyPolicyLock.live.js'), path.join(root, 'dist/middlewares/CompanyPolicyLock.js'));
  fs.copyFileSync(path.join(C5, 'live/companyRuleFlags.live.js'), path.join(root, 'dist/helpers/companyRuleFlags.js'));
  /* C7 reads exports.__mcmOwnerFromRouting out of this one and refuses without it. */
  fs.copyFileSync(path.join(PKG, 'live/DIDNumber.live.js'), path.join(root, 'dist/models/DIDNumber.js'));
  for (const script of chain || []) {
    if (script === C7_STEP) runC7(root);
    else execFileSync('python3', [script, '--root', root, '--apply'], { stdio: 'ignore' });
  }
  return root;
};

const FULL_CHAIN = [
  path.join(C5, 'patch_c5_settings_resolver.py'),
  path.join(C5, 'patch_c5_did_caller_id.py'),
  path.join(C6, 'patchers', 'patch_c6_did_controller.py'),
];

const TARGETS = [
  ['patch_c6b_user_controller.py', 'dist/controllers/UserController.js', [C7_STEP]],
  ['patch_c6b_did_controller.py', 'dist/controllers/DID/DidController.js', FULL_CHAIN],
];

/* ---- 1. The whole lifecycle, per patcher ------------------------------- */

for (const [script, rel, chain] of TARGETS) {
  const root = freshRoot(chain);
  const target = path.join(root, rel);
  const original = md5(target);

  /* --check writes nothing, anywhere under the target. */
  const before = treeOf(root);
  const check = runPatcher(script, root, []);
  is(`${script}: --check exits 0`, check.status, 0);
  is(`${script}: --check left the whole tree byte identical`, treeOf(root), before);

  /* THE CONTROL: --apply on the same tree DOES change it. */
  const apply = runPatcher(script, root, ['--apply']);
  is(`${script}: --apply exits 0`, apply.status, 0);
  ok(`${script}: the control — --apply really does change the file`, md5(target) !== original);
  ok(`${script}: the marker is in the file`, fs.readFileSync(target, 'utf8').includes(MARKER));

  /* The backup was taken in the same operation and holds the ORIGINAL bytes. */
  const backups = fs.readdirSync(path.dirname(target)).filter((n) => n.includes('.bak-c6b-governed-'));
  is(`${script}: exactly one backup`, backups.length, 1);
  is(`${script}: and it holds the bytes that were replaced`,
    md5(path.join(path.dirname(target), backups[0])), original);

  /* The module this patch installs landed, and it parses. */
  ok(`${script}: the guard module was installed`, fs.existsSync(path.join(root, GUARD_REL)));
  is(`${script}: and it parses`,
    spawnSync('node', ['--check', path.join(root, GUARD_REL)]).status, 0);
  is(`${script}: so does the patched file`, spawnSync('node', ['--check', target]).status, 0);

  /* Idempotent: a second --apply is a no-op and takes NO second backup. */
  const afterFirst = md5(target);
  const again = runPatcher(script, root, ['--apply']);
  is(`${script}: a second --apply exits 0`, again.status, 0);
  ok(`${script}: and says it is already patched`, /already patched/.test(again.stdout));
  is(`${script}: the file did not move`, md5(target), afterFirst);
  is(`${script}: and no second backup was taken`,
    fs.readdirSync(path.dirname(target)).filter((n) => n.includes('.bak-c6b-governed-')).length, 1);

  /* Rollback: md5 back, marker gone, and the installed module gone with it. */
  const back = runPatcher(script, root, ['--rollback']);
  is(`${script}: --rollback exits 0`, back.status, 0);
  is(`${script}: the bytes are the ones that were replaced`, md5(target), original);
  ok(`${script}: and the marker is gone`, !fs.readFileSync(target, 'utf8').includes(MARKER));
  ok(`${script}: the module it installed went with it`, !fs.existsSync(path.join(root, GUARD_REL)));

  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 2. A foreign file is refused, untouched --------------------------- */

for (const [script, rel, chain] of TARGETS) {
  const root = freshRoot(chain);
  const target = path.join(root, rel);
  fs.writeFileSync(target, '/* somebody else’s file */\nmodule.exports = {};\n');
  const stamp = md5(target);
  const result = runPatcher(script, root, ['--apply']);
  is(`${script}: a foreign file is refused with exit 3`, result.status, 3);
  is(`${script}: and it is untouched`, md5(target), stamp);
  ok(`${script}: nothing was installed either`, !fs.existsSync(path.join(root, GUARD_REL)));
  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 3. The chain, both rungs of it ------------------------------------ */

{
  /* THE ORIGINAL bytes: C5 has not run. */
  const root = freshRoot([]);
  const result = runPatcher('patch_c6b_did_controller.py', root, ['--apply']);
  is('DidController: the ORIGINAL bytes are refused with exit 3', result.status, 3);
  ok('and the refusal names C5 as the one to run first', /patch_c5_did_caller_id\.py/.test(result.stdout));
  fs.rmSync(root, { recursive: true, force: true });
}
{
  /* POST-C5 bytes: C6 has not run. C7_STEP is here only so the control below
     has the UserController position its own chain requires. */
  const root = freshRoot([path.join(C5, 'patch_c5_settings_resolver.py'), path.join(C5, 'patch_c5_did_caller_id.py'), C7_STEP]);
  const result = runPatcher('patch_c6b_did_controller.py', root, ['--apply']);
  is('DidController: the post-C5 bytes are refused with exit 3', result.status, 3);
  ok('and the refusal names C6 as the one to run first', /patch_c6_did_controller\.py/.test(result.stdout));

  /* THE CONTROL: the other patcher's own chain IS satisfied on this tree and it
     applies happily. So the refusals above are about the chain, not about this
     suite failing to set a tree up. */
  const control = runPatcher('patch_c6b_user_controller.py', root, ['--apply']);
  is('the control: the patcher whose chain is satisfied applies to the same tree', control.status, 0);
  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 3b. The routing patcher's ordering, proven BOTH ways -------------- */

{
  const stage = () => freshRoot([]);

  /* ON UNPATCHED BYTES IT REFUSES, and the message says ORDERING rather than
     "wrong md5" — a deploy script has to be able to tell a chain mistake from a
     file it does not recognise. */
  {
    const root = stage();
    const stamp = md5(path.join(root, 'dist/controllers/UserController.js'));
    const result = runPatcher('patch_c6b_person_delete_routing.py', root, ['--apply']);
    is('routing: unpatched bytes are refused with exit 3', result.status, 3);
    ok('and the refusal names C7 as the reason', /c7-delete-keeps-routing/.test(result.stdout));
    ok('and spells out the whole order', /ORDER:/.test(result.stdout));
    is('and nothing was written', md5(path.join(root, 'dist/controllers/UserController.js')), stamp);
    fs.rmSync(root, { recursive: true, force: true });
  }

  /* AFTER C7 BUT BEFORE C6b/user it still refuses, now naming C6b/user. The
     two refusals together are what makes this a two-way order proof. */
  {
    const root = stage();
    runC7(root);
    const result = runPatcher('patch_c6b_person_delete_routing.py', root, ['--apply']);
    is('routing: post-C7 but pre-C6b/user is refused with exit 3', result.status, 3);
    ok('and it is C6b/user that is named', /patch_c6b_user_controller\.py/.test(result.stdout));
    ok('and it says which position the bytes are at',
      /post-C7 bytes \(d30bd3c62170185e8edf1d673e73007d/.test(result.stdout));
    fs.rmSync(root, { recursive: true, force: true });
  }

  /* C6b/user ITSELF refuses the pristine bytes, because C7 goes first. This is
     the pin collision that stopped Stage 1 at Step 5b, from the other side. */
  {
    const root = stage();
    const target = path.join(root, 'dist/controllers/UserController.js');
    const stamp = md5(target);
    const result = runPatcher('patch_c6b_user_controller.py', root, ['--apply']);
    is('C6b/user: pre-C7 bytes are refused with exit 3', result.status, 3);
    ok('and it is C7 that is named', /ORDER: c7-delete-keeps-routing/.test(result.stdout));
    is('and nothing was written', md5(target), stamp);
    fs.rmSync(root, { recursive: true, force: true });
  }

  /* AFTER C7 AND C6b/user it applies. This is the control for all three
     refusals: without it they could equally mean the patcher never works. */
  {
    const root = stage();
    const target = path.join(root, 'dist/controllers/UserController.js');
    execFileSync('python3', [path.join(C7, 'patch_c7_delete_keeps_routing.py'), '--target', target, '--apply'], { stdio: 'ignore' });
    is('the chain: after C7 the md5 is the one C6b/user expects next',
      md5(target), 'd30bd3c62170185e8edf1d673e73007d');
    execFileSync('python3', [path.join(PATCHERS, 'patch_c6b_user_controller.py'), '--root', root, '--apply'], { stdio: 'ignore' });
    is('the chain: after C6b/user the md5 is the one the routing patcher PINS',
      md5(target), '21c49b549b22d642db3b8271cc277a3e');

    const before = md5(target);
    const check = runPatcher('patch_c6b_person_delete_routing.py', root, []);
    is('routing: --check exits 0 on the right bytes', check.status, 0);
    is('and wrote nothing', md5(target), before);

    const result = runPatcher('patch_c6b_person_delete_routing.py', root, ['--apply']);
    is('routing: THE CONTROL — after C7 and C6b/user it applies', result.status, 0);
    ok('the marker landed', fs.readFileSync(target, 'utf8').includes('MCM_C6B_ROUTING_AUDIT'));
    is('and the result parses', spawnSync('node', ['--check', target]).status, 0);
    ok('all three markers are present, so the chain really ran in order',
      ['MCM_C6B_GOVERNED_FIELD', 'MCM_C7_DELETE_KEEPS_ROUTING_V1', 'MCM_C6B_ROUTING_AUDIT']
        .every((m) => fs.readFileSync(target, 'utf8').includes(m)));

    /* Idempotent and reversible, same as the other two. */
    const again = runPatcher('patch_c6b_person_delete_routing.py', root, ['--apply']);
    ok('routing: a second --apply is a no-op', again.status === 0 && /already patched/.test(again.stdout));
    const back = runPatcher('patch_c6b_person_delete_routing.py', root, ['--rollback']);
    is('routing: --rollback exits 0', back.status, 0);
    is('and puts back the post-C6b/user bytes exactly', md5(target), '21c49b549b22d642db3b8271cc277a3e');
    ok('with its own marker gone', !fs.readFileSync(target, 'utf8').includes('MCM_C6B_ROUTING_AUDIT'));
    ok('and C7’s marker left alone', fs.readFileSync(target, 'utf8').includes('MCM_C7_DELETE_KEEPS_ROUTING_V1'));
    fs.rmSync(root, { recursive: true, force: true });
  }

  /* The routing patcher's marker is its OWN, not the other C6b one: it patches
     the same file, so a shared marker would make it a silent no-op. */
  {
    const text = fs.readFileSync(path.join(PATCHERS, 'patch_c6b_person_delete_routing.py'), 'utf8');
    const declared = /^MARKER = "([^"]+)"/m.exec(text);
    is('routing: it declares its own marker', declared && declared[1], 'MCM_C6B_ROUTING_AUDIT');
    ok('and it is not the other C6b marker', declared && declared[1] !== MARKER);
    ok('and not C7’s either', declared && declared[1] !== 'MCM_C7_DELETE_KEEPS_ROUTING_V1');
    ok('routing: --check is the default', text.includes('kit.build_parser'));
  }
}

/* ---- 4. The installed module, loaded from the bytes that land ---------- */

{
  const root = freshRoot(FULL_CHAIN);
  runPatcher('patch_c6b_did_controller.py', root, ['--apply']);
  const installed = path.join(root, GUARD_REL);
  const module_ = new Module(installed, null);
  module_.filename = installed;
  module_.paths = Module._nodeModulePaths(path.dirname(installed));
  module_._compile(fs.readFileSync(installed, 'utf8'), installed);
  const guard = module_.exports;

  ok('the installed module exports the decision the patch calls',
    typeof guard.decideDisplayNumberWrite === 'function');
  for (const name of ['lockDecisionFor', 'numberBelongsToPerson', 'withDefaultCallerId',
    'preserveGovernedPaths', 'applyStarterSettings', 'recordGovernedField', 'materialNumber']) {
    ok(`the installed module exports ${name}`, typeof guard[name] === 'function');
  }
  is('and the refusal body is the one the deployed middleware sends',
    guard.lockedResponse(['display_number']), {
      success: false,
      message: 'Your company or office has locked these settings. Ask an admin to change them.',
      locked_fields: ['display_number'],
    });
  /* The installed bytes really run, not just parse. */
  is('the installed module writes the second home',
    guard.withDefaultCallerId({ status: 'online' }, '+441'),
    { status: 'online', outgoing_calls: { default_caller_id: '+441' } });
  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 5. The static marker test ----------------------------------------- */

{
  /* The kit is C6's, imported rather than copied, so it cannot drift. */
  const kit = fs.readFileSync(path.join(C6, 'patchers', '_patchkit.py'), 'utf8');
  ok('the kit rolls back on the marker it was given', kit.includes('if marker in read(target):'));
  ok('and refuses to claim success while it is there',
    kit.includes('REFUSING TO CLAIM SUCCESS: %s is still in the file.'));
  for (const [script] of TARGETS) {
    const text = fs.readFileSync(path.join(PATCHERS, script), 'utf8');
    const declared = /^MARKER = "([^"]+)"/m.exec(text);
    ok(`${script}: declares a marker`, declared !== null);
    is(`${script}: it is the C6b marker`, declared && declared[1], MARKER);
    /* AND IT IS NOT C6'S. C6 patches DidController.js too, so a shared marker
       would make whichever ran second a silent no-op. */
    ok(`${script}: and it is NOT C6's marker`, declared && declared[1] !== C6_MARKER);
    ok(`${script}: passes it to run`, text.includes('marker=MARKER'));
    ok(`${script}: every edit writes the marker`,
      text.split('EDITS = [')[0].split('MARKER + ').length - 1 >= 1);
    ok(`${script}: --check is the default, --apply is explicit`,
      !/parser\.add_argument\("--check"/.test(text) && text.includes('kit.build_parser'));
  }
}

console.log(`c6b patcher contract: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
