'use strict';
// S0-8: the refusal paths of scripts/deploy-frontend.sh, exercised for real.
//
// Everything runs inside a throwaway git repository with rsync, curl, sudo and
// ssh stubbed on PATH. No live host is contacted and the real live tree is never
// named. The rsync stub is the proof: it writes a file when it is called, and
// every refusal case asserts that file is absent.
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-guard-'));
const repo = path.join(scratch, 'repo');
const bin = path.join(scratch, 'bin');
const lock = path.join(scratch, 'mcm-deploy.lock');
const rsyncLog = path.join(scratch, 'rsync-ran');

fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true });
fs.mkdirSync(bin, { recursive: true });
for (const name of ['deploy-frontend.sh', 'with-deploy-lock.sh']) {
  fs.copyFileSync(path.join(root, 'scripts', name), path.join(repo, 'scripts', name));
}

function stub(name, body) {
  const file = path.join(bin, name);
  fs.writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  fs.chmodSync(file, 0o755);
}
stub('rsync', `echo "$@" >> "${rsyncLog}"\nexit 0`);
stub('curl', 'exit 0');
stub('ssh', 'echo "ssh stub refused"; exit 1');
stub('sudo', 'shift_args=(); for a in "$@"; do case "$a" in --preserve-env=*) ;; *) shift_args+=("$a") ;; esac; done\nexec "${shift_args[@]}"');

const git = (args, cwd = repo) => spawnSync('git', args, { cwd, encoding: 'utf8' });
git(['init', '-q', '-b', 'main']);
git(['config', 'user.email', 'test@example.invalid']);
git(['config', 'user.name', 'deploy guard test']);
git(['add', 'scripts/deploy-frontend.sh', 'scripts/with-deploy-lock.sh']);
git(['commit', '-q', '-m', 'fixture']);
const head = git(['rev-parse', 'HEAD']).stdout.trim();
git(['update-ref', 'refs/remotes/origin/main', head]);

const env = (extra) => ({
  ...process.env,
  PATH: `${bin}:${process.env.PATH}`,
  MCM_SITE: 'http://127.0.0.1:1',
  MCM_API: 'http://127.0.0.1:1',
  MCM_WORKLOG: path.join(scratch, 'worklog'),
  MCM_BUILD: path.join(scratch, 'empty-build'),
  MCM_DEPLOY_LOCK: lock,
  MCM_DEPLOY_LOCK_FILE: lock,
  ...extra,
});

function deploy(args, extra) {
  if (fs.existsSync(rsyncLog)) fs.unlinkSync(rsyncLog);
  const r = spawnSync('bash', [path.join(repo, 'scripts', 'deploy-frontend.sh'), ...args], {
    cwd: repo, encoding: 'utf8', env: env(extra),
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, rsyncRan: fs.existsSync(rsyncLog) };
}

const breadcrumb = () => fs.writeFileSync(`${lock}.inprogress`, 'pid:     1\ncommand: test\n');
const noBreadcrumb = () => { if (fs.existsSync(`${lock}.inprogress`)) fs.unlinkSync(`${lock}.inprogress`); };
const dirty = () => fs.writeFileSync(path.join(repo, 'scripts', 'deploy-frontend.sh'),
  `${fs.readFileSync(path.join(repo, 'scripts', 'deploy-frontend.sh'), 'utf8')}\n# dirtied by the test\n`);
const clean = () => git(['checkout', '--', 'scripts/deploy-frontend.sh']);

// 1. --apply without the lock wrapper's marker.
noBreadcrumb();
let r = deploy(['--apply'], { MCM_DEPLOY_LOCK_HELD: '' });
assert.strictEqual(r.status, 1, 'no lock must refuse');
assert.ok(/must go through the deploy lock/.test(r.out), r.out.slice(-400));
assert.strictEqual(r.rsyncRan, false, 'rsync must not have run');

// 2. Marker set but no wrapper actually holding the lock.
r = deploy(['--apply'], { MCM_DEPLOY_LOCK_HELD: '4242' });
assert.strictEqual(r.status, 1, 'a stale marker must refuse');
assert.ok(/no wrapper is holding this lock/.test(r.out), r.out.slice(-400));
assert.strictEqual(r.rsyncRan, false);

// 3. Locked, but the working tree is dirty.
breadcrumb();
dirty();
r = deploy(['--apply'], { MCM_DEPLOY_LOCK_HELD: '4242' });
assert.strictEqual(r.status, 1, 'a dirty tree must refuse');
assert.ok(/uncommitted changes/.test(r.out), r.out.slice(-400));
assert.strictEqual(r.rsyncRan, false);
clean();

// 4. Locked and clean, but HEAD is not origin/main.
git(['update-ref', 'refs/remotes/origin/main', '0000000000000000000000000000000000000000'], repo);
git(['commit', '-q', '--allow-empty', '-m', 'ahead of main']);
r = deploy(['--apply'], { MCM_DEPLOY_LOCK_HELD: '4242' });
assert.strictEqual(r.status, 1, 'a branch that is not origin/main must refuse');
assert.ok(/is not origin\/main|origin\/main is/.test(r.out), r.out.slice(-400));
assert.strictEqual(r.rsyncRan, false);

// 5. THE CONTROL. Same run, --allow-branch typed: step 0 has to let it past, or
// the four refusals above prove nothing. It then stops at step 1 for want of a
// build, which is exactly how far this test is willing to let a deploy get.
dirty();
r = deploy(['--apply', '--allow-branch'], { MCM_DEPLOY_LOCK_HELD: '4242' });
assert.ok(/--allow-branch: publishing a dirty tree anyway/.test(r.out), 'control failed at the dirty check');
assert.ok(/--allow-branch: publishing .*which is not origin\/main/.test(r.out), 'control failed at the branch check');
assert.ok(/no .*index\.html/.test(r.out), `control should reach step 1: ${r.out.slice(-400)}`);
assert.strictEqual(r.rsyncRan, false, 'no build, so still no rsync');
clean();

// 6. Report-only needs no lock at all - it changes nothing.
r = deploy([], { MCM_DEPLOY_LOCK_HELD: '' });
assert.ok(/report only - these three refusals apply to --apply/.test(r.out), r.out.slice(-400));
assert.ok(!/must go through the deploy lock/.test(r.out));
assert.strictEqual(r.rsyncRan, false);

// 7. The wrapper really exports the marker the script looks for.
const probe = path.join(scratch, 'probe.sh');
fs.writeFileSync(probe, '#!/usr/bin/env bash\necho "HELD=[${MCM_DEPLOY_LOCK_HELD:-}] FILE=[${MCM_DEPLOY_LOCK_FILE:-}]"\n');
fs.chmodSync(probe, 0o755);
noBreadcrumb();
const wrapped = spawnSync('bash', [path.join(repo, 'scripts', 'with-deploy-lock.sh'), '--', 'bash', probe], {
  cwd: repo, encoding: 'utf8', env: env({}),
});
const wrappedOut = `${wrapped.stdout}${wrapped.stderr}`;
assert.ok(/HELD=\[[0-9]+\]/.test(wrappedOut), `the wrapper must export a pid: ${wrappedOut}`);
assert.ok(wrappedOut.includes(`FILE=[${lock}]`), `the wrapper must export its lock file: ${wrappedOut}`);

// 8. Two at once: the second is refused with 9, which is what the lock is for.
const slow = path.join(scratch, 'slow.sh');
fs.writeFileSync(slow, '#!/usr/bin/env bash\nsleep 3\n');
fs.chmodSync(slow, 0o755);
const first = spawnSync('bash', ['-c',
  `bash ${repo}/scripts/with-deploy-lock.sh -- bash ${slow} & echo $!; sleep 1; ` +
  `bash ${repo}/scripts/with-deploy-lock.sh -- bash -c 'echo SECOND RAN'; echo "SECOND_EXIT=$?"; wait`,
], { cwd: repo, encoding: 'utf8', env: env({}) });
const concurrentOut = `${first.stdout}${first.stderr}`;
assert.ok(/SECOND_EXIT=9/.test(concurrentOut), `the second deploy must be refused with 9: ${concurrentOut}`);
assert.ok(!/SECOND RAN/.test(concurrentOut), 'the second deploy must not have run');

fs.rmSync(scratch, { recursive: true, force: true });
console.log('deploy guard: lock, dirty tree and off-main all refuse; --allow-branch control passes; rsync never ran.');
