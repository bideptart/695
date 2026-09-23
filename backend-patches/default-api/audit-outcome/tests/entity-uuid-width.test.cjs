/* The entity_uuid widening, rehearsed on a REAL MySQL 8.4 server built from
 * 181's own SHOW CREATE TABLE.
 *
 * WHY A CONTAINER AND NOT A STUB. The whole defect is a database refusing a
 * value, and the whole fix is a database accepting it. A fake queryInterface
 * would prove only that the JavaScript runs. What has to be proven is:
 *
 *   - the insert that fails today really does fail on 181's schema, with the
 *     same "Data too long for column 'entity_uuid'" MySQL gives on 181;
 *   - after the migration the same insert succeeds and stores the WHOLE file
 *     name, untruncated;
 *   - a second `up` does nothing at all - it reads the width first, so there
 *     is no second table copy;
 *   - `down` REFUSES while a row holds a value longer than 36 characters, and
 *     leaves the column alone;
 *   - with those rows gone, `down` narrows it back and the table is the shape
 *     181 started in, compared against the same SHOW CREATE TABLE;
 *   - the index company_audit_logs_entity, which contains this column, still
 *     contains it afterwards.
 *
 * THE CONTROL for every "it is refused": the same row with a 36-character
 * entity_uuid inserts happily at the same moment, so the refusal is about the
 * column and not about the connection or this harness.
 *
 * SKIPS with 77 where docker or the mysql:8.4 image is not available; the core
 * gate reports a skip rather than a pass. Nothing here touches 181.
 */

const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const Module = require('module');

const PKG = path.join(__dirname, '..');
const DDL = path.join(PKG, 'live/company_audit_logs.181.20260922.ddl.sql');
const MIGRATION = path.join(PKG, 'migrations/20260922093000-company-audit-logs-entity-uuid-width.js');

const SKIP = 77;
const CONTAINER = `mcm-entity-uuid-rehearsal-${process.pid}`;
const DB = 'mycountrymobile_db';
/* 95 characters: the shape the media route's :file_name really has, and far
   more than the 36 the column holds today. */
const FILE_NAME = '20260922-084512_8354333b-09cd-4fc7-8972-77dbd9f7d7ad_inbound_442035000000_to_1001.wav.recording';
const STRICT = "SET SESSION sql_mode='STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION';";

let passed = 0;
let failed = 0;
const ok = (name, condition, detail) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}${detail ? `: ${detail}` : ''}`);
  }
};
const is = (name, actual, expected) =>
  ok(`${name} (got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)})`, actual === expected);

const have = (program, args) => spawnSync(program, args, { stdio: 'ignore' }).status === 0;
const stop = () => spawnSync('docker', ['rm', '-f', CONTAINER], { stdio: 'ignore' });

const sql = (statement, extra = []) =>
  spawnSync('docker', ['exec', '-i', '-e', 'MYSQL_PWD=rehearsal', CONTAINER,
    'mysql', '-uroot', '-N', '-B', ...extra, DB, '-e', statement], { encoding: 'utf8' });

const value = (statement) => {
  const out = sql(statement);
  if (out.status !== 0) throw new Error(`${statement}\n${out.stderr}`);
  return out.stdout.trim();
};

const widthOf = (column) => value(
  'SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns'
  + " WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_audit_logs'"
  + ` AND COLUMN_NAME='${column}'`);
const shapeOf = () => value('SHOW CREATE TABLE company_audit_logs').replace(/\\n/g, '\n');
const indexHasColumn = () => value(
  'SELECT COUNT(*) FROM information_schema.statistics'
  + " WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='company_audit_logs'"
  + " AND INDEX_NAME='company_audit_logs_entity' AND COLUMN_NAME='entity_uuid'");

const insertPlay = (suffix) => sql(
  `${STRICT} INSERT INTO company_audit_logs`
  + ' (uuid, company_uuid, action, entity_type, entity_uuid, summary, outcome, status_code)'
  + ` VALUES ('11111111-1111-1111-1111-1111111111${suffix}',`
  + " '8354333b-09cd-4fc7-8972-77dbd9f7d7ad', 'recordings.play', 'recording',"
  + ` '${FILE_NAME}', 'Opened recording ${FILE_NAME}', 'redirected', 302)`);

/* A queryInterface with exactly the three things the migration uses, wired to
   the real server. The migration is driven, not read. */
const queryInterface = {
  showAllTables: async () => ['company_audit_logs'],
  sequelize: {
    query: async (statement, options) => {
      let text = statement;
      if (options && options.replacements) {
        for (const [key, replacement] of Object.entries(options.replacements)) {
          text = text.replace(new RegExp(`:${key}\\b`, 'g'), `'${replacement}'`);
        }
      }
      const out = sql(text, ['--column-names']);
      if (out.status !== 0) throw new Error(`${text}\n${out.stderr}`);
      const lines = out.stdout.trim().split('\n').filter(Boolean);
      if (lines.length < 2) return [[], {}];
      const columns = lines[0].split('\t');
      const rows = lines.slice(1).map((line) => Object.fromEntries(
        line.split('\t').map((cell, i) => [columns[i], cell])));
      return [rows, {}];
    },
  },
};

const main = async () => {
  if (!have('docker', ['version'])) {
    console.log('SKIP entity-uuid-width: docker is not available on this host.');
    process.exit(SKIP);
  }
  if (!have('docker', ['image', 'inspect', 'mysql:8.4'])) {
    console.log('SKIP entity-uuid-width: the mysql:8.4 image is not on this host.');
    process.exit(SKIP);
  }

  execFileSync('docker', ['run', '-d', '--rm', '--name', CONTAINER,
    '-e', 'MYSQL_ROOT_PASSWORD=rehearsal', '-e', `MYSQL_DATABASE=${DB}`,
    'mysql:8.4'], { stdio: 'ignore' });

  /* Not `mysqladmin ping`: it answers while the entrypoint's temporary server
     is still up, before root has its password or the schema exists. The
     readiness check has to be the query this suite will actually run. */
  let up = false;
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    if (sql('SELECT 1').status === 0) { up = true; break; }
    spawnSync('sleep', ['2']);
  }
  if (!up) {
    console.log('SKIP entity-uuid-width: the mysql:8.4 container did not answer in 180s.');
    stop();
    process.exit(SKIP);
  }

  const version = value('SELECT VERSION()');
  ok(`the rehearsal runs on MySQL 8.4 (${version})`, /^8\.4\./.test(version));

  /* 181's own DDL, read read-only off the host and committed beside this. */
  const ddl = fs.readFileSync(DDL, 'utf8');
  /* From the statement, not from the first mention of it: the comment header
     above it says the words SHOW CREATE TABLE. */
  const create = /^CREATE TABLE[\s\S]*$/m.exec(ddl);
  ok('the DDL file carries a CREATE TABLE statement', create !== null);
  const made = sql(create[0]);
  is('181’s SHOW CREATE TABLE replays here unchanged', made.status, 0);
  ok('  and MySQL had nothing to say about it', made.stderr.trim() === '', made.stderr.trim());

  const shapeBefore = shapeOf();
  is('entity_uuid starts at the width 181 has it', widthOf('entity_uuid'), '36');
  is('and summary is already 255, which is what this widens it to match',
    widthOf('summary'), '255');

  /* ---- 1. the defect, reproduced ------------------------------------- */
  const before = insertPlay('01');
  ok('BEFORE: the recordings.play insert is refused', before.status !== 0);
  ok('  and MySQL gives 181’s own message',
    /Data too long for column 'entity_uuid'/.test(before.stderr), before.stderr.trim());
  is('  so no row landed',
    value("SELECT COUNT(*) FROM company_audit_logs WHERE action='recordings.play'"), '0');
  /* THE CONTROL: the same insert with a 36-character entity_uuid. */
  const control = sql(
    `${STRICT} INSERT INTO company_audit_logs`
    + ' (uuid, company_uuid, action, entity_type, entity_uuid, summary, outcome, status_code)'
    + " VALUES ('22222222-2222-2222-2222-222222222201',"
    + " '8354333b-09cd-4fc7-8972-77dbd9f7d7ad', 'people.add', 'person',"
    + " '8354333b-09cd-4fc7-8972-77dbd9f7d7ad', 'Added a person', 'succeeded', 200)");
  is('  THE CONTROL: a 36-character entity_uuid still inserts', control.status, 0);

  /* ---- 2. the migration, driven as sequelize drives it ---------------- */
  /* Compiled as CommonJS, which is what default-api's umzug loads it as. This
     repository's package.json says "type": "module", so a bare require() of a
     .js file here would read it as ESM and fail on module.exports. */
  const compiled = new Module(MIGRATION, null);
  compiled.filename = MIGRATION;
  compiled.paths = Module._nodeModulePaths(path.dirname(MIGRATION));
  compiled._compile(fs.readFileSync(MIGRATION, 'utf8'), MIGRATION);
  const migration = compiled.exports;
  ok('the migration exports up and down',
    typeof migration.up === 'function' && typeof migration.down === 'function');

  const startedAt = Date.now();
  await migration.up(queryInterface);
  const copyMs = Date.now() - startedAt;
  is('AFTER up: entity_uuid is varchar(255)', widthOf('entity_uuid'), '255');
  is('  and it is still part of company_audit_logs_entity', indexHasColumn(), '1');
  /* Reported, not asserted: it is ALGORITHM=COPY and how long that takes is a
     property of the host, not of the migration. */
  console.log(`  the table copy took ${copyMs} ms on `
    + `${value('SELECT COUNT(*) FROM company_audit_logs')} row(s)`);

  /* ---- 3. the insert that could not happen, happening, whole ---------- */
  is('AFTER up: the recordings.play insert succeeds', insertPlay('02').status, 0);
  is('  and the WHOLE file name is stored, not a clipped one',
    value("SELECT entity_uuid FROM company_audit_logs WHERE action='recordings.play'"), FILE_NAME);
  is(`  all ${FILE_NAME.length} characters of it`,
    value("SELECT CHAR_LENGTH(entity_uuid) FROM company_audit_logs WHERE action='recordings.play'"),
    String(FILE_NAME.length));

  /* ---- 4. idempotent, proven by running it again ---------------------- */
  const shapeAfterFirst = shapeOf();
  await migration.up(queryInterface);
  is('a second up leaves the table identical', shapeOf(), shapeAfterFirst);

  /* ---- 5. down REFUSES while a value would not fit -------------------- */
  let refusal = null;
  try { await migration.down(queryInterface); } catch (error) { refusal = error; }
  ok('down REFUSES while a row holds more than 36 characters', refusal !== null);
  ok('  and says how many rows and how long the longest is',
    refusal !== null && new RegExp(
      `1 row\\(s\\) hold a longer value, the longest being ${FILE_NAME.length} characters`)
      .test(refusal.message), refusal && refusal.message);
  is('  and it changed nothing', widthOf('entity_uuid'), '255');

  /* ---- 6. with those rows gone it narrows back ------------------------ */
  sql('DELETE FROM company_audit_logs WHERE CHAR_LENGTH(entity_uuid) > 36');
  await migration.down(queryInterface);
  is('down narrows it back once every value fits', widthOf('entity_uuid'), '36');
  const normalise = (text) => text.replace(/AUTO_INCREMENT=\d+ /, '');
  is('  and the table is the shape 181’s SHOW CREATE TABLE gave',
    normalise(shapeOf()), normalise(shapeBefore));
  await migration.down(queryInterface);
  is('  a second down is a no-op too', widthOf('entity_uuid'), '36');

  console.log(`entity_uuid width rehearsal: ${passed} passed, ${failed} failed`);
  stop();
  process.exit(failed === 0 ? 0 : 1);
};

main().catch((error) => {
  console.error(error);
  stop();
  process.exit(1);
});
