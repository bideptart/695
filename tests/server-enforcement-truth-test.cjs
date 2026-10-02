#!/usr/bin/env node
/* The screen may not claim more enforcement than was measured on 181.
 *
 * PE-7-a: the Roles sentence said seven areas were "being checked", and five of
 * them refuse nobody. The fix was to DERIVE every label from a census of the
 * live dist instead of writing it by hand. This test is what makes that binding:
 * it re-derives every number and every label in src/lib/server-enforcement-truth.ts
 * from the fixture, and fails if an area is called "refused" without an
 * enforce-mode route to cite.
 *
 * The fixture is a byte-identical copy of the api-guard lane's generated census
 * (see backend-patches/account-people-truth/fixtures/PROVENANCE.md). Its md5 is
 * asserted first: a label derived from bytes that have drifted proves nothing.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FIXTURE = path.join(
  ROOT,
  'backend-patches/account-people-truth/fixtures/live-dist-routes-20260921.json',
);
const FIXTURE_MD5 = '16bbdf999afa4dbdbd1264ab91f5253f';
const MODULE = path.join(ROOT, 'src/lib/server-enforcement-truth.ts');

let passed = 0;
let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${error.message}`);
  }
};

/* ---- 1. the fixture is the bytes we measured ----------------------------- */

const raw = fs.readFileSync(FIXTURE);
check('1.1 fixture md5 matches PROVENANCE.md', () => {
  const md5 = crypto.createHash('md5').update(raw).digest('hex');
  assert.strictEqual(md5, FIXTURE_MD5, `fixture md5 is ${md5}`);
});

const census = JSON.parse(raw.toString('utf8'));
check('1.2 fixture carries its own provenance', () => {
  assert.ok(/104\.194\.8\.181/.test(census._source), '_source must name the host');
  assert.ok(census._unit, '_unit must state what a row counts');
});

/* ---- 2. load the module without a TypeScript toolchain -------------------- */
/* esbuild is already a dependency and scripts/test-core-regressions.mjs bundles
   the same way. A test that needed tsc to run would not run in test:core. */

const OUT = path.join(require('os').tmpdir(), `set-truth-${process.pid}.cjs`);
execFileSync(
  path.join(ROOT, 'node_modules/.bin/esbuild'),
  [MODULE, '--bundle', '--format=cjs', '--platform=node', `--outfile=${OUT}`, '--log-level=error'],
  { cwd: ROOT },
);
const truth = require(OUT);
fs.unlinkSync(OUT);

/* ---- 3. the census numbers are the fixture's, not somebody's memory ------- */

const rows = census.rows;
const enforceRows = rows.filter((r) => r.mode === 'enforce');
const reportRows = rows.filter((r) => r.mode === 'report');
const files = new Set(rows.map((r) => r.file));
const allKeys = new Set();
for (const r of rows) for (const k of r.keys || []) allKeys.add(k);

check('3.1 GUARD_ROWS_TOTAL', () => assert.strictEqual(truth.GUARD_ROWS_TOTAL, rows.length));
check('3.2 GUARD_ROWS_ENFORCE', () =>
  assert.strictEqual(truth.GUARD_ROWS_ENFORCE, enforceRows.length));
check('3.3 GUARD_ROWS_REPORT', () =>
  assert.strictEqual(truth.GUARD_ROWS_REPORT, reportRows.length));
check('3.4 GUARDED_ROUTER_FILES', () => assert.strictEqual(truth.GUARDED_ROUTER_FILES, files.size));
check('3.5 GUARDED_PERMISSION_KEYS', () =>
  assert.strictEqual(truth.GUARDED_PERMISSION_KEYS, allKeys.size));
check('3.6 KEYS_WITH_AN_ENFORCING_SITE', () => {
  const enforcing = new Set();
  for (const r of enforceRows) for (const k of r.keys || []) enforcing.add(k);
  assert.strictEqual(truth.KEYS_WITH_AN_ENFORCING_SITE, enforcing.size);
});
check('3.7 the counts agree with the fixture _counts block', () => {
  assert.strictEqual(census._counts.rows, rows.length);
  assert.strictEqual(census._counts.enforce, enforceRows.length);
  assert.strictEqual(census._counts.report, reportRows.length);
  assert.strictEqual(census._counts.files, files.size);
});

/* ---- 4. the area table covers the fixture exactly ------------------------ */

const areas = truth.PERMISSION_AREAS;
const claimed = [];
for (const a of areas) claimed.push(...a.keys);

check('4.1 every fixture key is in exactly one area', () => {
  const missing = [...allKeys].filter((k) => !claimed.includes(k));
  assert.deepStrictEqual(missing, [], `keys described by no area: ${missing.join(', ')}`);
});
check('4.2 no area claims a key the fixture does not have', () => {
  const extra = claimed.filter((k) => !allKeys.has(k));
  assert.deepStrictEqual(extra, [], `areas name keys not on 181: ${extra.join(', ')}`);
});
check('4.3 no key is claimed by two areas', () => {
  const dupes = claimed.filter((k, i) => claimed.indexOf(k) !== i);
  assert.deepStrictEqual(dupes, [], `claimed twice: ${dupes.join(', ')}`);
});

/* ---- 5. every area's counts are the fixture's ---------------------------- */

const countFor = (keys) => {
  const set = new Set(keys);
  let enforce = 0;
  let report = 0;
  for (const r of rows) {
    if (!(r.keys || []).some((k) => set.has(k))) continue;
    if (r.mode === 'enforce') enforce += 1;
    else report += 1;
  }
  return { enforce, report };
};

for (const area of areas) {
  const real = countFor(area.keys);
  check(`5.${area.id} enforceRows/reportRows match the fixture`, () => {
    assert.strictEqual(area.enforceRows, real.enforce, `${area.id} enforceRows`);
    assert.strictEqual(area.reportRows, real.report, `${area.id} reportRows`);
  });
}

/* ---- 6. THE ONE THAT CLOSES PE-7-a --------------------------------------- */
/* A label of "refused" must have an enforce-mode row behind it and a citation
   naming where. This is the assertion the withdrawn sentence would have failed
   for numbers, campaigns, messaging, video and billing. */

const tableRows = truth.permissionAreaRows();

/* The fixture is the 21 September census. Routes that began to refuse AFTER it
   are not in it, and are written in the module as dated amendments
   (ENFORCEMENT_AMENDMENTS). A label is derived from the census rows plus those,
   so the evidence for a label is the same sum. */
const withAmendments = (areaId, counted) => ({
  enforce: counted.enforce + (truth.ENFORCEMENT_AMENDMENTS || [])
    .filter((entry) => entry.areaId === areaId)
    .reduce((n, entry) => n + entry.enforceRows, 0),
  report: counted.report,
});

for (const row of tableRows) {
  const area = truth.amendedArea(areas.find((a) => a.id === row.id));
  const real = withAmendments(row.id, countFor(area.keys));

  check(`6.${row.id} a "refused" label has a cited enforce-mode route`, () => {
    if (row.status !== 'refused') return;
    assert.ok(real.enforce > 0, `${row.id} is labelled refused with 0 enforce-mode routes on 181`);
    assert.strictEqual(
      real.report,
      0,
      `${row.id} is labelled refused but ${real.report} of its routes only record`,
    );
    assert.ok(row.citation.trim().length > 0, `${row.id} claims refusal and cites nothing`);
    assert.ok(
      area.enforcedVia.length > 0,
      `${row.id} claims refusal with an empty enforcedVia list`,
    );
  });

  check(`6.${row.id} a "recorded" label really has no refusal`, () => {
    if (row.status !== 'recorded') return;
    assert.strictEqual(
      real.enforce,
      0,
      `${row.id} is labelled recorded but ${real.enforce} of its routes refuse`,
    );
    assert.ok(row.citation.trim().length > 0, `${row.id} says recorded and cites nothing`);
  });

  check(`6.${row.id} a "partly" label really is both`, () => {
    if (row.status !== 'partly') return;
    assert.ok(real.enforce > 0 && real.report > 0, `${row.id} is not actually mixed`);
    assert.ok(
      /records only on/.test(row.citation),
      `${row.id} is mixed and does not say where it only records`,
    );
  });
}

/* Control for section 6: the assertion must be capable of failing. A fabricated
   area labelled "refused" with no enforcing route has to be caught, or the six
   checks above prove nothing. */
check('6.CONTROL a fabricated "refused" area with no enforcing route is caught', () => {
  const fake = { id: 'fake', keys: ['billing.action.change_plan'], enforceRows: 0, reportRows: 5 };
  assert.strictEqual(truth.deriveAreaStatus(fake), 'recorded', 'derive must not call this refused');
  const liar = { ...fake, enforceRows: 2 };
  assert.strictEqual(truth.deriveAreaStatus(liar), 'partly', 'enforce+report is partly, not refused');
  const honest = { enforceRows: 2, reportRows: 0 };
  assert.strictEqual(truth.deriveAreaStatus(honest), 'refused', 'derive must still say refused when it is');
});

/* ---- 6b. PE-7-b: an unguarded data route must pull a status DOWN --------- */
/* The census counts route x guard rows, so a route with NO guard contributes no
   row and cannot lower anything. Call reports was labelled "refused by the
   server today" on the strength of eight enforcing rows that all manage report
   SCHEDULES, while every route that returns the calls themselves asks the
   permission tree nothing. */

for (const row of tableRows) {
  const area = areas.find((a) => a.id === row.id);

  check(`6b.${row.id} an "unguarded" label names the routes it means`, () => {
    if (row.status !== 'unguarded') return;
    assert.ok(
      (area.unguardedDataRoutes || []).length > 0,
      `${row.id} is labelled unguarded with an empty unguardedDataRoutes list`,
    );
    for (const route of area.unguardedDataRoutes) {
      assert.ok(row.citation.includes(route), `${row.id} does not cite ${route}`);
    }
  });

  check(`6b.${row.id} an area with an unguarded data route is never "refused"`, () => {
    if ((area.unguardedDataRoutes || []).length === 0) return;
    assert.notStrictEqual(row.status, 'refused', `${row.id} claims refusal over an open side door`);
    assert.notStrictEqual(row.status, 'partly', `${row.id} understates: its data routes have no guard`);
  });
}

check('6b.call_reports is no longer labelled refused', () => {
  const reports = tableRows.find((r) => r.id === 'call_reports');
  assert.strictEqual(reports.status, 'unguarded');
  assert.ok(
    !/refused by the server today/.test(reports.statusWords),
    'call reports must not claim the server refuses anybody for them',
  );
  /* The eight rows are real and still cited — they are just about something
     else, and the citation has to say so rather than drop them. */
  assert.ok(/schedule/i.test(reports.citation), 'the citation must say what the 8 rows actually guard');
});

/* CONTROL for 6b. Without this, "unguarded pulls it down" would also pass on a
   build where the field is ignored and call reports happens to be right for
   some other reason. The SAME object, with and without the list. */
check('6b.CONTROL the unguarded list is what lowers the status, nothing else', () => {
  const wouldBeRefused = { enforceRows: 8, reportRows: 0 };
  assert.strictEqual(
    truth.deriveAreaStatus(wouldBeRefused),
    'refused',
    'control: 8 enforce and 0 report is refused when no data route is open',
  );
  assert.strictEqual(
    truth.deriveAreaStatus({ ...wouldBeRefused, unguardedDataRoutes: ['routers/x.js:1 POST /a'] }),
    'unguarded',
    'one unguarded data route must pull "refused" down on its own',
  );
  /* And it outranks "partly" too, which is the next-worst way to understate. */
  assert.strictEqual(
    truth.deriveAreaStatus({ enforceRows: 3, reportRows: 3, unguardedDataRoutes: ['routers/x.js:1 POST /a'] }),
    'unguarded',
  );
  assert.strictEqual(truth.deriveAreaStatus({ enforceRows: 3, reportRows: 3 }), 'partly');
  /* An empty list is not an absence of one. */
  assert.strictEqual(
    truth.deriveAreaStatus({ ...wouldBeRefused, unguardedDataRoutes: [] }),
    'refused',
  );
});

/* ---- 7. the rendered sentence cannot overstate --------------------------- */

const note = truth.PERMISSIONS_ARE_CHECKED_NOTE;
const refusedLabels = tableRows.filter((r) => r.status === 'refused').map((r) => r.label);
const recordedLabels = tableRows.filter((r) => r.status === 'recorded').map((r) => r.label);

check('7.1 the note names the date and does not say a bare "is enforced"', () => {
  assert.ok(note.includes(truth.ENFORCEMENT_READ_ON), 'the note must carry its reading date');
  assert.ok(!/\bis enforced\b/.test(note), 'a bare "is enforced" is forbidden by this module');
});
check('7.2 every area the note lists as refused really is', () => {
  for (const label of refusedLabels) assert.ok(note.includes(label), `missing: ${label}`);
});
check('7.3 the areas PE-7-a was raised over are named as NOT refused', () => {
  /* Billing was the fifth. Since the round-3 server change four of its routes
     refuse (ENFORCEMENT_AMENDMENTS), so it is "partly" - still not "refused" -
     and is checked in 7.3c. */
  const mustBeRecorded = ['Numbers', 'Campaigns', 'Messaging and fax', 'Video'];
  for (const label of mustBeRecorded) {
    assert.ok(recordedLabels.includes(label), `${label} must be labelled recorded`);
    assert.ok(note.includes(label), `${label} must be named in the note`);
  }
  const recordedClause = note.slice(note.indexOf('Recorded but NOT yet refused'));
  for (const label of mustBeRecorded) {
    assert.ok(recordedClause.includes(label), `${label} must sit in the recorded clause`);
  }
});
check('7.3c Billing is partly refused since the amendment, and never called refused', () => {
  const billing = tableRows.find((r) => r.id === 'billing');
  assert.strictEqual(billing.status, 'partly');
  assert.ok(!refusedLabels.includes('Billing'), 'Billing must not be labelled refused: paying and renewing still only record');
  assert.ok(/company-addon\/buy/.test(billing.citation) && /plan\/change\/request/.test(billing.citation), 'the citation must name the routes that refuse');
  assert.ok(/records only on/.test(billing.citation), 'and say where it only records');
});
check('7.3b the note carries the unguarded clause and names its areas', () => {
  const unguardedLabels = tableRows.filter((r) => r.status === 'unguarded').map((r) => r.label);
  if (!unguardedLabels.length) return;
  const clause = note.slice(note.indexOf('Not guarded at all on the routes that return the data'));
  assert.ok(clause.length > 0, 'the note must carry the unguarded clause');
  for (const label of unguardedLabels) {
    assert.ok(clause.includes(label), `${label} must sit in the unguarded clause`);
  }
});
check('7.4 People is described as partly, not as refused', () => {
  const people = tableRows.find((r) => r.id === 'people');
  assert.strictEqual(people.status, 'partly');
  assert.ok(
    note.includes('Refused on some routes and only recorded on others'),
    'the note must carry the mixed clause',
  );
});
check('7.5 the withdrawn overstated sentence is not rendered anywhere', () => {
  const source = fs.readFileSync(MODULE, 'utf8');
  const occurrences = source.split(truth.WITHDRAWN_OVERSTATED_ENFORCEMENT_CLAIM).length - 1;
  assert.strictEqual(occurrences, 1, 'the withdrawn claim must appear exactly once, as the record of it');
  assert.ok(!note.includes('51 permissions across 22 areas'), 'the old claim is still on screen');
});

/* ---- 8. the screens read the module and hard-code nothing ---------------- */

const SCREENS = [
  'src/pages/admin-settings/roles/capability-matrix/index.tsx',
  'src/pages/admin-settings/roles/default-permissions/index.tsx',
];
for (const rel of SCREENS) {
  check(`8.${path.basename(path.dirname(rel))} imports the note rather than retyping it`, () => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(
      /server-enforcement-truth/.test(src),
      `${rel} must read the measured module`,
    );
    assert.ok(
      !/51 permissions across 22/.test(src),
      `${rel} still carries the withdrawn number`,
    );
  });
}

console.log(`server-enforcement-truth: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
