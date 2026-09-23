'use strict';
/* C10 retention, driven against a REAL MySQL 8.4 server carrying 181's DDL.
 *
 * WHY THIS EXISTS. Every test this package shipped drives the pure half with
 * fixtures and never touches a database, which is exactly why AUDIT D-13 got
 * through: `SELECT extension, site_uuid, settings FROM ring_groups` names two
 * columns that exist in none of the 83 tenant schemas on 181, the resulting
 * `Unknown column` was swallowed by a predicate meant for a missing table, and
 * the department rung read as "this company has no departments" with the
 * fail-safe silent. A fixture cannot raise error 1054. A server can.
 *
 * WHAT IT TALKS TO. A throwaway `mysql:8.4` container, built from
 * `schema/181-touched-tables.sql` (schema read off 181 with SHOW CREATE TABLE)
 * and filled with SYNTHETIC rows only. It is created and destroyed by this
 * file. NOTHING here touches 181, and no customer data is in this repository.
 *
 * THE QUERY SHIM. There is no mysql2 in this node_modules and node_modules is a
 * read-only symlink, so the SQL is handed to the server through the `mysql` CLI
 * inside the container and the rows are parsed back out of its batch output.
 * The SQL TEXT is the module's own, unaltered, and the ERRORS are the server's
 * own error numbers. The named-parameter binder below is the harness's, not
 * Sequelize's, and is the one thing here that is a stand-in.
 *
 * MUTANT. `MCM_C10_MUTANT=1` puts the two dead columns back into the SELECT the
 * module sends. It must trip the fail-safe, not read as "no departments".
 */

const { execFileSync, spawnSync } = require('node:child_process');
const { join } = require('node:path');
const { readFileSync, writeFileSync, mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { createHash } = require('node:crypto');

const HERE = __dirname;
const PACKAGE = join(HERE, '..');
const CONTAINER = 'mcm-c10-retention-84';
const IMAGE = 'mysql:8.4';
const ROOT_PW = 'c10-harness-only';
const CENTRAL = 'mycountrymobile_db';
const TENANT = 'mcm_tenant';
const COMPANY = { uuid: 'company-0001', db_name: TENANT };
const MUTANT = process.env.MCM_C10_MUTANT === '1';

let passed = 0;
let failed = 0;
const ok = (name, condition) => {
  if (condition) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}`); }
};
const is = (name, actual, expected) => {
  const same = JSON.stringify(actual) === JSON.stringify(expected);
  if (!same) console.log(`      got ${JSON.stringify(actual)} want ${JSON.stringify(expected)}`);
  ok(name, same);
};

/* ------------------------------------------------------------ the container */

const docker = (args, opts) => spawnSync('docker', args, { encoding: 'utf8', ...opts });

const dockerUsable = () => {
  const found = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' });
  return found.status === 0;
};

const removeContainer = () => { docker(['rm', '-f', CONTAINER], { stdio: 'ignore' }); };

const startContainer = () => {
  removeContainer();
  const up = docker(['run', '-d', '--name', CONTAINER, '-e', `MYSQL_ROOT_PASSWORD=${ROOT_PW}`, IMAGE]);
  if (up.status !== 0) throw new Error(`docker run failed: ${up.stderr || up.stdout}`);
  /* A real authenticated query, not a sleep and not `mysqladmin ping` — ping
     answers "alive" while the root password is still being set, which is how
     this harness first failed with Access denied against a running server. */
  for (let attempt = 0; attempt < 180; attempt += 1) {
    const probe = docker(['exec', '-i', '-e', `MYSQL_PWD=${ROOT_PW}`, CONTAINER, 'mysql', '-uroot', '--batch', '-e', 'SELECT VERSION()']);
    if (probe.status === 0 && /^8\.4\./m.test(probe.stdout)) return;
    execFileSync('sleep', ['1']);
  }
  throw new Error('the MySQL 8.4 container never became ready');
};

/* Raw SQL in, batch output back. `throwOnError` off returns the error instead. */
const mysqlRun = (sql, database) => {
  /* MYSQL_PWD rather than -p, so the client's "using a password on the command
     line is insecure" warning never lands on stderr. It used to be the FIRST
     line of every error, and a real driver's message carries no such line —
     the shim must not put words in the server's mouth. */
  const args = ['exec', '-i', '-e', `MYSQL_PWD=${ROOT_PW}`, CONTAINER, 'mysql', '-uroot', '--batch', '--default-character-set=utf8mb4'];
  if (database) args.push(database);
  const result = docker(args, { input: sql });
  const err = (result.stderr || '').split('\n').filter((line) => !/^mysql: \[Warning\]/.test(line)).join('\n');
  return { status: result.status, out: result.stdout || '', err };
};

const mustRun = (sql, database) => {
  const result = mysqlRun(sql, database);
  if (result.status !== 0) throw new Error(`SQL failed: ${result.err.trim()}\n${sql.slice(0, 200)}`);
  return result.out;
};

/* MySQL batch output escapes \t, \n and \\ and prints a NULL as the four
   characters NULL. Undo exactly that, and nothing else. */
const unescapeCell = (cell) => cell.replace(/\\(.)/g, (whole, ch) =>
  (ch === 't' ? '\t' : ch === 'n' ? '\n' : ch === '0' ? '\0' : ch));

const parseRows = (out) => {
  const lines = out.split('\n').filter((line) => line.length > 0);
  if (!lines.length) return [];
  const columns = lines[0].split('\t');
  return lines.slice(1).map((line) => {
    const cells = line.split('\t');
    const row = {};
    columns.forEach((column, index) => {
      const cell = cells[index];
      row[column] = cell === 'NULL' || cell === undefined ? null : unescapeCell(cell);
    });
    return row;
  });
};

/* The error numbers the module's predicate has to tell apart. */
const ERRNO_NAMES = { 1146: 'ER_NO_SUCH_TABLE', 1054: 'ER_BAD_FIELD_ERROR', 1049: 'ER_BAD_DB_ERROR', 1045: 'ER_ACCESS_DENIED_ERROR' };

const bind = (sql, replacements) => {
  if (!replacements) return sql;
  return sql.replace(/:([a-z_]+)/gi, (whole, name) => {
    if (!(name in replacements)) return whole;
    const value = replacements[name];
    const quote = (one) => `'${String(one).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`;
    return Array.isArray(value) ? value.map(quote).join(', ') : quote(value);
  });
};

/* The one thing the mutant changes: the module's corrected column list goes
   back to the two columns that do not exist. Everything else is untouched. */
const mutate = (sql) => (MUTANT
  ? sql.replace('SELECT extension, site, forward_call_actions FROM ring_groups',
                'SELECT extension, site_uuid, settings FROM ring_groups')
  : sql);

const connection = (database) => ({
  query(sql, options) {
    const bound = mutate(bind(sql, options && options.replacements));
    const result = mysqlRun(bound, database);
    if (result.status !== 0) {
      const match = /ERROR (\d+)/.exec(result.err);
      const errno = match ? Number(match[1]) : 0;
      const error = new Error(result.err.trim());
      error.errno = errno;
      error.code = ERRNO_NAMES[errno] || 'ER_UNKNOWN';
      /* Sequelize wraps the driver error; the predicate must look through it. */
      const wrapper = new Error(error.message);
      wrapper.original = error;
      wrapper.parent = error;
      return Promise.reject(wrapper);
    }
    return Promise.resolve(parseRows(result.out));
  },
});

const QueryTypes = { SELECT: 'SELECT' };

/* --------------------------------------------------------------- the fixture */

const OFFICE = 'site-uuid-aaaa';
const seed = () => {
  mustRun(readFileSync(join(HERE, 'schema', '181-touched-tables.sql'), 'utf8'));

  mustRun(`
    INSERT INTO sites (uuid, company_uuid, name) VALUES ('${OFFICE}', '${COMPANY.uuid}', 'Head office');

    -- 1001: the D-2 case. A SOFT-DELETED person holds it, and so does a LIVE
    -- department. The deleted person must not be loaded at all.
    INSERT INTO users (uuid, company_uuid, site_uuid, first_name, extension, settings, deleted_at) VALUES
      ('user-deleted-1001', '${COMPANY.uuid}', '${OFFICE}', 'Gone Person', '1001',
       '{"voicemail_pin": {"retention": {"mode": "days", "days": 3}}}', '2026-08-22 10:00:00');

    -- 2002: one live person, one rule of their own. The uncontested case.
    INSERT INTO users (uuid, company_uuid, site_uuid, first_name, extension, settings) VALUES
      ('user-live-2002', '${COMPANY.uuid}', '${OFFICE}', 'Live Person', '2002',
       '{"voicemail_pin": {"retention": {"mode": "days", "days": 90}}}');

    -- 3003: TWO live people on one extension. Contested; nothing may be purged.
    INSERT INTO users (uuid, company_uuid, site_uuid, first_name, extension, settings) VALUES
      ('user-live-3003-a', '${COMPANY.uuid}', '${OFFICE}', 'Twin A', '3003',
       '{"voicemail_pin": {"retention": {"mode": "days", "days": 7}}}'),
      ('user-live-3003-b', '${COMPANY.uuid}', '${OFFICE}', 'Twin B', '3003',
       '{"voicemail_pin": {"retention": {"mode": "days", "days": 900}}}');

    -- 4004: a live person AND a live department. The C12 collision case.
    INSERT INTO users (uuid, company_uuid, site_uuid, first_name, extension, settings) VALUES
      ('user-live-4004', '${COMPANY.uuid}', '${OFFICE}', 'Collider', '4004',
       '{"voicemail_pin": {"retention": {"mode": "days", "days": 5}}}');
  `, CENTRAL);

  /* `site` is a TEXT column holding {"label","value"} on 181, and `value` is a
     central sites.uuid. Spelt exactly as the live rows spell it. */
  mustRun(`
    INSERT INTO ring_groups (uuid, site, name, extension, forward_call_actions) VALUES
      ('group-1001', '{"label": "Head office", "value": "${OFFICE}"}', 'Support', '1001',
       '{"call_handling": {"timeout": 10}, "voicemail": {"enabled": true, "extension": "1001", "retention": {"mode": "days", "days": 365}}}'),
      ('group-4004', '{"label": "Head office", "value": "${OFFICE}"}', 'Collider dept', '4004',
       '{"voicemail": {"enabled": true, "extension": "4004", "retention": {"mode": "days", "days": 400}}}'),
      ('group-5005', NULL, 'Office-less dept', '5005',
       '{"voicemail": {"enabled": true, "extension": "5005", "retention": {"mode": "days", "days": 200}}}');
  `, TENANT);
};

/* ----------------------------------------------------------------- the runs */

/* The repo's package.json says "type": "module", so a `.js` file is an ES
   module and `require` refuses it. The module is CommonJS (it is dist output),
   so it is copied to a `.cjs` beside this process and required from there. The
   copy is byte-identical and the md5 of both is printed, so nobody has to take
   that on trust. */
const loadRules = () => {
  const source = join(PACKAGE, 'src', 'voicemailRetentionRules.js');
  const bytes = readFileSync(source);
  const copy = join(mkdtempSync(join(tmpdir(), 'c10-rules-')), 'voicemailRetentionRules.cjs');
  writeFileSync(copy, bytes);
  const digest = (buffer) => createHash('md5').update(buffer).digest('hex');
  console.log(`module  ${source}`);
  console.log(`md5     ${digest(bytes)} (source) == ${digest(readFileSync(copy))} (the .cjs copy under test)`);
  return require(copy);
};

const rules = loadRules();
const COMPANY_POLICIES = { version: 1, data_retention: { voicemails: { mode: 'days', days: 30 } } };
const NOW = new Date('2026-09-21T03:40:00Z');
const daysAgo = (days) => new Date(NOW.getTime() - days * 86400 * 1000).toISOString();

const load = () => rules.loadCompanyRules(COMPANY, connection(TENANT), connection(CENTRAL), COMPANY_POLICIES, QueryTypes);

/* The half that needs no server. It runs on EVERY machine, docker or not, so
   the shipped module always has coverage in the core gate (audit D-A13). The
   database half below proves the same rules against real MySQL error numbers;
   this half proves the decisions they feed. */
const pureChecks = () => {
  const mysqlError = (errno, message) => Object.assign(new Error(message), { original: { errno } });
  ok('noSuchTable() says yes to a 1146 shaped like the server’s', rules.noSuchTable(mysqlError(1146, "Table 'x.y' doesn't exist")) === true);
  ok('D-13: noSuchTable() says NO to 1054, so an unknown column cannot be swallowed', rules.noSuchTable(mysqlError(1054, 'Unknown column')) === false);
  ok('D-13: noSuchTable() says no to a lock timeout', rules.noSuchTable(new Error('ER_LOCK_WAIT_TIMEOUT: lock wait timeout exceeded')) === false);
  ok('D-13: noSuchTable() says no to access denied', rules.noSuchTable(new Error("Access denied for user 'x'@'y'")) === false);

  const lockedNoValue = rules.resolveRetention({ company: { mode: 'days', days: 30 }, office: null, officeLocked: true, person: { mode: 'days', days: 900 } });
  ok('D-4: an office that locks but states no rule keeps the lock', lockedNoValue.locked === true);
  is('D-4: and the value below it is handed down read-only', lockedNoValue.source, 'person');
  const lockedWithValue = rules.resolveRetention({ company: { mode: 'days', days: 30 }, office: { mode: 'days', days: 60 }, officeLocked: true, person: { mode: 'days', days: 900 } });
  is('CONTROL: an office that locks AND states a rule still wins with its own', lockedWithValue.source, 'office');

  /* SPEC 2 over a hand-built snapshot of the same shape loadCompanyRules
     returns: company 30 days, one department on 365, one plain person. */
  const snapshot = {
    company: { mode: 'days', days: 30 },
    companyLocked: false,
    offices: { [OFFICE]: { retention: null, locked: false } },
    groups: { 1001: { site_uuid: OFFICE, retention: { mode: 'days', days: 365 } } },
    people: { 5555: { site_uuid: OFFICE, retention: null } },
    companyHold: null,
    mailboxHolds: {},
    unreadable: [],
  };
  const deptVerdict = rules.shouldPurge({ start_stamp: daysAgo(31) }, rules.levelsForMailbox(snapshot, '1001'), null, NOW);
  ok('SPEC 2 (no server): company 30, department 365 -> a 31-day-old department message is KEPT', deptVerdict.purge === false);
  is('SPEC 2 (no server): and the level that kept it is the department', deptVerdict.source, 'group');
  const personLevels = rules.levelsForMailbox(snapshot, '5555');
  const personVerdict = rules.shouldPurge({ start_stamp: daysAgo(31) }, personLevels, null, NOW);
  ok('SPEC 2 CONTROL (no server): a mailbox with no rule of its own IS due at 31 days', personVerdict.purge === true);
  is('SPEC 2 CONTROL (no server): and the level is the company', personVerdict.source, 'company');
  const heldVerdict = rules.shouldPurge({ start_stamp: daysAgo(31) }, personLevels,
    { scope: 'company', mailbox: null, reason: 'company legal hold' }, NOW);
  ok('SPEC 2 (no server): a legal hold beats both', heldVerdict.purge === false && heldVerdict.source === 'hold');

  /* The fail-safe shape: when nothing could be read the module returns a
     snapshot carrying a company-wide hold, so the oldest message survives. */
  const held = rules.heldSnapshot('the rules could not be read');
  const heldLevels = rules.levelsForMailbox(held, '1001');
  const cannotRead = rules.shouldPurge({ start_stamp: daysAgo(900) }, heldLevels, rules.holdForMailbox(held, '1001'), NOW);
  ok('the fail-safe: a snapshot nothing could be read into purges nothing', cannotRead.purge === false);
  is('the fail-safe: and it says a hold is why', cannotRead.source, 'hold');
  ok('CONTROL: the same 900-day message under a readable company rule IS due',
    rules.shouldPurge({ start_stamp: daysAgo(900) }, personLevels, null, NOW).purge === true);
  ok('an unreadable level is recorded, not silently dropped', held.unreadable.length > 0);
};

const main = async () => {
  pureChecks();
  if (!dockerUsable()) {
    console.log(`\n${passed} passed, ${failed} failed in the no-server half.`);
    if (failed > 0) return 1;
    console.log('GATE SKIP: no usable docker daemon, so the MySQL 8.4 half did NOT run.');
    console.log('This is a SKIP, not a pass. Run it where docker works before trusting D-13.');
    return 77;
  }

  startContainer();
  try {
    seed();

    /* -- 0 · the harness itself discriminates, or nothing below means anything */
    const control = await connection(TENANT).query('SELECT extension FROM ring_groups ORDER BY extension ASC', { type: QueryTypes.SELECT });
    is('CONTROL: the shim reads real rows off the real server', control.map((row) => row.extension), ['1001', '4004', '5005']);
    let sawMissingTable = null;
    await connection(TENANT).query('SELECT 1 FROM a_table_that_is_not_there', { type: QueryTypes.SELECT })
      .catch((error) => { sawMissingTable = error; });
    ok('CONTROL: a missing table really raises 1146', sawMissingTable !== null && sawMissingTable.original.errno === 1146);
    ok('noSuchTable() says yes to 1146', rules.noSuchTable(sawMissingTable) === true);

    let sawBadColumn = null;
    await connection(TENANT).query('SELECT site_uuid FROM ring_groups', { type: QueryTypes.SELECT })
      .catch((error) => { sawBadColumn = error; });
    ok('CONTROL: an unknown column really raises 1054', sawBadColumn !== null && sawBadColumn.original.errno === 1054);
    ok('D-13: noSuchTable() says NO to 1054, so it cannot be swallowed', rules.noSuchTable(sawBadColumn) === false);
    ok('D-13: noSuchTable() says no to a lock timeout', rules.noSuchTable(new Error('ER_LOCK_WAIT_TIMEOUT: lock wait timeout exceeded')) === false);
    ok('D-13: noSuchTable() says no to access denied', rules.noSuchTable(new Error("Access denied for user 'x'@'y'")) === false);

    const snapshot = await load();

    if (MUTANT) {
      /* The whole point. The old column list against the real schema must land
         in the fail-safe, NOT read as a company with no departments. */
      const groupsUnreadable = snapshot.unreadable.some((line) => line.startsWith('groups:'));
      ok('MUTANT: the dead column list trips the fail-safe', groupsUnreadable);
      ok('MUTANT: the reason names the real server error', snapshot.unreadable.some((line) => /Unknown column/i.test(line)));
      ok('MUTANT: it is NOT silently read as "no departments"',
        !(Object.keys(snapshot.groups).length === 0 && !groupsUnreadable));
      console.log(`\n${passed} passed, ${failed} failed  (mutant run)`);
      console.log(groupsUnreadable
        ? 'MUTANT CAUGHT: the old column list held the purge instead of reading as "no departments". exit 0.'
        : 'MUTANT ESCAPED: the old column list was swallowed again. exit 1.');
      /* A mutant run passes only when the mutant was CAUGHT. */
      return failed === 0 && groupsUnreadable ? 0 : 1;
    }

    /* -- 1 · D-13 · the department rung is alive against the real schema ------ */
    is('D-13: departments load from forward_call_actions + site', Object.keys(snapshot.groups).sort(), ['1001', '4004', '5005']);
    is('D-13: the department keeps 365 days', snapshot.groups['1001'].retention, { mode: 'days', days: 365 });
    is('D-13: the office uuid comes out of the site JSON', snapshot.groups['1001'].site_uuid, OFFICE);
    is('D-13: a department with no site resolves with no office', snapshot.groups['5005'].site_uuid, null);
    is('D-13: nothing was unreadable except the absent hold table',
      snapshot.unreadable.filter((line) => !line.startsWith('mailbox holds') && !line.startsWith('company legal hold')), []);

    /* -- 2 · D-2 · live rows only, and an explicit owner precedence ---------- */
    ok('D-2: the soft-deleted person on 1001 was not loaded', snapshot.people['1001'] === undefined);
    is('D-2: the live people are exactly the live rows', Object.keys(snapshot.people).sort(), ['2002', '3003', '4004']);
    is('D-2: owner precedence is written down', rules.OWNER_PRECEDENCE, ['person', 'group']);

    const on1001 = rules.levelsForMailbox(snapshot, '1001');
    is('D-2: a deleted person no longer shadows the live DEPARTMENT on 1001', on1001.group, { mode: 'days', days: 365 });
    is('D-2: and that mailbox resolves at the department', rules.resolveRetention(on1001).source, 'group');

    /* -- 3 · D-2 · two live holders -> fail-safe, with a report line --------- */
    ok('D-2: two live people on 3003 is contested', typeof snapshot.contested['3003'] === 'string');
    ok('D-2: a live person and a live department on 4004 is contested', typeof snapshot.contested['4004'] === 'string');
    const contestedHold = rules.holdForMailbox({ ...snapshot, companyHold: null }, '3003');
    ok('D-2: a contested mailbox is held', contestedHold !== null && contestedHold.scope === 'mailbox');
    const contestedVerdict = rules.shouldPurge({ start_stamp: daysAgo(900) }, rules.levelsForMailbox(snapshot, '3003'), contestedHold, NOW);
    ok('D-2: nothing is purged from a contested mailbox', contestedVerdict.purge === false);
    ok('D-2: and the report line says why', /claim this extension/.test(contestedVerdict.reason));
    const cleanHold = rules.holdForMailbox({ ...snapshot, companyHold: null }, '2002');
    ok('CONTROL: an uncontested mailbox is NOT held', cleanHold === null);

    /* -- 4 · D-3 · the hold tables are missing, so nothing may be purged ----- */
    const holdMissing = snapshot.unreadable.some((line) => line.startsWith('mailbox holds'));
    ok('D-3: a missing voicemail_legal_holds is UNKNOWN, not "no holds"', holdMissing);
    const companyHold = await rules.companyHoldState(COMPANY, connection(CENTRAL), QueryTypes);
    is('D-3: a missing retention_policies is UNKNOWN too', companyHold.state, 'unknown');
    ok('D-3: and it says which table', /retention_policies/.test(companyHold.reason));

    /* -- 5 · the migration, rehearsed here and nowhere else ------------------ */
    const up = readFileSync(join(PACKAGE, 'migrations', '2026-09-21-voicemail-holds.sql'), 'utf8');
    const down = readFileSync(join(PACKAGE, 'migrations', '2026-09-21-voicemail-holds.down.sql'), 'utf8');
    mustRun(up, CENTRAL);
    const afterUp = parseRows(mustRun("SELECT table_name FROM information_schema.tables WHERE table_schema='" + CENTRAL + "' AND table_name IN ('retention_policies','voicemail_legal_holds') ORDER BY table_name", CENTRAL));
    is('D-3: the migration creates both tables', afterUp.map((row) => row.TABLE_NAME || row.table_name), ['retention_policies', 'voicemail_legal_holds']);
    const second = mysqlRun(up, CENTRAL);
    ok('D-3: a second run of the migration is a no-op, not an error', second.status === 0);
    const afterSecond = parseRows(mustRun("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema='" + CENTRAL + "' AND table_name IN ('retention_policies','voicemail_legal_holds')", CENTRAL));
    is('D-3: and it still creates exactly two tables', afterSecond[0].n, '2');

    /* Now that the tables exist, the sweep can tell held from clear. */
    const clearState = await rules.companyHoldState(COMPANY, connection(CENTRAL), QueryTypes);
    is('D-3: with the table present and no hold, the answer is CLEAR', clearState.state, 'clear');
    mustRun(`INSERT INTO retention_policies (uuid, company_uuid, data_type, legal_hold, reason) VALUES ('hold-1', '${COMPANY.uuid}', 'voicemail', 1, 'litigation')`, CENTRAL);
    const heldState = await rules.companyHoldState(COMPANY, connection(CENTRAL), QueryTypes);
    is('D-3: a placed company hold reads back as HELD', heldState.state, 'held');
    mustRun(`INSERT INTO voicemail_legal_holds (uuid, company_uuid, mailbox_extension, reason) VALUES ('mbhold-1', '${COMPANY.uuid}', '2002', 'named in a case')`, CENTRAL);
    const withHolds = await load();
    ok('D-3: a per-mailbox hold is read once the table exists', withHolds.mailboxHolds['2002'] !== undefined);
    ok('D-3: and "mailbox holds" is no longer unreadable', !withHolds.unreadable.some((line) => line.startsWith('mailbox holds')));

    /* -- 6 · SPEC TEST 2, runnable at last ---------------------------------- */
    const spec = await load();
    const deptLevels = rules.levelsForMailbox(spec, '1001');
    const deptVerdict = rules.shouldPurge({ start_stamp: daysAgo(31) }, deptLevels, rules.holdForMailbox({ ...spec, companyHold: null }, '1001'), NOW);
    ok('SPEC 2: company 30, department 365 -> a 31-day-old department message is KEPT', deptVerdict.purge === false);
    is('SPEC 2: and the level that kept it is the department', deptVerdict.source, 'group');
    const personLevels = rules.levelsForMailbox(spec, '5555');
    const personVerdict = rules.shouldPurge({ start_stamp: daysAgo(31) }, personLevels, null, NOW);
    ok('SPEC 2 CONTROL: a mailbox with no rule of its own IS due at 31 days under the company 30', personVerdict.purge === true);
    is('SPEC 2 CONTROL: and the level is the company', personVerdict.source, 'company');
    const heldVerdict = rules.shouldPurge({ start_stamp: daysAgo(31) },
      personLevels, { scope: 'company', mailbox: null, reason: 'company legal hold' }, NOW);
    ok('SPEC 2: legal hold beats both', heldVerdict.purge === false && heldVerdict.source === 'hold');

    /* -- 7 · D-4 · an office lock with no value of its own ------------------- */
    const lockedNoValue = rules.resolveRetention({ company: { mode: 'days', days: 30 }, office: null, officeLocked: true, person: { mode: 'days', days: 900 } });
    ok('D-4: an office that locks but states no rule keeps the lock', lockedNoValue.locked === true);
    is('D-4: and the value below it is handed down read-only', lockedNoValue.source, 'person');
    const lockedWithValue = rules.resolveRetention({ company: { mode: 'days', days: 30 }, office: { mode: 'days', days: 60 }, officeLocked: true, person: { mode: 'days', days: 900 } });
    is('CONTROL: an office that locks AND states a rule still wins with its own', lockedWithValue.source, 'office');

    /* -- 8 · the down migration ---------------------------------------------- */
    mustRun(down, CENTRAL);
    const afterDown = parseRows(mustRun("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema='" + CENTRAL + "' AND table_name IN ('retention_policies','voicemail_legal_holds')", CENTRAL));
    is('D-3: the down migration removes exactly what the up one created', afterDown[0].n, '0');
    const afterRollback = await rules.companyHoldState(COMPANY, connection(CENTRAL), QueryTypes);
    is('D-3: and the sweep goes back to UNKNOWN, which holds', afterRollback.state, 'unknown');

    console.log(`\n${passed} passed, ${failed} failed`);
    return failed === 0 ? 0 : 1;
  } finally {
    removeContainer();
  }
};

main().then((code) => { process.exitCode = code; }).catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  removeContainer();
  process.exitCode = 1;
});
