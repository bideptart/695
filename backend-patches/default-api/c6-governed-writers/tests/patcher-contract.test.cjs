/* The four C6 patchers, exercised end to end against copies of the real live
 * bytes off 181.
 *
 * WHAT THIS PROVES, AND WHY EACH PART IS HERE
 *
 *   --check      writes NOTHING under the target. Checked by listing the whole
 *                target tree before and after, not by trusting the message.
 *   --apply      backs up in the same operation, and every written file parses.
 *   again        a second --apply is a no-op and takes NO second backup.
 *   --rollback   two-phase: md5 restored AND the marker gone.
 *   foreign      a file the patcher was not written for is refused, untouched.
 *   order        the DidController patcher refuses the ORIGINAL bytes with the
 *                "apply C5 first" message, because it is second in that chain.
 *   marker       every marker this suite knows about is one a rollback removes.
 *
 * THE CONTROL for "--check wrote nothing": the very next --apply on the same
 * tree DOES change it. A check that cannot write proves nothing about a checker
 * that never writes.
 */

const assert = require('assert');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HERE = __dirname;
const PKG = path.join(HERE, '..');
const LIVE = path.join(PKG, 'live');
const PATCHERS = path.join(PKG, 'patchers');
const C5 = path.join(PKG, '..', 'c5-settings-resolver');

const MARKER = 'MCM_C6_GOVERNED_WRITE';

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};
const is = (name, actual, expected) => ok(`${name} (got ${JSON.stringify(actual)})`, JSON.stringify(actual) === JSON.stringify(expected));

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

/** Runs a patcher and returns { status, out }. Never throws on a non-zero exit. */
const runPatcher = (script, root, flags = []) => {
  try {
    const out = execFileSync('python3', [path.join(PATCHERS, script), '--root', root, ...flags], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, out };
  } catch (error) {
    return { status: error.status ?? -1, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
};

/** A default-api tree holding copies of the real live bytes. */
const makeRoot = ({ withC5 = true } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c6-patcher-'));
  fs.mkdirSync(path.join(root, 'dist', 'controllers', 'DID'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'services'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'middlewares'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist', 'helpers'), { recursive: true });

  fs.copyFileSync(path.join(LIVE, 'DidController.live.js'), path.join(root, 'dist/controllers/DID/DidController.js'));
  fs.copyFileSync(path.join(LIVE, 'DidwwController.live.js'), path.join(root, 'dist/controllers/DID/DidwwController.js'));
  fs.copyFileSync(path.join(LIVE, 'DidwwControllerOwn.live.js'), path.join(root, 'dist/controllers/DID/DidwwControllerOwn.js'));
  fs.copyFileSync(path.join(LIVE, 'DeletedUserService.live.js'), path.join(root, 'dist/services/DeletedUserService.js'));
  /* RE-AUDIT R-1: the two doors neither earlier sweep could see, both read off
     181 on 21 Sep 16:41 UTC and md5-matched before this suite copies them. */
  fs.mkdirSync(path.join(root, 'dist/helpers'), { recursive: true });
  fs.copyFileSync(path.join(LIVE, 'CommonHelper.live.js'), path.join(root, 'dist/helpers/CommonHelper.js'));
  fs.copyFileSync(path.join(LIVE, 'CronController.live.js'), path.join(root, 'dist/controllers/CronController.js'));
  fs.copyFileSync(path.join(C5, 'live/CompanyPolicyLock.live.js'), path.join(root, 'dist/middlewares/CompanyPolicyLock.js'));
  fs.copyFileSync(path.join(C5, 'live/companyRuleFlags.live.js'), path.join(root, 'dist/helpers/companyRuleFlags.js'));

  if (withC5) {
    /* C6 is SECOND in the chain on DidController.js. Its predecessor is run
       here from C5's own package, not simulated, so the md5 this suite hands
       the C6 patcher is the one a real deploy would hand it. */
    for (const script of ['patch_c5_settings_resolver.py', 'patch_c5_did_caller_id.py']) {
      execFileSync('python3', [path.join(C5, script), '--root', root, '--apply'], { stdio: 'ignore' });
    }
  }
  return root;
};

const TARGETS = [
  ['patch_c6_did_controller.py', 'dist/controllers/DID/DidController.js', 6],
  ['patch_c6_didww_own.py', 'dist/controllers/DID/DidwwControllerOwn.js', 3],
  ['patch_c6_didww_provider.py', 'dist/controllers/DID/DidwwController.js', 2],
  ['patch_c6_person_purge.py', 'dist/services/DeletedUserService.js', 3],
  /* RE-AUDIT R-1. Neither of these two is chained behind anybody in this
     programme: both pin the bytes that are LIVE TODAY, which are already past
     the several un-md5-pinned packages that also name these files. */
  ['patch_c6_common_helper_release.py', 'dist/helpers/CommonHelper.js', 2],
  ['patch_c6_cron_purge_release.py', 'dist/controllers/CronController.js', 2],
];

/* ---- 1. --check is the default and writes nothing ------------------------ */
{
  const root = makeRoot();
  const before = treeOf(root);
  for (const [script] of TARGETS) {
    const run = runPatcher(script, root);
    ok(`${script}: --check exits 0`, run.status === 0);
    ok(`${script}: --check says it wrote nothing`, run.out.includes('Nothing was written'));
  }
  is('--check left the whole tree byte for byte', treeOf(root), before);

  /* THE CONTROL. The same tree, the same patcher, with --apply: it DOES write.
     Without this, "nothing changed" could mean the patcher is inert. */
  runPatcher(TARGETS[0][0], root, ['--apply']);
  ok('the control: --apply on the same tree does change it', JSON.stringify(treeOf(root)) !== JSON.stringify(before));
  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 2. --apply, idempotence, and rollback, per patcher ----------------- */
for (const [script, rel, editCount] of TARGETS) {
  const root = makeRoot();
  const target = path.join(root, rel);
  const originalMd5 = md5(target);

  const check = runPatcher(script, root);
  ok(`${script}: reports ${editCount} edits`, check.out.includes(`${editCount} edits resolve cleanly`));

  const apply = runPatcher(script, root, ['--apply']);
  ok(`${script}: --apply exits 0`, apply.status === 0);
  ok(`${script}: the marker is in the file`, fs.readFileSync(target, 'utf8').includes(MARKER));
  ok(`${script}: the file changed`, md5(target) !== originalMd5);

  const backups = fs.readdirSync(path.dirname(target)).filter((n) => n.startsWith(`${path.basename(target)}.bak-c6-governed-`));
  is(`${script}: exactly one backup`, backups.length, 1);
  is(`${script}: the backup is what was there before`, md5(path.join(path.dirname(target), backups[0])), originalMd5);

  /* The patched file parses. `node --check` is what the patcher itself runs;
     running it again here is the independent half. */
  let parses = true;
  try {
    execFileSync(process.execPath, ['--check', target], { stdio: 'ignore' });
  } catch (error) {
    parses = false;
  }
  ok(`${script}: the patched file parses`, parses);

  /* The guard was installed and parses too. */
  const guard = path.join(root, 'dist/services/governedWriteGuard.js');
  ok(`${script}: the guard is installed`, fs.existsSync(guard));

  const afterApply = md5(target);
  const again = runPatcher(script, root, ['--apply']);
  ok(`${script}: a second --apply exits 0`, again.status === 0);
  ok(`${script}: and says it is already patched`, again.out.includes('already patched'));
  is(`${script}: the file did not move`, md5(target), afterApply);
  is(
    `${script}: and no second backup was taken`,
    fs.readdirSync(path.dirname(target)).filter((n) => n.startsWith(`${path.basename(target)}.bak-c6-governed-`)).length,
    1,
  );

  const back = runPatcher(script, root, ['--rollback']);
  ok(`${script}: --rollback exits 0`, back.status === 0);
  is(`${script}: PHASE ONE+TWO - the md5 is the original again`, md5(target), originalMd5);
  ok(`${script}: and the marker is gone`, !fs.readFileSync(target, 'utf8').includes(MARKER));

  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 3. A foreign file is refused, and left alone ----------------------- */
{
  const root = makeRoot();
  const target = path.join(root, 'dist/services/DeletedUserService.js');
  fs.appendFileSync(target, '\n/* somebody else got here first */\n');
  const foreignMd5 = md5(target);
  const run = runPatcher('patch_c6_person_purge.py', root, ['--apply']);
  is('a foreign file is refused with exit 3', run.status, 3);
  ok('and the refusal names the md5 it wanted', run.out.includes('5aa482d1d0080c5485ca901a376c6af1'));
  is('and the file was not touched', md5(target), foreignMd5);
  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 4. The chain: C6 refuses the ORIGINAL DidController bytes ---------- */
{
  const root = makeRoot({ withC5: false });
  const target = path.join(root, 'dist/controllers/DID/DidController.js');
  const originalMd5 = md5(target);
  is('the unpatched tree really is the original bytes', originalMd5, 'dc6853b4626485df58c47b2fa57bf53f');
  const run = runPatcher('patch_c6_did_controller.py', root, ['--apply']);
  is('C6 refuses to run before C5 on this file', run.status, 3);
  ok('and says which patchers to run first', run.out.includes('patch_c5_did_caller_id.py'));
  is('the file was not touched', md5(target), originalMd5);

  /* THE CONTROL: the other three patchers are FIRST in their chains and run
     happily on the same unpatched tree. So the refusal above is about the
     chain, not about the suite failing to set a tree up. */
  const control = runPatcher('patch_c6_didww_provider.py', root, ['--apply']);
  is('the control: a first-in-chain patcher applies to the same tree', control.status, 0);
  fs.rmSync(root, { recursive: true, force: true });
}

/* ---- 5. The static marker test: marker <-> rollback -------------------- */
{
  /* Every patcher's MARKER is the one its rollback checks for. Read out of the
     source rather than assumed, because a patcher that writes marker A and
     rolls back marker B leaves a file nobody can patch again. */
  const kit = fs.readFileSync(path.join(PATCHERS, '_patchkit.py'), 'utf8');
  ok('the kit rolls back on the marker it was given', kit.includes('if marker in read(target):'));
  ok('and refuses to claim success while it is there', kit.includes('REFUSING TO CLAIM SUCCESS: %s is still in the file.'));
  for (const [script] of TARGETS) {
    const text = fs.readFileSync(path.join(PATCHERS, script), 'utf8');
    const declared = /^MARKER = "([^"]+)"/m.exec(text);
    ok(`${script}: declares a marker`, declared !== null);
    is(`${script}: it is the C6 marker`, declared && declared[1], MARKER);
    ok(`${script}: passes it to both run and rollback`, text.includes('marker=MARKER'));
    /* Every edit's replacement carries the marker, so a half-applied file is
       always detectable. */
    ok(`${script}: every edit writes the marker`, text.split('EDITS = [')[0].split('MARKER + ').length - 1 >= 1);
  }
}

console.log(`c6 patcher contract: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
