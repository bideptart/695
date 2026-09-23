#!/usr/bin/env node
// Every file an MD5SUMS names under a live-bytes folder must be TRACKED by git.
//
// WHY THIS EXISTS. The bare `dist` rule in .gitignore hid the dated reads of
// 181 three separate times. Each time the fix was another per-service negation,
// and each time the next new service or dated read was hidden again. The last
// one was live-bytes/20260922-0000/chat-api/dist, which run-lifecycle.sh needs
// and which existed only on the disk of the agent that wrote it - the exact
// failure mode this project nearly lost five services to.
//
// A .gitignore negation is not self-checking. This is the check.
//
// The md5 itself is deliberately NOT asserted. Every committed replica of
// socket-api's bundle is REDACTED with a same-length placeholder, so its md5 is
// not the live md5 the MD5SUMS records, and asserting it would fail on exactly
// the files the redaction was for. Tracked-ness is the property at issue here.
//
// Exit 0 all entries tracked, 1 something is untracked, 2 nothing was checked.

'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
const check = (name, want, got) => {
  if (String(want) === String(got)) { console.log('    PASS  ' + name.padEnd(62) + ' ' + got); pass++; }
  else { console.log('    FAIL  ' + name.padEnd(62) + ' expected ' + want + ', got ' + got); fail++; }
};

const git = (args) => execFileSync('git', ['-C', root].concat(args), { encoding: 'utf8', maxBuffer: 64 << 20 });

// Everything git is tracking, as a set of repo-relative paths.
const tracked = new Set(git(['ls-files']).split('\n').filter(Boolean));
check('git ls-files returned a tracked set', true, tracked.size > 100);

// The MD5SUMS files in scope: any under a live-bytes* folder in backend-patches.
const sums = git(['ls-files', 'backend-patches'])
  .split('\n')
  .filter((f) => path.basename(f) === 'MD5SUMS')
  .filter((f) => f.split('/').some((seg) => seg.startsWith('live-bytes')));

if (sums.length === 0) {
  console.error('REFUSED: no MD5SUMS under a live-bytes folder was found at all.');
  process.exit(2);
}
console.log('  MD5SUMS files in scope: ' + sums.length);

// An entry's path is written relative to one of several bases, and different
// bases appear inside the SAME file. Try each, in order of specificity.
function bases(sumFile) {
  const dir = path.dirname(sumFile);
  const out = [dir];
  // the package root: the directory that CONTAINS the live-bytes folder
  const segs = dir.split('/');
  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i].startsWith('live-bytes')) { out.push(segs.slice(0, i).join('/')); break; }
  }
  out.push(''); // repo root
  return out;
}

// Some MD5SUMS are a manifest of a tracked ARCHIVE rather than of loose files -
// c12-service-half ships default-api's 156-file dist closure as one .tgz. The
// bytes are tracked either way, which is what this test is about, so the
// archive's member list counts as tracked too.
const archiveMembers = new Map();
function membersFor(sumFile) {
  const dir = path.dirname(sumFile);
  if (archiveMembers.has(dir)) return archiveMembers.get(dir);
  const set = new Set();
  for (const f of tracked) {
    if (path.dirname(f) !== dir) continue;
    if (!/\.(tgz|tar\.gz)$/.test(f)) continue;
    try {
      execFileSync('tar', ['-tzf', path.join(root, f)], { encoding: 'utf8', maxBuffer: 64 << 20 })
        .split('\n').filter(Boolean).forEach((m) => set.add(m.replace(/^\.\//, '').replace(/\/$/, '')));
    } catch { /* an unreadable archive is caught by the assertion, not here */ }
  }
  archiveMembers.set(dir, set);
  return set;
}

function resolves(sumFile, rel) {
  const clean = rel.replace(/^\.\//, '');
  for (const b of bases(sumFile)) {
    const p = b ? b + '/' + clean : clean;
    if (tracked.has(p)) return p;
  }
  const inArchive = membersFor(sumFile);
  if (inArchive.has(clean)) return path.dirname(sumFile) + ' (in a tracked archive): ' + clean;
  return null;
}

function entries(sumFile) {
  return fs.readFileSync(path.join(root, sumFile), 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => l.match(/^([0-9a-f]{32})\s+(.+)$/))
    .filter(Boolean)
    .map((m) => ({ md5: m[1], rel: m[2] }));
}

let total = 0;
const untracked = [];
for (const s of sums) {
  for (const e of entries(s)) {
    total++;
    if (!resolves(s, e.rel)) untracked.push(s + '  ->  ' + e.rel);
  }
}
console.log('  entries checked: ' + total);
check('at least one entry was actually checked', true, total > 0);

if (untracked.length) {
  console.log('');
  console.log('  UNTRACKED - an MD5SUMS names a file git is not carrying:');
  for (const u of untracked) console.log('    ' + u);
  console.log('');
  console.log('  This is almost always the bare `dist` rule in .gitignore.');
  console.log('  Add a negation, then `git add -f` the file, then re-run.');
}
check('every MD5SUMS entry names a tracked file', 0, untracked.length);

// THE CONTROL. A zero above proves nothing until the same resolver, on the same
// files, REPORTS a name that is known not to be tracked.
const planted = 'this-file-is-not-tracked-control.js';
check('the control: a planted name resolves to nothing',
  null, resolves(sums[0], planted));
// and the opposite control: a name that IS tracked must resolve.
const known = 'scripts/prove-deploy-chains.sh';
check('the control: a name that IS tracked resolves',
  true, resolves(sums[0], known) !== null);

console.log('');
console.log('  passed: ' + pass + '   failed: ' + fail);
process.exit(fail === 0 ? 0 : 1);
