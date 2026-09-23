/* N-5 and N-6 on backend-patches/c1-role-model/migrations/migrate.cjs.
 *
 * N-6 WAS. `OUT_DIR` defaulted to '.', and the DRY RUN - the default mode -
 * wrote `fingerprint-before.txt` into whatever directory you happened to be
 * standing in. The re-auditor hit it: running the sandbox proof from a repo
 * worktree left an untracked file in the repository root holding per-user
 * role, scope and permission-tree digests. Run on 181 it would leave a file on
 * a live host, against the read-only rule this programme works under.
 *
 * N-5 WAS. The header said the three refusals "cannot collapse into one on a
 * loopback address". On 181 itself with the app's own MCM_DB_HOST=127.0.0.1,
 * guard 1 is satisfied for free, so TWO of three bite there, not three.
 *
 * HOW THIS TEST DRIVES THE REAL WRITE PATH WITH NO DATABASE. A fake `mysql`
 * is put first on PATH. It answers the COUNT probe and the fingerprint query
 * with canned rows, so migrate.cjs runs its real main() - probe, fingerprint,
 * dry-run branch, --fingerprint branch - and every writeFileSync it would do,
 * it really does. No MySQL, no docker, no network.
 *
 * IT MUST BE ABLE TO FAIL. Section 0 re-runs the same harness against a
 * DELIBERATELY BROKEN copy of migrate.cjs whose out dir is '.' again, and
 * requires the leak to be detected. Without that, a green run would only mean
 * the harness never reached the code.
 *
 * Run: node tests/migrate-out-dir-test.cjs   (0 = pass, 1 = fail, 2 = cannot run)
 */

const assert = require('node:assert');
const { readFileSync, writeFileSync, mkdtempSync, mkdirSync, readdirSync, existsSync, rmSync, chmodSync, cpSync } = require("node:fs");
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = [resolve(process.cwd()), resolve(__dirname, '..')]
  .find((d) => existsSync(join(d, 'backend-patches/c1-role-model/migrations/migrate.cjs')));
if (!ROOT) {
  console.error('CANNOT RUN: backend-patches/c1-role-model/migrations/migrate.cjs not found from either the working directory or this file.');
  process.exit(2);
}
const MIGRATE = join(ROOT, 'backend-patches/c1-role-model/migrations/migrate.cjs');

let checks = 0, failed = 0;
const ok = (label, cond) => {
  checks += 1;
  if (cond) { console.log(`  ok    ${label}`); return; }
  failed += 1;
  console.log(`  FAIL  ${label}`);
};
const eq = (label, got, want) => {
  checks += 1;
  if (got === want) { console.log(`  ok    ${label}`); return; }
  failed += 1;
  console.log(`  FAIL  ${label}\n          got  ${JSON.stringify(got)}\n          want ${JSON.stringify(want)}`);
};

const scratch = mkdtempSync(join(tmpdir(), 'mcm-n6-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));

/* ---- the fake mysql ------------------------------------------------------ */
// 13 fields so effOf()'s f[11] is real; the digest only has to be stable.
const ROWS = [
  'aaaa-1|ADMIN|x|x|x|x|x|x|x|x|x|effA|x',
  'bbbb-2|AGENT|x|x|x|x|x|x|x|x|x|effB|x',
].join('\n');
const FAKE_BIN = join(scratch, 'bin');
mkdirSync(FAKE_BIN, { recursive: true });
const fakeMysql = join(FAKE_BIN, 'mysql');
writeFileSync(fakeMysql, [
  '#!/usr/bin/env node',
  'const a = process.argv.slice(2).join(" ");',
  'if (a.includes("SELECT COUNT(*) FROM users")) { process.stdout.write("2\\n"); process.exit(0); }',
  'let stdin = ""; try { stdin = require("node:fs").readFileSync(0, "utf8"); } catch (e) {}',
  `if (/uuid|settings|role/i.test(stdin)) { process.stdout.write(${JSON.stringify(ROWS)} + "\\n"); process.exit(0); }`,
  'process.exit(0);',
].join('\n'));
chmodSync(fakeMysql, 0o755);

const listFiles = (dir) => {
  const out = [];
  const walk = (d, rel) => {
    for (const name of readdirSync(d, { withFileTypes: true })) {
      if (name.name === '.git' || name.name === 'node_modules') continue;
      const next = join(d, name.name);
      if (name.isDirectory()) walk(next, rel ? `${rel}/${name.name}` : name.name);
      else out.push(rel ? `${rel}/${name.name}` : name.name);
    }
  };
  walk(dir, '');
  return out.sort();
};

/** Run one migrate.cjs invocation from a CLEAN working directory and report
 *  every file it left behind there. `script` lets section 0 point at a mutant. */
function runFrom(script, args, env) {
  const cwd = mkdtempSync(join(scratch, 'cwd-'));
  const r = spawnSync(process.execPath, [script].concat(args), {
    cwd,
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      PATH: `${FAKE_BIN}:${process.env.PATH}`,
      MCM_DB_HOST: '127.0.0.1',
      MCM_DB_NAME: 'mcm_sandbox',
      MCM_DB_PASS: 'sandbox',
    }, env || {}),
  });
  // MCM_I_AM_A_SANDBOX must not be inherited: guard 3 refuses outright on it.
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}`, left: listFiles(cwd), cwd };
}

/* ---- 0 · the harness can fail -------------------------------------------- */
console.log('\n0 · a deliberately broken copy is caught');
// The copy has to sit beside fingerprint.sql: migrate.cjs reads it from __dirname.
const mutantDir = join(scratch, 'migrations');
const mutant = join(mutantDir, 'migrate.cjs');
{
  cpSync(resolve(MIGRATE, '..'), mutantDir, { recursive: true });
  const src = readFileSync(MIGRATE, 'utf8');
  const broken = src
    .replace("if (OUT_ARG) return OUT_ARG;", "if (OUT_ARG) return OUT_ARG; return '.';")
    .replace(
      "    // N-6: a dry run writes nothing anywhere. --fingerprint is the way to get the file.",
      "    writeFingerprint(join(outDir(), 'fingerprint-before.txt'), before);",
    );
  ok('the mutant really differs from the shipped file', broken !== src);
  writeFileSync(mutant, broken);
  const m = runFrom(mutant, [], {});
  eq('MUTANT: the dry run exits 0', m.code, 0);
  ok('MUTANT: it leaves fingerprint-before.txt in the working directory (so this harness can see a leak)',
    m.left.includes('fingerprint-before.txt'));
}

/* ---- 1 · N-6, the shipped file ------------------------------------------- */
console.log('\n1 · N-6: a dry run writes nothing where it was run');
{
  const r = runFrom(MIGRATE, [], {});
  eq('the dry run exits 0', r.code, 0);
  ok('it says DRY RUN', /DRY RUN/.test(r.out));
  eq('and it left NOTHING in the working directory', r.left.join(','), '');
}

console.log('\n2 · N-6: --fingerprint still writes, and says where');
{
  const r = runFrom(MIGRATE, ['--fingerprint'], {});
  eq('--fingerprint exits 0', r.code, 0);
  eq('CONTROL: it wrote nothing into the working directory either', r.left.join(','), '');
  const named = (r.out.match(/^written\s+(\S+)$/m) || [])[1] || '';
  ok('it printed the path it wrote', named.length > 0);
  ok(`the path is under the system temp dir, not the repo (${named})`,
    named.startsWith(tmpdir()) && !named.startsWith(ROOT));
  ok('and the file is really there with the fingerprint in it',
    named && existsSync(named) && readFileSync(named, 'utf8').includes('aaaa-1'));
  if (named && existsSync(named)) rmSync(resolve(named, '..'), { recursive: true, force: true });
}

console.log('\n3 · N-6: --out= is still honoured, so the sandbox proof keeps working');
{
  const want = mkdtempSync(join(scratch, 'out-'));
  const r = runFrom(MIGRATE, ['--fingerprint', `--out=${want}`], {});
  eq('--fingerprint --out=DIR exits 0', r.code, 0);
  ok('the file landed in the directory that was asked for', existsSync(join(want, 'fingerprint-before.txt')));
  eq('and still nothing in the working directory', r.left.join(','), '');
}

console.log('\n4 · N-6: nothing new appears anywhere under the repository');
{
  // The repo is large; compare only the two directories a stray write would hit.
  const watched = [ROOT, join(ROOT, 'backend-patches/c1-role-model/migrations')];
  const before = watched.map(listFiles);
  runFrom(MIGRATE, [], {});
  runFrom(MIGRATE, ['--fingerprint'], {});
  const after = watched.map(listFiles);
  for (let i = 0; i < watched.length; i += 1) {
    const added = after[i].filter((f) => !before[i].includes(f));
    eq(`no new file under ${watched[i] === ROOT ? 'the repository root' : 'migrations/'}`, added.join(','), '');
  }
  ok('CONTROL: the walker can see files at all (the repo root is not empty)', before[0].length > 0);
}

/* ---- 5 · N-5, the header claims what holds ------------------------------- */
console.log('\n5 · N-5: the header claims exactly what holds on loopback');
{
  const src = readFileSync(MIGRATE, 'utf8');
  const header = src.slice(0, src.indexOf("const { spawnSync }"));
  ok('the header no longer claims the three cannot collapse on a loopback address',
    !/cannot collapse into one on a loopback/.test(header));
  ok('it names the loopback case and says TWO of the three bite there',
    /loopback/i.test(header) && /TWO of the three/.test(header));
  ok('it still names all three guards', /guard 1|1\./.test(header) && /schema/.test(header) && /--i-am-a-sandbox/.test(header));
  ok('and it says where the fingerprint files go', /temp dir/i.test(header) && /DRY RUN writes no fingerprint/i.test(header));
  // The guards themselves are unchanged: this defect was the sentence, not the code.
  eq('CONTROL: guard 1 still refuses the live IP by resolution', runFrom(MIGRATE, ['--apply', '--i-am-a-sandbox'], { MCM_DB_HOST: '104.194.8.181' }).code, 2);
  eq('CONTROL: guard 2 still refuses the live schema', runFrom(MIGRATE, ['--apply', '--i-am-a-sandbox'], { MCM_DB_NAME: 'mycountrymobile_db' }).code, 2);
  eq('CONTROL: guard 3 still refuses --apply with no argv token', runFrom(MIGRATE, ['--apply'], {}).code, 2);
  eq('CONTROL: and still refuses the environment variable', runFrom(MIGRATE, [], { MCM_I_AM_A_SANDBOX: 'yes' }).code, 2);
}

console.log(`\n${checks} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
