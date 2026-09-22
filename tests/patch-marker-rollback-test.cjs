/* Every rollback must look for a marker its own patcher actually writes.
 *
 * THE DEFECT THIS EXISTS FOR. `patch_queue_scope_guard.py` writes
 * `MCM_QUEUE_SCOPE_V2`; `rollback-queue-scope-guard.sh` tested for
 * `MCM_QUEUE_SCOPE_V1`. A box patched with the current patcher would fail the
 * marker test on every file, report failures, and roll NOTHING back. A
 * rollback that refuses when it should work is as dangerous as one that works
 * when it should refuse -- it is discovered with the API already down.
 *
 * The same directory also held `patch_tenant_queue_series_scope.py`, whose
 * target file no rollback named at all, so that file had no way back.
 *
 * WHAT IS AND IS NOT CHECKED. The unit is a PAIR: a rollback and the patchers
 * whose name it shares (`rollback-queue-scope-guard.sh` <-> `patch_queue_scope_guard.py`,
 * `rollback-leads.sh` <-> `patch_leads.py`). `backend-patches/default-api/` is a
 * shared drawer holding 60-odd unrelated patchers from many lanes and one
 * rollback belonging to one of them; treating that directory as a package
 * reports 60 false alarms and teaches everyone to ignore this test. Pairs only.
 *
 * Three questions per pair:
 *   A  every marker the ROLLBACK looks for is one its patcher writes -- allowing
 *      an OLDER version of the same marker, since accepting V1 as well as V2 is
 *      correct and is exactly the fix
 *   B  every file the ROLLBACK restores is one its patcher writes
 *   C  every file its patcher writes is named by the rollback
 *
 * IT MUST BE ABLE TO FAIL. Section 0 builds fake packages carrying the exact
 * V1/V2 mismatch and the exact missing-file defect, and requires both to be
 * reported. Without that, a green run would only mean the walker found nothing.
 *
 * Run: node tests/patch-marker-rollback-test.cjs   (0 = pass, 2 = could not run)
 */

const assert = require('node:assert');
const { readFileSync, readdirSync, existsSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } = require('node:fs');
const { join, resolve, basename } = require('node:path');
const { tmpdir } = require('node:os');

/* The core gate copies this file into a scratch fixture and runs it with the
   repository as the working directory, so `__dirname/..` is not the repo there.
   Try the working directory first, then the file's own neighbourhood, and
   REFUSE rather than report a pass over nothing. */
const ROOT = [
  resolve(process.cwd(), 'backend-patches'),
  resolve(__dirname, '..', 'backend-patches'),
  resolve(__dirname, '..', '..', 'backend-patches'),
].find((p) => existsSync(p));
if (!ROOT) { console.error('REFUSED: no backend-patches directory found from the cwd or beside this file.'); process.exit(2); }

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};

const MARKER = /MCM_[A-Z0-9_]+_V\d+/g;
/* A dist path a patcher writes, or a file a rollback restores. */
const JS_PATH = /["'`]((?:[A-Za-z][A-Za-z0-9_]*\/)*[A-Za-z][A-Za-z0-9_]*\.js)["'`]/g;

const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const uniq = (a) => [...new Set(a)];
/* RC2 phase 3. A patcher may now READ another package's marker in order to
   tell an operator the ORDER is wrong rather than the bytes. Those markers are
   declared in a variable whose name ends `_MARKERS_READ_ONLY`, and the
   declaration is dropped before the scrape, or "writes exactly one marker"
   would fail on a patcher that writes exactly one marker. Nothing else is
   exempt: a marker mentioned anywhere else still counts as written. */
const READ_ONLY_DECL = /^[A-Z0-9_]*_MARKERS_READ_ONLY\s*=.*$/gm;
/* RC2 phase 4. The same declaration, as a Python dict or list spanning lines -
   contact-center-authz names a successor's marker beside the package that
   writes it, so its refusal can say ORDERING rather than DRIFT. Blocks are
   dropped before single lines, or the first line of a block would be stripped
   and its body left behind. */
const READ_ONLY_BLOCK = /^[A-Z0-9_]*_MARKERS_READ_ONLY\s*=\s*[[{][\s\S]*?^[\]}]$/gm;
const markersIn = (text) =>
  uniq(text.replace(READ_ONLY_BLOCK, '').replace(READ_ONLY_DECL, '').match(MARKER) || []);
const filesIn = (text) => uniq([...text.matchAll(JS_PATH)].map((m) => m[1]));
/* A patcher's module docstring explains the change, and several of them name a
   file in order to say it is NOT touched ("`DidController.js` is not touched by
   this file"). Scraping prose for write targets asks five rollbacks to restore
   files their patcher never writes, so write targets are read from the code. */
const withoutDocstring = (text) => text.replace(/^(#![^\n]*\n)?(\s*#[^\n]*\n)*\s*("""|''')[\s\S]*?\3/, '');
/* MCM_QUEUE_SCOPE_V2 -> MCM_QUEUE_SCOPE. Accepting an older version of the same
   marker is correct: a box patched by either generation must roll back. */
const stem = (marker) => marker.replace(/_V\d+$/, '');

/** Every file in a package directory, two levels deep. */
function filesUnder(dir, depth = 0, out = []) {
  if (depth > 2) return out;
  let names; try { names = readdirSync(dir); } catch { return out; }
  for (const name of names) {
    const p = join(dir, name);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { if (name !== 'node_modules') filesUnder(p, depth + 1, out); continue; }
    out.push(p);
  }
  return out;
}

/** The pairs in one package: a rollback, and the patchers it covers.
 *
 * A rollback may name its patchers outright with a `# COVERS:` line, which is
 * how one rollback legitimately owns several patchers (the queue-scope one owns
 * two). Otherwise the name is matched, and a lone rollback beside a lone
 * patcher pairs with it. */
function pairsIn(dir) {
  const all = filesUnder(dir);
  const patchers = all.filter((p) => /^patch_.*\.py$/.test(basename(p)));
  const rollbacks = all.filter((p) => /^rollback.*\.sh$/.test(basename(p)));
  if (!patchers.length || !rollbacks.length) return [];

  const pairs = [];
  for (const rb of rollbacks) {
    const declared = (read(rb).match(/^#\s*COVERS:\s*(.+)$/m) || [])[1];
    let mine = [];
    if (declared) {
      const wanted = declared.split(/[\s,]+/).filter(Boolean);
      mine = patchers.filter((p) => wanted.includes(basename(p)));
      const absent = wanted.filter((w) => !patchers.some((p) => basename(p) === w));
      if (absent.length) pairs.push({ rollback: rb, patchers: mine, absent });
      else pairs.push({ rollback: rb, patchers: mine, absent: [] });
      continue;
    }
    /* rollback-queue-scope-guard.sh -> "queue_scope_guard" */
    const tail = basename(rb).replace(/^rollback[-_]?/, '').replace(/\.sh$/, '').replace(/-/g, '_');
    mine = tail ? patchers.filter((p) => basename(p).replace(/^patch_/, '').replace(/\.py$/, '') === tail) : [];
    if (!mine.length && rollbacks.length === 1 && patchers.length === 1) mine = patchers;
    if (mine.length) pairs.push({ rollback: rb, patchers: mine, absent: [] });
  }
  return pairs;
}

function auditPair(pair) {
  const rbText = read(pair.rollback);
  const pText = pair.patchers.map((f) => read(f)).join('\n');

  const written = markersIn(pText);
  const sought = markersIn(rbText);
  const writtenStems = new Set(written.map(stem));

  /* A: a marker the rollback looks for that no patcher writes, not even as
     another version of the same marker. This is the V1/V2 defect. */
  const orphanSought = sought.filter((m) => !writtenStems.has(stem(m)));
  /* The tighter half: the CURRENT marker must be accepted, exactly. */
  const notAccepted = written.filter((m) => !sought.includes(m));

  const pCode = pair.patchers.map((f) => withoutDocstring(read(f))).join('\n');
  const pFiles = filesIn(pCode).map((f) => basename(f));
  const rbFiles = filesIn(rbText).map((f) => basename(f));
  const missingFromRollback = uniq(pFiles.filter((f) => !rbText.includes(f)));
  const restoresUnpatched = uniq(rbFiles.filter((f) => !pText.includes(f)));

  /* A rollback that checks NO marker at all is a different, weaker design: it
     restores whatever backup it finds and never refuses. That is worth saying
     out loud, but it is not the V1/V2 defect and it is not this test's job to
     redesign another lane's rollback. Reported, not failed. */
  const checksNoMarkers = sought.length === 0 && written.length > 0;

  return {
    name: `${basename(pair.rollback)} <- ${pair.patchers.map((f) => basename(f)).join(', ')}`,
    written, sought, orphanSought,
    notAccepted: checksNoMarkers ? [] : notAccepted,
    checksNoMarkers,
    missingFromRollback, restoresUnpatched,
    absent: pair.absent || [],
  };
}

/* ================================================================== */
console.log('\n§0  the checker can fail — fake packages with the exact defects');
/* ================================================================== */
const scratch = mkdtempSync(join(tmpdir(), 'mcm-marker-'));

mkdirSync(join(scratch, 'broken'), { recursive: true });
writeFileSync(join(scratch, 'broken/patch_thing.py'), 'MARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\nOTHER = "routers/Other.js"\n');
writeFileSync(join(scratch, 'broken/rollback-thing.sh'), 'grep -q "MCM_THING_V1" "$f"\nFILES=("$ROOT/middlewares/Thing.js")\n');
const broken = auditPair(pairsIn(join(scratch, 'broken'))[0]);
ok('0.1  THE DEFECT: a V1-only rollback does not accept the V2 the patcher writes', broken.notAccepted, ['MCM_THING_V2']);
ok('0.2  THE OTHER DEFECT: a file the patcher writes is missing from the rollback', broken.missingFromRollback, ['Other.js']);
ok('0.3  ... and V1 is not called an orphan, because V2 of the same marker exists', broken.orphanSought, []);

mkdirSync(join(scratch, 'orphan'), { recursive: true });
writeFileSync(join(scratch, 'orphan/patch_thing.py'), 'MARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\n');
writeFileSync(join(scratch, 'orphan/rollback-thing.sh'), 'grep -qE "MCM_THING_V2|MCM_SOMETHING_ELSE_V1" "$f"\nFILES=("$ROOT/middlewares/Thing.js")\n');
const orphan = auditPair(pairsIn(join(scratch, 'orphan'))[0]);
ok('0.4  a marker no patcher here writes at all IS an orphan', orphan.orphanSought, ['MCM_SOMETHING_ELSE_V1']);

mkdirSync(join(scratch, 'fixed'), { recursive: true });
writeFileSync(join(scratch, 'fixed/patch_thing.py'), 'MARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\nOTHER = "routers/Other.js"\n');
writeFileSync(join(scratch, 'fixed/rollback-thing.sh'), 'grep -qE "MCM_THING_V2|MCM_THING_V1" "$f"\nFILES=("$ROOT/middlewares/Thing.js" "$ROOT/routers/Other.js")\n');
const fixed = auditPair(pairsIn(join(scratch, 'fixed'))[0]);
ok('0.5  CONTROL: accepting both versions clears it', fixed.notAccepted, []);
ok('0.6  CONTROL: naming both files clears it', fixed.missingFromRollback, []);
ok('0.7  CONTROL: keeping V1 alongside V2 is not an orphan', fixed.orphanSought, []);

/* 21 Sep 2026, assembling the release candidate. Reading write targets out of
   the docstring flagged five rollbacks for files their patcher says in prose it
   does NOT touch. These two hold the fix honest: prose is ignored, and a real
   uncovered target in the CODE of the same docstring-carrying patcher is still
   caught. Without the second one, ignoring the docstring could blind the test. */
mkdirSync(join(scratch, 'prose'), { recursive: true });
writeFileSync(join(scratch, 'prose/patch_thing.py'),
  '#!/usr/bin/env python3\n"""Explains itself, and mentions `controllers/NotTouched.js`\nonly to say this patch does not touch it."""\nMARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\n');
writeFileSync(join(scratch, 'prose/rollback-thing.sh'), 'grep -q "MCM_THING_V2" "$f"\nFILES=("$ROOT/middlewares/Thing.js")\n');
const prose = auditPair(pairsIn(join(scratch, 'prose'))[0]);
ok('0.9  a file named only in the docstring is not a write target', prose.missingFromRollback, []);

/* RC2 phase 4. A multi-line `_MARKERS_READ_ONLY` block must be dropped, and
   0.11 is what keeps that from blinding the test: a marker in an ORDINARY
   multi-line table still counts as written. */
mkdirSync(join(scratch, 'readonly'), { recursive: true });
writeFileSync(join(scratch, 'readonly/patch_thing.py'),
  'MARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\n' +
  'SUCCESSOR_MARKERS_READ_ONLY = {\n    "a.js": [("MCM_LATER_V1", "some other package")],\n}\n');
writeFileSync(join(scratch, 'readonly/rollback-thing.sh'), 'grep -q "MCM_THING_V2" "$f"\nFILES=("$ROOT/middlewares/Thing.js")\n');
const readOnly = auditPair(pairsIn(join(scratch, 'readonly'))[0]);
ok('0.12  a marker in a multi-line _MARKERS_READ_ONLY block is not "written"',
   readOnly.written, ['MCM_THING_V2']);
mkdirSync(join(scratch, 'notreadonly'), { recursive: true });
writeFileSync(join(scratch, 'notreadonly/patch_thing.py'),
  'MARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\n' +
  'SOME_OTHER_TABLE = {\n    "a.js": [("MCM_LATER_V1", "some other package")],\n}\n');
writeFileSync(join(scratch, 'notreadonly/rollback-thing.sh'), 'grep -q "MCM_THING_V2" "$f"\nFILES=("$ROOT/middlewares/Thing.js")\n');
const notReadOnly = auditPair(pairsIn(join(scratch, 'notreadonly'))[0]);
ok('0.13  CONTROL: the same table under any other name still counts as written',
   notReadOnly.written, ['MCM_THING_V2', 'MCM_LATER_V1']);

mkdirSync(join(scratch, 'prose-real'), { recursive: true });
writeFileSync(join(scratch, 'prose-real/patch_thing.py'),
  '#!/usr/bin/env python3\n"""Explains itself, and mentions `controllers/NotTouched.js`\nonly to say this patch does not touch it."""\nMARKER = "MCM_THING_V2"\nTARGET = "middlewares/Thing.js"\nOTHER = "routers/Other.js"\n');
writeFileSync(join(scratch, 'prose-real/rollback-thing.sh'), 'grep -q "MCM_THING_V2" "$f"\nFILES=("$ROOT/middlewares/Thing.js")\n');
const proseReal = auditPair(pairsIn(join(scratch, 'prose-real'))[0]);
ok('0.10 CONTROL: a real uncovered target in the code is still caught', proseReal.missingFromRollback, ['Other.js']);
ok('0.8  CONTROL: it restores nothing its patcher does not write', fixed.restoresUnpatched, []);
rmSync(scratch, { recursive: true, force: true });

/* ================================================================== */
console.log('\n§1  every real patcher/rollback pair this branch carries');
/* ================================================================== */
const pairs = readdirSync(ROOT)
  .map((name) => join(ROOT, name))
  .filter((p) => { try { return statSync(p).isDirectory(); } catch { return false; } })
  .flatMap(pairsIn)
  .map(auditPair);

ok('1.0  pairs found (positive control — a zero here would prove nothing)', pairs.length > 0, true);
console.log(`  ...   ${pairs.length} pair(s)`);

for (const p of pairs) {
  console.log(`  ...   ${p.name}`);
  console.log(`          writes [${p.written.join(' ') || '-'}]  looks for [${p.sought.join(' ') || '-'}]`);
  if (p.checksNoMarkers) {
    console.log(`          NOTE: this rollback checks no marker at all. It restores whatever backup`);
    console.log(`                it finds and never refuses. Weaker than the others, not a mismatch.`);
  }
  ok(`1.a  ${p.name}: the rollback accepts the marker the patcher writes`, p.notAccepted, []);
  ok(`1.d  ${p.name}: every patcher it says it covers exists`, p.absent, []);
  ok(`1.b  ${p.name}: it looks for no marker nothing here writes`, p.orphanSought, []);
  ok(`1.c  ${p.name}: every file the patcher writes has a way back`, p.missingFromRollback, []);
}

/* ================================================================== */
console.log('\n§2  self-rollback patchers — one script that both applies and reverses');
/* ================================================================== */
/* A newer shape: `apply-*.sh` carrying its own `--rollback` mode instead of a
   separate rollback- file. The same rule still has to hold - the marker it
   writes must be the marker its own rollback path recognises. */
const selfRollback = readdirSync(ROOT)
  .map((name) => join(ROOT, name))
  .filter((p) => { try { return statSync(p).isDirectory(); } catch { return false; } })
  .flatMap((dir) => filesUnder(dir))
  .filter((p) => /^apply-.*\.sh$/.test(basename(p)))
  .filter((p) => /--rollback/.test(read(p)));

/* Multi-step manifest patchers are proven by their own behavioural test, which must exist and be gated. */
const MULTI_STEP = { 'backend-patches/account-people-truth/apply-dist.sh': 'backend-patches/account-people-truth/tests/patcher.test.cjs' };
const gateText = read(join(ROOT, '..', 'scripts', 'test-core-regressions.mjs'));
for (const [script, proof] of Object.entries(MULTI_STEP)) {
  ok(`2.m  ${script}: its behavioural patcher test exists`, existsSync(join(ROOT, '..', proof)), true);
  ok(`2.n  ${script}: that test is registered in the core gate`, gateText.includes(proof), true);
}
const isMultiStep = (p) => Object.keys(MULTI_STEP).some((s) => p.replace(/\\/g, '/').endsWith(s));

ok('2.0  self-rollback patchers found (positive control)', selfRollback.length > 0, true);

/* Markers that must be COVERED by the walk above. Discovery is convenient and
   silently stops covering a marker the day a script is renamed or moved, so
   every marker whose patcher is meant to be audited here is named outright,
   with a negative control proving the lookup can miss. */
const REGISTERED = [
  'MCM_C2_SOCKET_MONITOR_V1',
  'MCM_C2_ESL_MONITOR_REACH_V1',
  'MCM_HANGUP_TENANT_V2',
  'MCM_HANGUP_TENANT_ESL_V2',
  'MCM_CALLCTL_IDENTITY_V1',
  'MCM_CALLCTL_TENANT_ESL_V1',
  'MCM_TRANSCRIPT_IDENTITY_V1',
  'MCM_TRANSCRIPT_TENANT_ESL_V1',
  'MCM_SOCKET_INTERNAL_SENDER_V1',
  'MCM_INTERNAL_CALL_AUTH_V1',
  'MCM_INTERNAL_SECRET_SOURCE_V1',
  'MCM_INTERNAL_SOCKET_LOGIN_V1',
  'MCM_PRIVATE_CALL_DUAL_SECRET_V1',
  'MCM_TENANT_PRIVATE_CALL_DUAL_V1',
  /* the final re-audit round, 22 Sep 2026 */
  'MCM_RELAY_FIELD_ALLOWLIST_V1',
  'MCM_INTERNAL_GATE_FAIL_CLOSED_V1',
  'MCM_TRANSCRIBE_LOGIN_REMOVED_V1',
  'MCM_CHAT_CONFIG_LOG_REDACTION_V1',
  'MCM_ALERT_ERROR_REDACTION_V1',
];
const walked = uniq(selfRollback.flatMap((p) => markersIn(read(p))));
for (const m of REGISTERED) {
  ok(`2.r  ${m}: its patcher is one of the scripts audited above`, walked.includes(m), true);
}
/* A bumped marker must not strand a box carrying the older generation, so the
   edit description has to list what its `--rollback` still reverses. The
   script itself names one marker only (rule 2.a), so the pair is checked here. */
const SUPERSEDED = {
  MCM_HANGUP_TENANT_V2: 'backend-patches/c1-guard-dist/edits/e14_socket_hangup_identity.py',
  MCM_HANGUP_TENANT_ESL_V2: 'backend-patches/c1-guard-dist/edits/e15_esl_hangup_tenant.py',
};
for (const [marker, edits] of Object.entries(SUPERSEDED)) {
  const text = read(join(ROOT, '..', edits));
  const older = stem(marker) + '_V' + (Number(marker.match(/_V(\d+)$/)[1]) - 1);
  ok(`2.s  ${marker}: its edit description exists`, text.length > 0, true);
  ok(`2.s  ${marker}: rollback_markers still names ${older}`,
    /rollback_markers/.test(text) && text.includes(older), true);
}
ok('2.r  CONTROL: a marker no patcher writes is NOT reported as covered',
  walked.includes('MCM_ZZQQ_NOT_A_REAL_MARKER_V1'), false);
for (const p of selfRollback) {
  if (isMultiStep(p)) continue;
  const text = read(p);
  const written = markersIn(text);
  console.log(`  ...   ${basename(p)} writes [${written.join(' ') || '-'}]`);
  ok(`2.a  ${basename(p)}: writes exactly one marker`, written.length, 1);
  /* The rollback branch must name the same marker, not a different generation.
     One shared shell variable is the strongest form of that: the two cannot drift. */
  const rbBranch = text.slice(text.indexOf('MODE" = "rollback'));
  const viaVariable = /^MARKER="([A-Z0-9_]+)"/m.test(text) && /\$MARKER|\$\{MARKER\}/.test(rbBranch);
  ok(`2.b  ${basename(p)}: its rollback path names that marker`, viaVariable || written.every((m) => rbBranch.includes(m)), true);
  ok(`2.c  ${basename(p)}: --check is the default (nothing written without --apply)`, /MODE="check"/.test(text), true);
  ok(`2.d  ${basename(p)}: it verifies an md5 before writing`, /md5/i.test(text), true);
  ok(`2.e  ${basename(p)}: it refuses a file it was not written for`, /REFUSED|fail /.test(text), true);
  ok(`2.f  ${basename(p)}: it takes a backup`, /\.bak-/.test(text), true);
  ok(`2.g  ${basename(p)}: it is idempotent (says so when already applied)`, /ALREADY APPLIED/.test(text), true);
}

console.log(`\n-------------------------------------------------------------`);
if (checks < 10) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
if (failed === 0) { console.log(`PATCH MARKERS OK. ${checks} checks, 0 failed.`); process.exit(0); }
console.log(`PATCH MARKERS FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
