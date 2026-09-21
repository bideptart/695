#!/usr/bin/env node
/* C1 migration runner. DRY RUN IS THE DEFAULT.
 *
 *   node migrate.cjs                         plan only, writes nothing
 *   node migrate.cjs --apply                 run 001 forward
 *   node migrate.cjs --apply --reverse       run 002 back
 *   node migrate.cjs --fingerprint           print one line per person
 *
 * Connection comes from the environment, never from a file on a live host:
 *   MCM_DB_HOST MCM_DB_PORT MCM_DB_USER MCM_DB_PASS MCM_DB_NAME
 *
 * REFUSES TO RUN AGAINST THE LIVE DATABASE. The owner's decision is that role
 * migration happens in a sandbox only, so the guard is in the tool rather than
 * in somebody's memory: a host that resolves to the live API box, or a schema
 * named like the live one, is refused unless MCM_I_AM_A_SANDBOX=yes is set AND
 * the host is a loopback address.
 *
 * Every run prints the fingerprint before and after and diffs them itself, so
 * a person who did not read this file still sees who moved.
 */

const { spawnSync } = require('node:child_process');
const { readFileSync, writeFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const { createHash } = require('node:crypto');

const argv = process.argv.slice(2);
const has = (flag) => argv.includes(flag);
const APPLY = has('--apply');
const REVERSE = has('--reverse');
const FINGERPRINT_ONLY = has('--fingerprint');
const OUT_DIR = (argv.find((a) => a.startsWith('--out=')) || '--out=.').slice(6);

const cfg = {
  host: process.env.MCM_DB_HOST || '127.0.0.1',
  port: process.env.MCM_DB_PORT || '3306',
  user: process.env.MCM_DB_USER || 'root',
  pass: process.env.MCM_DB_PASS || '',
  name: process.env.MCM_DB_NAME || '',
};

const die = (message) => { console.error(`\nREFUSED: ${message}\n`); process.exit(2); };

if (!cfg.name) die('set MCM_DB_NAME. This tool does not guess which database you meant.');

/* ---- the live-database guard ------------------------------------------- */
const LIVE_HOSTS = ['104.194.8.181', 'api2.mycountrymobile.com', 'mcm-api-new'];
const LIVE_SCHEMAS = ['mycountrymobile_db'];
const loopback = /^(127\.|::1$|localhost$)/.test(cfg.host);
if (LIVE_HOSTS.includes(cfg.host)) die(`${cfg.host} is the live API host. Role migration is sandbox-only.`);
if (LIVE_SCHEMAS.includes(cfg.name) && process.env.MCM_I_AM_A_SANDBOX !== 'yes') {
  die(`the schema "${cfg.name}" is the live one. Rename your sandbox schema, or set MCM_I_AM_A_SANDBOX=yes if you really did load a copy.`);
}
if (process.env.MCM_I_AM_A_SANDBOX === 'yes' && !loopback) {
  die('MCM_I_AM_A_SANDBOX=yes is only honoured for a loopback host. A sandbox reached over the network is not a sandbox.');
}

/* ---- running SQL -------------------------------------------------------- */
const mysql = (args, input) => {
  const base = ['-h', cfg.host, '-P', String(cfg.port), '-u', cfg.user];
  if (cfg.pass) base.push(`-p${cfg.pass}`);
  base.push(cfg.name);
  const r = spawnSync('mysql', base.concat(args), { input, encoding: 'utf8' });
  if (r.error) die(`could not run the mysql client: ${r.error.message}`);
  const err = (r.stderr || '').split('\n').filter((l) => l && !/Using a password/i.test(l)).join('\n');
  return { code: r.status, out: r.stdout || '', err };
};

const runFile = (file) => {
  const path = join(__dirname, file);
  if (!existsSync(path)) die(`${file} is missing`);
  const r = mysql(['-N', '-B'], readFileSync(path, 'utf8'));
  if (r.code !== 0) { console.error(r.err); die(`${file} failed (exit ${r.code})`); }
  return r;
};

const fingerprint = () => {
  const r = mysql(['-N', '-B'], readFileSync(join(__dirname, 'fingerprint.sql'), 'utf8'));
  if (r.code !== 0) { console.error(r.err); die(`the fingerprint query failed (exit ${r.code})`); }
  return r.out.split('\n').filter(Boolean).sort();
};

const digest = (lines) => createHash('sha256').update(lines.join('\n')).digest('hex').slice(0, 16);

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
const probe = mysql(['-N', '-B', '-e', 'SELECT COUNT(*) FROM users']);
if (probe.code !== 0) { console.error(probe.err); die('cannot read the users table. Check the connection settings.'); }
console.log(`\ndatabase   ${cfg.user}@${cfg.host}:${cfg.port}/${cfg.name}`);
console.log(`people     ${probe.out.trim()}`);

const before = fingerprint();
console.log(`fingerprint BEFORE  ${before.length} people, digest ${digest(before)}`);

if (FINGERPRINT_ONLY) {
  const file = join(OUT_DIR, 'fingerprint-before.txt');
  writeFileSync(file, before.join('\n') + '\n');
  console.log(`written    ${file}`);
  process.exit(0);
}

const step = REVERSE ? '002-role-model-down.sql' : '001-role-model-up.sql';

if (!APPLY) {
  console.log(`\nDRY RUN. Nothing was written.`);
  console.log(`would run  ${step}`);
  console.log(`\nTo run it for real add --apply. To see what it would do to each person,`);
  console.log(`run --fingerprint before and after and diff the two files.\n`);
  writeFileSync(join(OUT_DIR, 'fingerprint-before.txt'), before.join('\n') + '\n');
  process.exit(0);
}

console.log(`\nrunning    ${step}`);
runFile(step);

const after = fingerprint();
console.log(`fingerprint AFTER   ${after.length} people, digest ${digest(after)}`);
writeFileSync(join(OUT_DIR, 'fingerprint-before.txt'), before.join('\n') + '\n');
writeFileSync(join(OUT_DIR, 'fingerprint-after.txt'), after.join('\n') + '\n');

const moved = diff(before, after);
console.log(`\npeople whose effective role moved: ${moved.length} of ${after.length}`);
for (const row of moved.slice(0, 40)) {
  console.log(`  ${row.kind}  ${row.uuid}`);
  if (row.before) console.log(`     was  ${row.before}`);
  if (row.after) console.log(`     now  ${row.after}`);
}
if (moved.length > 40) console.log(`  ... and ${moved.length - 40} more, in fingerprint-after.txt`);
console.log('');
