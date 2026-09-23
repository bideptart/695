#!/usr/bin/env node
/* THE COMPLETENESS CHECK for scripts/prove-deploy-chains.sh.
 *
 * WHAT IT ANSWERS. Not "did every hop I wrote down land where I said", which
 * is what the rest of that script answers, but "is the list of hops I wrote
 * down the list the ORDER asks for". Twice on 22 September 2026 the answer was
 * no and the proof was green anyway: c6b/user-controller, then
 * d6-menu-delete-keeps-routing, which writes TWO live controllers and had a
 * row for neither.
 *
 *   node scripts/check-deploy-order-complete.cjs \
 *        <deploy-order.json> <ladder.tsv> <labels.txt> <replica> <original> <logs>
 *
 * ladder.tsv  label \t rel \t before \t after, one line per hop, as the run made
 *             them. `rel` is the path under the replica, e.g.
 *             default-api/dist/routers/tenantRoute.js
 * labels.txt  every label the run drove, hops and refusals alike, one per line.
 * replica     the FULLY PATCHED tree, before section 6 rolls it back.
 * original    the untouched copy the replica was built from.
 * logs        the run's log directory, for `exercised_in_log`.
 *
 * It prints PASS/FAIL lines in the caller's format and, last, a line
 * `RESULT pass=<n> fail=<n>` the caller folds into its own counters.
 */

const fs = require('fs');
const path = require('path');
const { derive } = require('./derive-patcher-targets.cjs');

const [orderFile, ladderFile, labelsFile, replica, original, logs] = process.argv.slice(2);
if (!logs) {
  console.error('usage: check-deploy-order-complete.cjs <order.json> <ladder.tsv> <labels.txt> <replica> <original> <logs>');
  process.exit(2);
}

const ROOT = path.resolve(__dirname, '..');
const ORDER = JSON.parse(fs.readFileSync(orderFile, 'utf8'));

let pass = 0;
let fail = 0;
const check = (what, expected, got) => {
  if (String(expected) === String(got)) {
    console.log(`    PASS  ${what.padEnd(56)} ${got}`);
    pass += 1;
  } else {
    console.log(`    FAIL  ${what.padEnd(56)} expected ${expected}, got ${got}`);
    fail += 1;
  }
};

/* Where each service's files sit under the replica. The keys are the `service`
 * values in deploy-order.json; a service with no prefix here is one this run
 * builds no replica for. */
const PREFIX = {
  'default-api': 'default-api/dist',
  'tenant-api': 'tenant-api/dist',
  'socket-api': 'socket-api/dist',
  'crm-integration-api': 'crm-integration-api/dist',
  'esl-manager': 'esl-manager/lib',
  'fs-xml-api': 'fs-xml-api',
  'chat-api': 'log-fixes/chat-api/dist',
  'log-fix-default-api': 'log-fixes/default-api/dist',
};

const ladder = fs.readFileSync(ladderFile, 'utf8').split('\n')
  .map((line) => line.split('\t'))
  .filter((parts) => parts.length === 4)
  .map(([label, rel, before, after]) => ({ label, rel, before, after }));
const ladderRels = new Set(ladder.map((row) => row.rel));
const labels = new Set(
  fs.readFileSync(labelsFile, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean),
);

const md5 = (file) => {
  if (!fs.existsSync(file)) return 'absent';
  return require('crypto').createHash('md5').update(fs.readFileSync(file)).digest('hex');
};

console.log('  Every package in docs/deploy-order.json must have been driven by this run,');
console.log('  and every live file its own source names must have a ladder row or a');
console.log('  written-down reason. The file list is derived from the patcher, never');
console.log('  from a document: a document that is wrong is the defect being looked for.');
console.log('');

/* Which paths ANY package claims to write. A `reads_only` claim about one of
 * these cannot be verified by "it did not move", because somebody else moved
 * it, so it is reported as unverifiable rather than passed. */
const writtenByAnyone = new Set();
for (const pkg of ORDER.packages) {
  const prefix = PREFIX[pkg.service];
  if (!prefix) continue;
  for (const rel of pkg.ladder || []) writtenByAnyone.add(`${prefix}/${rel}`);
  for (const rel of Object.keys(pkg.also_written || {})) writtenByAnyone.add(`${prefix}/${rel}`);
}

const notExercised = [];
let unverifiableReads = 0;

for (const pkg of ORDER.packages) {
  const name = pkg.package;

  /* ---- 1. the package tier: was it driven at all? --------------------- */
  if (pkg.not_exercised_why) {
    notExercised.push(pkg);
    check(`${name}: not exercised, and says why in the ORDER`, 'true',
      String(String(pkg.not_exercised_why).trim().length >= 40));
    continue;
  }

  let driven = false;
  for (const label of pkg.exercised_as || []) if (labels.has(label)) driven = true;
  if (!driven && pkg.exercised_in_log) {
    const log = path.join(logs, pkg.exercised_in_log.file);
    driven = fs.existsSync(log)
      && fs.readFileSync(log, 'utf8').includes(pkg.exercised_in_log.needle);
  }
  check(`${name}: exercised by this run`, 'true', String(driven));
  if (!driven) continue;

  /* ---- 2. the file tier: every file the PATCHER names is accounted for - */
  if (!pkg.patcher) {
    check(`${name}: names a patcher the file list can be derived from`, 'true', 'false');
    continue;
  }
  const source = path.join(ROOT, pkg.patcher);
  if (!fs.existsSync(source)) {
    check(`${name}: its patcher is where the ORDER says`, 'true', 'false');
    continue;
  }
  /* Only the three services whose dist really is dist/src/ may count a
     `src/...` string as a live file; everywhere else it is the source twin. */
  const allowSrc = ['socket-api', 'crm-integration-api', 'chat-api'].includes(pkg.service);
  const derived = derive(source, { allowSrc });
  if (derived.length === 0) {
    /* A patcher that names no path takes its target as an argument. That is a
       weakness, not a pass, so it has to be declared in writing. */
    check(`${name}: names no path in its own source, and says so`, 'true',
      String(String(pkg.target_is_an_argument || '').trim().length >= 40));
  }

  const prefix = PREFIX[pkg.service];
  const laddered = new Set(pkg.ladder || []);
  const alsoWritten = pkg.also_written || {};
  const readsOnly = pkg.reads_only || {};

  /* A row THIS package made. Matching on the file alone is not enough: two
     packages write tenantRoute.js and controllers/Tenant/TenantController.js,
     so somebody else's row would have answered for d6's missing one. A hop
     that moves a second file records it as "<label> (<what>)". */
  const ownRels = new Set(
    ladder
      .filter((row) => (pkg.exercised_as || []).some(
        (label) => row.label === label || row.label.startsWith(`${label} (`)))
      .map((row) => row.rel),
  );

  for (const rel of derived) {
    const full = prefix ? `${prefix}/${rel}` : null;
    if (laddered.has(rel)) {
      check(`${name}: ${rel} has a ladder row of its own`, 'true',
        String(full !== null && ownRels.has(full)));
      continue;
    }
    if (rel in alsoWritten) {
      check(`${name}: ${rel} is declared also-written, and says why`, 'true',
        String(String(alsoWritten[rel]).trim().length >= 20));
      if (full) {
        /* and the classification is checked against the bytes, not taken on
           trust: an also-written file must differ from the untouched copy. */
        const now = md5(path.join(replica, full));
        const was = md5(path.join(original, full));
        check(`${name}: ${rel} really did move`, 'true', String(now !== was));
      }
      continue;
    }
    if (rel in readsOnly) {
      check(`${name}: ${rel} is declared read-only, and says why`, 'true',
        String(String(readsOnly[rel]).trim().length >= 20));
      if (full && !writtenByAnyone.has(full)) {
        const now = md5(path.join(replica, full));
        const was = md5(path.join(original, full));
        check(`${name}: ${rel} really was left alone`, 'true', String(now === was));
      } else if (full) {
        console.log(`    NOTE  ${name}: ${rel} read-only claim not verifiable here -`);
        console.log('          another package in the ORDER writes the same file.');
        unverifiableReads += 1;
      }
      continue;
    }
    check(`${name}: ${rel} is a live file with NO ladder row and no reason`, 'classified',
      'UNCLASSIFIED');
  }

  /* A ladder row for a file the patcher does not name is the other direction
     of the same mistake: the document naming a file the package does not. */
  for (const rel of laddered) {
    if (derived.includes(rel)) continue;
    check(`${name}: ${rel} is laddered, and the patcher names it or says why`, 'true',
      String(String(pkg.target_is_an_argument || '').trim().length >= 40));
  }
}

console.log('');
console.log(`  NOT EXERCISED by this run - ${notExercised.length} package(s), each with its reason:`);
for (const pkg of notExercised) {
  console.log(`    ${pkg.step.padEnd(4)} ${pkg.package}`);
}
/* An allowance that can grow quietly is not an allowance, it is a hole. */
check('the not-exercised list is the length the ORDER declares',
  ORDER._not_exercised_count, notExercised.length);
if (unverifiableReads) {
  console.log(`  ${unverifiableReads} read-only claim(s) could not be verified by movement.`);
}

console.log('');
console.log(`RESULT pass=${pass} fail=${fail}`);
process.exit(fail === 0 ? 0 : 1);
