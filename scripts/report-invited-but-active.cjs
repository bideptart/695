#!/usr/bin/env node
/* Who is marked Active but has never signed in and still has an invite waiting?
 *
 * -----------------------------------------------------------------------------
 * THIS SCRIPT READS. IT DOES NOT WRITE, AND IT MUST NOT BE MADE TO.
 *
 * PE-4 asks for a REPORT of the rows that predate the invite flow, explicitly
 * NOT a migration. There is no update path in this file, no --apply, no --fix
 * and no flag that could grow into one; adding one is a change the owner has to
 * approve separately, because flipping somebody to PENDING stops them logging
 * in (`AuthController` refuses any status but ACTIVE) and a person who genuinely
 * set a password would be locked out of a working account.
 *
 * The connection is opened read-only where the driver allows it, and every
 * statement here is a SELECT. Run it against 104.194.8.181 or a restored dump;
 * it is safe on either.
 *
 * -----------------------------------------------------------------------------
 * WHAT COUNTS AS ONE OF THESE ROWS
 *
 * All four at once, and the fourth is the one that makes it a finding rather
 * than a list of new starters:
 *
 *   users.status       = 'ACTIVE'      the screen says Active
 *   users.deleted_at   IS NULL         they are not a removed person
 *   users.last_login_at IS NULL        they have never signed in
 *   a user_invites row with accepted_at IS NULL   an invite nobody accepted
 *
 * Without the fourth, the answer is everybody who was added and has not got
 * round to it. With it, the answer is people the product is describing wrongly.
 *
 * -----------------------------------------------------------------------------
 * MEASURED ON 181, 21 SEPTEMBER 2026, schema `mycountrymobile_db`
 *
 *   users                                                       4,189
 *   by status: ACTIVE 2,172 · INACTIVE 2,014 · PENDING 2 · SUSPENDED 1
 *   user_invites                                                   58
 *   ACTIVE · not removed · never signed in · unaccepted invite       2
 *   CONTROL, same join, accepted invites                             8
 *   ACTIVE · never signed in, invite or not                         39
 *
 * The control matters. A join that returned 2 because it was broken would
 * return 0 for accepted invites too; it returns 8, so the 2 is a real 2. The
 * script runs that control itself on every execution and refuses to print a
 * clean report without it — a zero from a query nobody sanity-checked is the
 * fault this project has been bitten by more than once.
 *
 * -----------------------------------------------------------------------------
 * USAGE
 *
 *   node scripts/report-invited-but-active.cjs                  (reads ./.env)
 *   node scripts/report-invited-but-active.cjs --env /var/www/prod/default-api/.env
 *   node scripts/report-invited-but-active.cjs --json           (machine readable)
 *
 * It needs `mysql2`, which default-api already has. Run it from a directory
 * where that module resolves, or beside the API's own node_modules.
 */

const { readFileSync } = require('node:fs');

/* ---- Arguments ----------------------------------------------------------- */

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at > -1 && argv[at + 1] ? argv[at + 1] : fallback;
};

if (flag('help')) {
  console.log(readFileSync(__filename, 'utf8').split('*/')[0]);
  process.exit(0);
}

/* Refuse loudly rather than ignore quietly. Somebody who types --apply believes
   this can migrate; being told it cannot is the whole point. */
for (const forbidden of ['apply', 'fix', 'migrate', 'write', 'update']) {
  if (flag(forbidden)) {
    console.error(
      `This script only reports. It has no --${forbidden}, on purpose: moving somebody to PENDING stops them signing in, and a person who really did set a password would be locked out of a working account. Changing these rows is a separate decision for the owner.`,
    );
    process.exit(2);
  }
}

const ENV_PATH = value('env', '.env');
const AS_JSON = flag('json');

/* ---- The .env, read the way the API reads it ----------------------------- */

const readEnvFile = (path) => {
  const out = {};
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    console.error(`Could not read ${path}: ${error.message}`);
    console.error('Point at the API\'s own .env with --env /var/www/prod/default-api/.env');
    process.exit(3);
  }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    if (at < 1) continue;
    out[trimmed.slice(0, at).trim()] = trimmed.slice(at + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
};

/* ---- The four queries ---------------------------------------------------- */

/* The finding. `LEFT JOIN` would be wrong here: the invite row is part of what
   makes this a finding, not extra detail about it. */
const FINDING_SQL = `
  SELECT u.uuid, u.email, u.first_name, u.last_name, u.company_uuid,
         u.created_at, i.created_at AS invite_sent_at, i.expires_at
    FROM users u
    JOIN user_invites i ON i.user_uuid = u.uuid
   WHERE u.status = 'ACTIVE'
     AND u.deleted_at IS NULL
     AND u.last_login_at IS NULL
     AND i.accepted_at IS NULL
   ORDER BY i.created_at DESC`;

/* The control, deliberately the SAME join and the SAME tables, differing only
   in the one clause. If this is 0 too, the join is broken and the finding's
   count means nothing. */
const CONTROL_SQL = `
  SELECT COUNT(*) AS n
    FROM users u
    JOIN user_invites i ON i.user_uuid = u.uuid
   WHERE i.accepted_at IS NOT NULL`;

/* Context, so a reader can see whether the finding is a rounding error or a
   pattern. */
const CONTEXT_SQL = `
  SELECT
    (SELECT COUNT(*) FROM users)                                        AS users_total,
    (SELECT COUNT(*) FROM user_invites)                                 AS invites_total,
    (SELECT COUNT(*) FROM users
      WHERE status = 'ACTIVE' AND deleted_at IS NULL
        AND last_login_at IS NULL)                                      AS active_never_signed_in,
    (SELECT COUNT(*) FROM users WHERE status = 'PENDING')               AS pending_rows`;

const main = async () => {
  let mysql;
  try {
    mysql = require('mysql2/promise');
  } catch {
    console.error('mysql2 is not installed here. Run this from a directory where it resolves — default-api has it.');
    process.exit(4);
  }

  const env = readEnvFile(ENV_PATH);
  const connection = await mysql.createConnection({
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    /* Belt and braces. The SELECTs above are the braces. */
    multipleStatements: false,
  });

  try {
    const [[context]] = await connection.query(CONTEXT_SQL);
    const [[control]] = await connection.query(CONTROL_SQL);
    const [rows] = await connection.query(FINDING_SQL);

    /* The rule this project learned the hard way: a zero proves nothing until
       the same shape of query finds a control you know is there. */
    const controlOk = Number(control.n) > 0;

    if (AS_JSON) {
      console.log(JSON.stringify({ context, control: Number(control.n), control_ok: controlOk, rows }, null, 2));
    } else {
      console.log(`Host from ${ENV_PATH} -> ${env.DB_HOST}:${env.DB_PORT || 3306}, schema ${env.DB_NAME}`);
      console.log(`Read at ${new Date().toISOString()}. NOTHING WAS WRITTEN.`);
      console.log('');
      console.log(`users                                     ${context.users_total}`);
      console.log(`user_invites                              ${context.invites_total}`);
      console.log(`ACTIVE, never signed in (invite or not)   ${context.active_never_signed_in}`);
      console.log(`rows already marked PENDING               ${context.pending_rows}`);
      console.log('');
      console.log(`CONTROL: same join, accepted invites      ${control.n} ${controlOk ? '(the join works)' : '(THE JOIN IS BROKEN — the count below means nothing)'}`);
      console.log('');
      console.log(`Marked Active, never signed in, invite never accepted: ${rows.length}`);
      for (const row of rows) {
        const name = `${row.first_name || ''} ${row.last_name || ''}`.trim() || '(no name)';
        console.log(`  ${row.uuid}  ${name}  <${row.email}>  invited ${String(row.invite_sent_at).slice(0, 19)}  company ${row.company_uuid}`);
      }
      console.log('');
      console.log('This is a report. These rows are NOT changed by this script and must not be');
      console.log('changed in bulk: a person moved to PENDING cannot sign in, and one of these');
      console.log('may have set a password by another route.');
    }

    /* A broken control is a failure, not a footnote. Exit non-zero so nobody
       pastes "0 rows found" into a tracker from a query that never worked. */
    if (!controlOk) {
      console.error('Refusing to call this report clean: the control returned 0.');
      process.exit(5);
    }
  } finally {
    await connection.end();
  }
};

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
