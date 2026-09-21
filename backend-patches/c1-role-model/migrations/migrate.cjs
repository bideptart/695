#!/usr/bin/env node
/* C1 migration runner. DRY RUN IS THE DEFAULT.
 *
 *   node migrate.cjs                                     plan only, writes nothing
 *   node migrate.cjs --apply --i-am-a-sandbox            run 001 then 003 forward
 *   node migrate.cjs --apply --i-am-a-sandbox --reverse  run 004 then 002 back
 *   node migrate.cjs --apply --i-am-a-sandbox --only=003 run one step
 *   node migrate.cjs --fingerprint                       print one line per person
 *
 * Connection comes from the environment, never from a file on a live host:
 *   MCM_DB_HOST MCM_DB_PORT MCM_DB_USER MCM_DB_PASS MCM_DB_NAME
 *
 * THREE INDEPENDENT REFUSALS guard the live database. Each one can refuse on its own and
 * none of them can satisfy another, so they cannot collapse into one on a loopback address:
 *   1. the target host is RESOLVED, and refused if it is a live name or resolves to a live IP
 *   2. the schema name is refused if it is a live one, with no override of any kind
 *   3. --apply requires the --i-am-a-sandbox token on the command line, which no variable can set
 */

const { spawnSync } = require('node:child_process');
const { readFileSync, writeFileSync, existsSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');
const net = require('node:net');
const dns = require('node:dns').promises;

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const APPLY = has('--apply');
const REVERSE = has('--reverse');
const SANDBOX_TOKEN = has('--i-am-a-sandbox');
const FINGERPRINT_ONLY = has('--fingerprint');
const ONLY = (argv.find((a) => a.startsWith('--only=')) || '--only=').slice(7);
const OUT_DIR = (argv.find((a) => a.startsWith('--out=')) || '--out=.').slice(6);

const cfg = {
  host: process.env.MCM_DB_HOST || '127.0.0.1',
  port: process.env.MCM_DB_PORT || '3306',
  user: process.env.MCM_DB_USER || 'root',
  pass: process.env.MCM_DB_PASS || '',
  name: process.env.MCM_DB_NAME || '',
};

const die = (message) => { console.error(`\nREFUSED: ${message}\n`); process.exit(2); };

const LIVE_HOST_NAMES = ['104.194.8.181', 'api2.mycountrymobile.com', 'mcm-api-new', 'unified.mycountrymobile.com'];
const LIVE_IPS = ['104.194.8.181'];
const LIVE_SCHEMAS = ['mycountrymobile_db'];

const SNAPSHOT = '000-snapshot-table.sql';
const FORWARD = ['001-role-model-up.sql', '003-permission-key-shape-up.sql'];
const BACKWARD = ['004-permission-key-shape-down.sql', '002-role-model-down.sql'];

/* ---- guard 1: resolve the target host for real -------------------------- */
async function guardHost() {
  const h = cfg.host.trim().toLowerCase();
  if (LIVE_HOST_NAMES.includes(h)) {
    die(`"${cfg.host}" is a live host name. Role migration is sandbox-only. (guard 1 of 3: host)`);
  }
  let addresses;
  if (net.isIP(h)) {
    addresses = [h];
  } else {
    try {
      addresses = (await dns.lookup(h, { all: true })).map((a) => a.address);
    } catch (e) {
      die(`"${cfg.host}" could not be resolved (${e.code || e.message}), so it cannot be shown NOT to be the live host. (guard 1 of 3: host)`);
    }
  }
  const hit = addresses.filter((a) => LIVE_IPS.includes(a));
  if (hit.length) {
    die(`"${cfg.host}" resolves to ${hit.join(', ')}, which is the live API host. (guard 1 of 3: host)`);
  }
  return addresses;
}

/* ---- guard 2: the schema denylist, with no override --------------------- */
function guardSchema() {
  if (!cfg.name) die('set MCM_DB_NAME. This tool does not guess which database you meant.');
  if (LIVE_SCHEMAS.includes(cfg.name.trim())) {
    die(`the schema "${cfg.name}" is a live one. Load your copy under a different name; there is no override for this. (guard 2 of 3: schema)`);
  }
}

/* ---- guard 3: an explicit token, on the command line only --------------- */
function guardToken() {
  if (process.env.MCM_I_AM_A_SANDBOX !== undefined) {
    die('MCM_I_AM_A_SANDBOX is not honoured. An environment variable inherited from a shell is not a decision. Pass --i-am-a-sandbox on the command line. (guard 3 of 3: token)');
  }
  if (APPLY && !SANDBOX_TOKEN) {
    die('--apply writes to the database, so it needs --i-am-a-sandbox on the command line as well. (guard 3 of 3: token)');
  }
}

/* ---- running SQL -------------------------------------------------------- */
const mysql = (args, input) => {
  // --protocol=TCP, or "localhost" quietly becomes a UNIX socket and the host guard 1 checked is not the server reached.
  const base = ['--protocol=TCP', '-h', cfg.host, '-P', String(cfg.port), '-u', cfg.user, cfg.name];
  const env = Object.assign({}, process.env);
  if (cfg.pass) env.MYSQL_PWD = cfg.pass;
  delete env.MCM_I_AM_A_SANDBOX;
  const r = spawnSync('mysql', base.concat(args), { input, encoding: 'utf8', env });
  if (r.error) die(`could not run the mysql client: ${r.error.message}`);
  const err = (r.stderr || '').split('\n').filter((l) => l && !/Using a password/i.test(l)).join('\n');
  return { code: r.status, out: r.stdout || '', err };
};

const runFile = (file) => {
  const path = join(__dirname, file);
  if (!existsSync(path)) die(`${file} is missing`);
  const r = mysql(['-N', '-B'], readFileSync(path, 'utf8'));
  for (const line of r.out.split('\n')) {
    if (/^(DRIFT|CONFLICT|SKIPPED)\b/.test(line)) console.log(`  ${line}`);
  }
  if (r.code !== 0) {
    if (r.out.trim()) console.error(r.out.trim());
    console.error(r.err);
    die(`${file} failed (exit ${r.code}) and nothing further was run`);
  }
  return r;
};

const fingerprint = () => {
  const r = mysql(['-N', '-B'], readFileSync(join(__dirname, 'fingerprint.sql'), 'utf8'));
  if (r.code !== 0) { console.error(r.err); die(`the fingerprint query failed (exit ${r.code})`); }
  const lines = r.out.split('\n').filter(Boolean).sort();
  if (lines.length === 0) die('the fingerprint came back with 0 people. A fingerprint of nobody compares equal to anything and proves nothing.');
  return lines;
};

const digest = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);
const effOf = (lines) => lines.map((l) => { const f = l.split('|'); return `${f[0]}|${f[11]}`; });

const writeFingerprint = (file, lines) => {
  writeFileSync(file, lines.join('\n') + '\n');
  const st = statSync(file);
  if (st.size === 0) die(`${file} was written empty. Refusing to leave a file behind that would compare equal to another empty one.`);
};

const diff = (before, after) => {
  const b = new Map(before.map((l) => [l.split('|')[0], l]));
  const a = new Map(after.map((l) => [l.split('|')[0], l]));
  const moved = [];
  for (const [uuid, line] of a) {
    const was = b.get(uuid);
    if (was === undefined) moved.push({ uuid, kind: 'ADDED', after: line });
    else if (was !== line) moved.push({ uuid, kind: 'CHANGED', before: was, after: line });
  }
  for (const [uuid, line] of b) if (!a.has(uuid)) moved.push({ uuid, kind: 'REMOVED', before: line });
  return moved;
};

/* ---- go ----------------------------------------------------------------- */
async function main() {
  guardSchema();
  guardToken();
  const addresses = await guardHost();

  const probe = mysql(['-N', '-B', '-e', 'SELECT COUNT(*) FROM users']);
  if (probe.code !== 0) { console.error(probe.err); die('cannot read the users table. Check the connection settings.'); }
  console.log(`\ndatabase   ${cfg.user}@${cfg.host}:${cfg.port}/${cfg.name}  (resolved ${addresses.join(', ')})`);
  console.log(`people     ${probe.out.trim()}`);

  const before = fingerprint();
  console.log(`fingerprint BEFORE  ${before.length} people, digest ${digest(before)}, effective ${digest(effOf(before))}`);

  if (FINGERPRINT_ONLY) {
    const file = join(OUT_DIR, 'fingerprint-before.txt');
    writeFingerprint(file, before);
    console.log(`written    ${file}`);
    process.exit(0);
  }

  let steps = REVERSE ? BACKWARD : FORWARD;
  if (ONLY) {
    steps = steps.filter((s) => s.startsWith(ONLY));
    if (steps.length === 0) die(`--only=${ONLY} matches no step in ${REVERSE ? 'the reverse' : 'the forward'} direction.`);
  }

  if (!APPLY) {
    console.log(`\nDRY RUN. Nothing was written.`);
    for (const s of steps) console.log(`would run  ${s}`);
    console.log(`\nTo run it for real add --apply --i-am-a-sandbox. To see what it would do to each person,`);
    console.log(`run --fingerprint before and after and diff the two files.\n`);
    writeFingerprint(join(OUT_DIR, 'fingerprint-before.txt'), before);
    process.exit(0);
  }

  runFile(SNAPSHOT);
  for (const s of steps) {
    console.log(`\nrunning    ${s}`);
    runFile(s);
  }

  const after = fingerprint();
  console.log(`fingerprint AFTER   ${after.length} people, digest ${digest(after)}, effective ${digest(effOf(after))}`);
  writeFingerprint(join(OUT_DIR, 'fingerprint-before.txt'), before);
  writeFingerprint(join(OUT_DIR, 'fingerprint-after.txt'), after);

  const moved = diff(before, after);
  const effMoved = diff(effOf(before), effOf(after));
  console.log(`\npeople whose stored role tree moved:    ${moved.length} of ${after.length}`);
  console.log(`people whose effective permissions moved: ${effMoved.length} of ${after.length}`);
  for (const row of moved.slice(0, 40)) {
    console.log(`  ${row.kind}  ${row.uuid}`);
    if (row.before) console.log(`     was  ${row.before}`);
    if (row.after) console.log(`     now  ${row.after}`);
  }
  if (moved.length > 40) console.log(`  ... and ${moved.length - 40} more, in fingerprint-after.txt`);
  console.log('');
}

main().catch((e) => { console.error(e); process.exit(1); });
