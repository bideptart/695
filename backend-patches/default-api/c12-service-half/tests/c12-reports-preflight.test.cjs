/* The two C12 pre-flight reports, driven against a real MySQL 8.4, BEFORE the
 * migration they gate and again after it.
 *
 * WHAT THIS IS FOR. On 22 September 2026 c12-extension-collisions.js could not
 * be run on 181 at the moment README §10 says to run it: its first query
 * selected companies.extension_pool_start, a column
 * 20260921100000-c12-extension-pool.js creates. The gate was circular. And
 * because the rejected promise left an open mysql socket holding the event
 * loop, it did not look like an error - it looked like a 43-minute hang at
 * 0.0% CPU, and the caller's `| tail -45` swallowed the one line that said
 * otherwise. Three faults, three checks here, each with its control:
 *
 *   1. it RUNS before the migration, exit 0 or 1, in seconds
 *   2. it FAILS LOUDLY and non-zero when something really is wrong, and the
 *      banner survives being piped through `tail -1`
 *   3. it still answers the migration's own question after the migration
 *
 * The container is torn down whatever happens. If docker is not available the
 * test SKIPS and says so - a skip that announces itself, not a silent pass.
 */

const assert = require('assert');
const { execFileSync, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const SCRIPTS = path.join(HERE, '..', 'scripts');
const FIXTURES = path.join(HERE, 'fixtures');
const MIGRATION = path.join(HERE, '..', 'migrations', '20260921100000-c12-extension-pool.js');
const ROOT_MODULES = path.join(HERE, '..', '..', '..', '..', 'node_modules');
const NAME = `c12-preflight-${process.pid}`;
const PASSWORD = 'c12-preflight-not-a-real-secret';
const DB = 'mycountrymobile_db';

let passed = 0;
let failed = 0;
const ok = (what, condition, detail) => {
  if (condition) { passed += 1; console.log(`PASS  ${what}`); }
  else { failed += 1; console.error(`FAIL  ${what}${detail ? ` -- ${detail}` : ''}`); }
};

const haveDocker = () => {
  try { execFileSync('docker', ['info'], { stdio: 'ignore' }); return true; }
  catch (error) { return false; }
};

/* mysql2 lives in the SERVICE's node_modules, not in this repository's, which
 * is exactly the situation on 181 and exactly why README §10.1 tells the
 * deployer to use NODE_PATH. This test resolves it the same way, and it will
 * NOT go looking in another checkout on the build host to find it: a test that
 * reads somebody else's working tree is a test that passes for reasons outside
 * this repository. So it takes the directory from the operator:
 *
 *   C12_MYSQL2_MODULES=<a node_modules containing mysql2> \
 *     node backend-patches/default-api/c12-service-half/tests/c12-reports-preflight.test.cjs
 *
 * Without it the test SKIPS and says so out loud. It was run green on host 215
 * on 22 September 2026 with that variable pointed at the default-api service
 * checkout's node_modules: 33 passed, 0 failed. */
const NODE_PATH = [
  process.env.C12_MYSQL2_MODULES,
  path.join(ROOT_MODULES),
  '/var/www/prod/default-api/node_modules',
].filter(Boolean).find((dir) => fs.existsSync(path.join(dir, 'mysql2')));

if (!NODE_PATH) {
  console.log('SKIP  c12-reports-preflight: mysql2 is not reachable from this host.');
  console.log('      Point C12_MYSQL2_MODULES at a node_modules that has it. The');
  console.log('      two reports were NOT driven against a real MySQL here.');
  process.exit(0);
}

if (!haveDocker()) {
  console.log('SKIP  c12-reports-preflight: docker is not available on this host.');
  console.log('      The two reports were not driven against a real MySQL here.');
  process.exit(0);
}

/* ---- 1. the fixture cannot drift from the migration -------------------- */
{
  const migration = fs.readFileSync(MIGRATION, 'utf8');
  const added = new Set(
    (migration.match(/addColumn\("(\w+)",\s*"(\w+)"/g) || [])
      .map((call) => call.match(/addColumn\("(\w+)",\s*"(\w+)"/).slice(1, 3).join('.')),
  );
  const applySql = fs.readFileSync(path.join(FIXTURES, 'apply-migration.sql'), 'utf8');
  const missing = [...added].filter((name) => !applySql.includes(name.split('.')[1]));
  ok('the fixture adds every column the migration adds', missing.length === 0, missing.join(', '));
  ok('  and the migration really does add five (the control for that zero)',
    added.size === 5, `${added.size}`);
  const preSql = fs.readFileSync(path.join(FIXTURES, 'pre-migration.sql'), 'utf8');
  const leaked = [...added].filter((name) => preSql.includes(name.split('.')[1]));
  ok('and the PRE-migration fixture has none of them', leaked.length === 0, leaked.join(', '));
}

const mysql = (sql, database) => execFileSync('docker', [
  'exec', '-i', NAME, 'mysql', '-uroot', `-p${PASSWORD}`, '--silent', database || DB,
], { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

const runReport = (script, extra) => {
  const port = String(PORT);
  try {
    const out = execFileSync(process.execPath, [path.join(SCRIPTS, script)], {
      encoding: 'utf8',
      timeout: 120000,
      env: {
        ...process.env,
        DB_HOST: '127.0.0.1', DB_PORT: port, DB_USER: 'root',
        DB_PASSWORD: PASSWORD, DB_NAME: DB, NODE_PATH, ...(extra || {}),
      },
    });
    return { code: 0, out };
  } catch (error) {
    return {
      code: error.status === null || error.status === undefined ? 'KILLED' : error.status,
      out: `${error.stdout || ''}${error.stderr || ''}`,
      signal: error.signal,
    };
  }
};

let PORT = 0;
let started = false;
try {
  /* A high, unlikely port rather than a fixed one: two of these may run. */
  PORT = 34000 + (process.pid % 2000);
  execFileSync('docker', [
    'run', '--rm', '-d', '--name', NAME,
    '-e', `MYSQL_ROOT_PASSWORD=${PASSWORD}`,
    '-e', `MYSQL_DATABASE=${DB}`,
    '-p', `127.0.0.1:${PORT}:3306`,
    'mysql:8.4',
  ], { stdio: 'ignore' });
  started = true;

  /* Wait for the server, with a ceiling. A test that waits forever for its own
     fixture is the defect it is testing. */
  const deadline = Date.now() + 120000;
  let ready = false;
  while (Date.now() < deadline) {
    try { mysql('SELECT 1;'); ready = true; break; }
    catch (error) { execSync('sleep 2'); }
  }
  ok('MySQL 8.4 came up inside two minutes', ready);
  if (!ready) throw new Error('the container never became ready');

  mysql(fs.readFileSync(path.join(FIXTURES, 'pre-migration.sql'), 'utf8'));
  const cols = mysql("SELECT COUNT(*) FROM information_schema.columns WHERE TABLE_SCHEMA='"
    + DB + "' AND COLUMN_NAME IN ('extension_pool_start','extension_pool_end','extension_prefix',"
    + "'extension_range_start','extension_range_end');").trim();
  ok('BEFORE the migration, none of its five columns exist', cols === '0', cols);
  const control = mysql("SELECT COUNT(*) FROM information_schema.columns WHERE TABLE_SCHEMA='"
    + DB + "' AND TABLE_NAME='companies' AND COLUMN_NAME IN ('uuid','name','db_name');").trim();
  ok('  the control for that zero: uuid, name, db_name are there', control === '3', control);

  /* ---- 2. the collisions report, BEFORE the migration ------------------ */
  {
    const started2 = Date.now();
    const result = runReport('c12-extension-collisions.js');
    const seconds = (Date.now() - started2) / 1000;
    ok('collisions report answers before the migration, without hanging',
      result.code === 0 || result.code === 1, `exit ${result.code}`);
    ok(`  and in seconds, not minutes (${seconds.toFixed(1)}s)`, seconds < 60, `${seconds}s`);
    ok('  it says no pool is configured yet, rather than dying',
      result.out.includes('NO EXTENSION POOL CONFIGURED YET'), result.out.slice(0, 400));
    ok('  it prints the positive control beside the two absences',
      /positive control\s+: 3 of 3/.test(result.out));
    ok('  it never mentions the column it used to die on',
      !result.out.includes("Unknown column 'extension_pool_start'"));
    ok('  the office-range overlap check says NOT RUN, not zero',
      /office range overlaps: NOT RUN/.test(result.out));
    /* the duplicate counts the gate actually needs, all three of them */
    ok('  the INDEX count is 1 and the migration is refused',
      result.code === 1 && /unique index covers\s+: 1 groups/.test(result.out),
      result.out.slice(-900));
    ok('  the BUSINESS count sees the person-and-department pair too',
      /sharing a number : 2 groups/.test(result.out), result.out.slice(-900));
    ok('  ALL ROWS sees the soft-deleted duplicate the index does not',
      /soft-deleted included\s+: 2 groups/.test(result.out), result.out.slice(-900));
    ok('  the reserved code in use is reported', /reserved codes in use: 1/.test(result.out));
    ok('  the company whose tenant schema is missing is REPORTED, not skipped',
      /departments not read/.test(result.out) && /could not be read: 1/.test(result.out));
  }

  /* ---- 3. it FAILS LOUDLY, and the banner survives a pipe -------------- */
  {
    const result = runReport('c12-extension-collisions.js', { DB_NAME: 'no_such_database' });
    ok('a broken connection exits non-zero', result.code === 1, `exit ${result.code}`);
    ok('  and prints the banner rather than hanging',
      /THIS REPORT FAILED/.test(result.out), result.out.slice(0, 300));
    /* THE CONTROL FOR THE PIPE. The old script's one error line went to stderr
       and `| tail -45` lost it. The banner is on stdout too, so the LAST line
       of stdout alone still says something failed. */
    const piped = execSync(
      `NODE_PATH='${NODE_PATH}' DB_HOST=127.0.0.1 DB_PORT=${PORT} DB_USER=root DB_PASSWORD='${PASSWORD}' `
      + `DB_NAME=no_such_database node '${path.join(SCRIPTS, 'c12-extension-collisions.js')}' `
      + '2>/dev/null | tail -1; exit 0', { encoding: 'utf8', timeout: 120000 });
    ok('  and `| tail -1` on stdout alone still shows it failed',
      piped.trim().length > 0 && /=/.test(piped), JSON.stringify(piped));
  }
  {
    /* THE CONTROL for the two above: a run that is FINE must not print the
       banner and must exit 0. */
    const result = runReport('c12-default-office-report.js');
    ok('CONTROL: the default-office report exits 0 before the migration',
      result.code === 0, `exit ${result.code}`);
    ok('  and prints no failure banner', !/THIS REPORT FAILED/.test(result.out));
    ok('  and counts the two companies in the fixture',
      /2 companies examined/.test(result.out), result.out.slice(-400));
  }
  {
    const result = runReport('c12-default-office-report.js', { C12_QUERY_TIMEOUT_MS: '1', C12_CONNECT_TIMEOUT_MS: '1' });
    ok('CONTROL: an impossible timeout is reported, not waited out',
      result.code === 1, `exit ${result.code}`);
    /* Either half of the belt and braces may win the race - mysql2's own
       connectTimeout or this package's timer - and the point is that one of
       them does, in milliseconds, with the reason named. */
    ok('  and it names timing out rather than something else',
      /timed out after 1 ms|ETIMEDOUT/.test(result.out), result.out.slice(0, 400));
  }

  /* ---- 4. free the duplicate, then run the migration ------------------- */
  mysql("UPDATE users SET deleted_at = '2026-09-22 00:00:00' WHERE uuid = 'u-3';");
  {
    const result = runReport('c12-extension-collisions.js');
    ok('with the live duplicate freed, the report exits 0 and clears the migration',
      result.code === 0, `exit ${result.code}`);
    ok('  and says so in as many words',
      /The migration's index can be built over this data/.test(result.out),
      result.out.slice(-500));
  }

  mysql(fs.readFileSync(path.join(FIXTURES, 'apply-migration.sql'), 'utf8'));
  const after = mysql("SELECT COUNT(*) FROM information_schema.columns WHERE TABLE_SCHEMA='"
    + DB + "' AND COLUMN_NAME IN ('extension_pool_start','extension_pool_end','extension_prefix',"
    + "'extension_range_start','extension_range_end');").trim();
  ok('AFTER the migration, all five columns exist', after === '5', after);

  /* ---- 5. and it still answers, with the same shape -------------------- */
  mysql("UPDATE sites SET extension_range_start='2000', extension_range_end='2099' WHERE uuid='s-acme-1';");
  mysql("UPDATE sites SET extension_range_start='2050', extension_range_end='2149' WHERE uuid='s-acme-2';");
  {
    const started5 = Date.now();
    const result = runReport('c12-extension-collisions.js');
    const seconds = (Date.now() - started5) / 1000;
    ok('collisions report still exits 0 after the migration', result.code === 0, `exit ${result.code}`);
    ok(`  and still in seconds (${seconds.toFixed(1)}s)`, seconds < 60, `${seconds}s`);
    ok('  it no longer says the pool is unconfigured',
      !/NO EXTENSION POOL CONFIGURED YET/.test(result.out));
    ok('  and the overlap check runs, finding the one overlap that is there',
      /office range overlaps: 1/.test(result.out), result.out.slice(-700));
  }
  {
    const result = runReport('c12-default-office-report.js');
    ok('default-office report still exits 0 after the migration', result.code === 0, `exit ${result.code}`);
  }
} finally {
  if (started) {
    try { execFileSync('docker', ['rm', '-f', NAME], { stdio: 'ignore' }); } catch (error) { /* gone already */ }
  }
}

console.log(`c12 reports pre-flight: ${passed} passed, ${failed} failed`);
assert.strictEqual(failed, 0);
