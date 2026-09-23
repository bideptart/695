/* C2 follow-up — the queue-reach cache, measured rather than asserted.
 *
 * WHAT IS BEING PROVEN. services/TenantApiService.js carries
 * MCM_RECORDING_SCOPE_V1, which awaits RecordingScopeService.listenReachOf()
 * before EVERY proxied report/call-list request. listenReachOf calls
 * QueueDutyScopeService.queuesOf and then watchableQueuesOf — two MongoDB round
 * trips per request. This file counts those round trips.
 *
 * IT USES THE REAL BYTES. The module under test is the compiled
 * services/RecordingScopeService.js read off 104.194.8.181, with
 * patch_default_api_reach_cache.py run over a copy of it. Nothing here is a
 * hand-written model of the change.
 *
 * IT MUST BE ABLE TO FAIL. §5 runs the SAME measurements against the
 * UNPATCHED live bytes and requires the counts to be the before numbers. If
 * the patched and unpatched trees measure the same, this file proves nothing.
 * MCM_REACH_BENCH_MUTANT=1 swaps in a cache that stores the VALUE instead of
 * the in-flight promise — the defect the incident document named — and the
 * whole file must then exit non-zero.
 *
 * Run: node tests/reach-cache-bench.cjs   (0 = pass, 2 = could not run)
 */

const assert = require('node:assert');
const { existsSync, mkdtempSync, mkdirSync, cpSync, writeFileSync, readFileSync, rmSync } = require('node:fs');
const { join, resolve, dirname } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');

const PKG = [
  resolve(process.cwd(), 'backend-patches/c2-recordings-scope'),
  resolve(__dirname, '..', 'backend-patches/c2-recordings-scope'),
].find((p) => existsSync(p));
if (!PKG) { console.error('REFUSED: backend-patches/c2-recordings-scope not found from cwd or beside this file.'); process.exit(2); }

/* The position on 181 at 22 Sep 2026 12:0x UTC, not the 21 Sep original:
   TenantApiService.js has moved on twice since then and the patcher pins the
   file it was actually written for. */
const PINNED = join(PKG, 'live-bytes-20260922/default-api/services');
const LIVE_SERVICE = join(PINNED, 'RecordingScopeService.js');
const LIVE_CALLER = join(PINNED, 'TenantApiService.js');
for (const f of [LIVE_SERVICE, LIVE_CALLER]) {
  if (!existsSync(f)) { console.error(`REFUSED: ${f} missing.`); process.exit(2); }
}

const MUTANT = process.env.MCM_REACH_BENCH_MUTANT === '1';

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
  checks += 1;
  try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
  catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};
const atMost = (label, actual, limit) => {
  checks += 1;
  if (actual <= limit) console.log(`  ok    ${label} (${actual} <= ${limit})`);
  else { failed += 1; console.log(`  FAIL  ${label}\n          got ${actual}, wanted at most ${limit}`); }
};

/* ================================================================== */
/* The rig: a dist tree holding the real module and counting stubs.    */
/* ================================================================== */

const scratch = mkdtempSync(join(tmpdir(), 'mcm-reach-'));

/* The stub QueueDutyScopeService counts every call. That count IS the
   measurement — the thing the cache is meant to reduce. */
const COUNTER_STUB = `
const counters = { queuesOf: 0, watchableQueuesOf: 0, company: 0 };
module.exports.counters = counters;
module.exports.default = {
  queuesOf: async (company, user) => { counters.queuesOf += 1; await new Promise((r) => setTimeout(r, 5)); return ['aaaaaaaaaaaaaaaaaaaaaaa1']; },
  watchableQueuesOf: async (company, user, candidates) => { counters.watchableQueuesOf += 1; await new Promise((r) => setTimeout(r, 5)); return candidates; },
};
`;

/* Same shape for the db-name lookup, which has the same value-not-promise
   defect and is on the same request path through rowByKey. */
const COMPANY_STUB = `
const counters = require('../services/QueueDutyScopeService').counters;
module.exports.default = {
  findOne: async () => { counters.company += 1; await new Promise((r) => setTimeout(r, 5)); return { uuid: 'co', db_name: 'mcm_test' }; },
};
`;

function buildTree(name, patched) {
  const root = join(scratch, name);
  mkdirSync(join(root, 'services'), { recursive: true });
  mkdirSync(join(root, 'models'), { recursive: true });
  cpSync(LIVE_SERVICE, join(root, 'services/RecordingScopeService.js'));
  cpSync(LIVE_CALLER, join(root, 'services/TenantApiService.js'));
  writeFileSync(join(root, 'services/QueueDutyScopeService.js'), COUNTER_STUB);
  writeFileSync(join(root, 'models/Company.js'), COMPANY_STUB);
  if (patched) {
    const run = spawnSync('python3', [join(PKG, 'patch_default_api_reach_cache.py'), '--root', root, '--apply'], { encoding: 'utf8' });
    if (run.status !== 0) {
      console.error('REFUSED: the reach-cache patcher would not apply to the live bytes.');
      console.error(run.stdout || run.stderr);
      process.exit(2);
    }
    if (MUTANT) {
      /* THE MUTANT. Exactly the defect the incident document named: cache the
         VALUE, not the in-flight promise. A cold key then stampedes and the
         concurrency measurements below must fail. */
      const p = join(root, 'services/RecordingScopeService.js');
      let body = readFileSync(p, 'utf8');
      body = body.replace(
        'var pending = RecordingScopeService.resolveReachOf(axes);\n        REACH_CACHE.set(key, { at: now, promise: pending });',
        'var pending = RecordingScopeService.resolveReachOf(axes);\n        pending.then(function (v) { REACH_CACHE.set(key, { at: Date.now(), promise: Promise.resolve(v) }); });'
      );
      writeFileSync(p, body);
    }
  }
  return root;
}

function load(root) {
  const p = join(root, 'services/RecordingScopeService.js');
  delete require.cache[require.resolve(p)];
  const svc = require(p).RecordingScopeService;
  const counters = require(join(root, 'services/QueueDutyScopeService.js')).counters;
  return { svc, counters };
}

const AUTH = { uuid: 'u-1', company_uuid: 'co-1', extension: '2009', role: 'USER' };
const OTHER = { uuid: 'u-2', company_uuid: 'co-1', extension: '2010', role: 'USER' };

/* One burst of N simultaneous call-list requests, as an office browser makes. */
async function burst(svc, auth, n) {
  await Promise.all(Array.from({ length: n }, () => svc.listenReachOf(auth)));
}

/* ================================================================== */
async function main() {
  const before = buildTree('before', false);
  const after = buildTree('after', true);

  console.log(`\n0. The rig${MUTANT ? '  [MUTANT — every measurement below must FAIL]' : ''}`);
  ok('the unpatched module does not carry the marker', readFileSync(join(before, 'services/RecordingScopeService.js'), 'utf8').includes('MCM_REACH_CACHE_V1'), false);
  ok('the patched module carries the marker', readFileSync(join(after, 'services/RecordingScopeService.js'), 'utf8').includes('MCM_REACH_CACHE_V1'), true);
  ok('the caller really does await listenReachOf on the call-list path', /report\/phone-call-list[\s\S]{0,400}listenReachOf/.test(readFileSync(LIVE_CALLER, 'utf8')), true);

  /* ---------------------------------------------------------------- */
  console.log('\n1. BEFORE — the cost this change exists to remove');
  {
    const { svc, counters } = load(before);
    await burst(svc, AUTH, 23);
    ok('23 simultaneous requests cost 23 queuesOf lookups', counters.queuesOf, 23);
    ok('... and 23 watchableQueuesOf lookups', counters.watchableQueuesOf, 23);
    const first = counters.queuesOf;
    await burst(svc, AUTH, 23);
    ok('a second burst one moment later costs 23 more', counters.queuesOf - first, 23);
  }

  /* ---------------------------------------------------------------- */
  console.log('\n2. AFTER — one lookup per person per TTL window');
  {
    process.env.MCM_REACH_CACHE_MS = '45000';
    const { svc, counters } = load(after);
    svc.clearReachCache();
    await burst(svc, AUTH, 23);
    atMost('23 simultaneous requests cost at most ONE queuesOf lookup', counters.queuesOf, 1);
    atMost('... and at most ONE watchableQueuesOf lookup', counters.watchableQueuesOf, 1);
    const first = counters.queuesOf;
    await burst(svc, AUTH, 200);
    ok('200 more inside the window cost NOTHING', counters.queuesOf - first, 0);
    ok('the answer is still the right one', await svc.listenReachOf(AUTH), { unresolved: false, queues: ['aaaaaaaaaaaaaaaaaaaaaaa1'] });
  }

  /* ---------------------------------------------------------------- */
  console.log('\n3. AFTER — what the cache must NOT do');
  {
    process.env.MCM_REACH_CACHE_MS = '45000';
    const { svc, counters } = load(after);
    svc.clearReachCache();
    await svc.listenReachOf(AUTH);
    const mine = counters.queuesOf;
    await svc.listenReachOf(OTHER);
    ok('a different person is a different key, so they pay their own lookup', counters.queuesOf - mine, 1);
    ok('cache holds one entry per person', svc.reachCacheSize(), 2);
    ok('invalidateReach forgets exactly one person', svc.invalidateReach('co-1', 'u-1'), true);
    ok('... and leaves the other alone', svc.reachCacheSize(), 1);
    await svc.listenReachOf(AUTH);
    ok('the forgotten person is looked up again', counters.queuesOf - mine, 2);
    ok('invalidateCompanyReach empties the company', svc.invalidateCompanyReach('co-1'), 2);
    ok('... leaving nothing', svc.reachCacheSize(), 0);
  }

  /* ---------------------------------------------------------------- */
  console.log('\n4. AFTER — the TTL, the off switch, and failing open');
  {
    process.env.MCM_REACH_CACHE_MS = '20';
    const { svc, counters } = load(after);
    svc.clearReachCache();
    await svc.listenReachOf(AUTH);
    const first = counters.queuesOf;
    await new Promise((r) => setTimeout(r, 40));
    await svc.listenReachOf(AUTH);
    ok('past the TTL, the reach is looked up again', counters.queuesOf - first, 1);

    process.env.MCM_REACH_CACHE_MS = '0';
    svc.clearReachCache();
    const off = counters.queuesOf;
    await burst(svc, AUTH, 5);
    ok('MCM_REACH_CACHE_MS=0 is the off switch — every request pays again', counters.queuesOf - off, 5);
    ok('... and nothing was cached while it was off', svc.reachCacheSize(), 0);
    process.env.MCM_REACH_CACHE_MS = '45000';
  }
  {
    /* A reach that cannot be resolved must never be remembered: in report mode
       that is a log line, and a cached failure would turn it into 45 seconds
       of them. The stub is torn out to force the unresolved branch. */
    const root = buildTree('failopen', true);
    writeFileSync(join(root, 'services/QueueDutyScopeService.js'), 'const counters = { queuesOf: 0, watchableQueuesOf: 0, company: 0 };\nmodule.exports.counters = counters;\nmodule.exports.default = { notQueuesOf: true };\n');
    process.env.MCM_REACH_CACHE_MS = '45000';
    const { svc } = load(root);
    svc.clearReachCache();
    ok('an unresolved reach still reads unresolved', await svc.listenReachOf(AUTH), { unresolved: true, queues: [] });
    ok('... and is NOT cached', svc.reachCacheSize(), 0);
  }

  /* ---------------------------------------------------------------- */
  console.log('\n5. AFTER — the db-name lookup, the same defect, the same fix');
  {
    process.env.MCM_REACH_CACHE_MS = '45000';
    const b = load(before);
    await Promise.all(Array.from({ length: 10 }, () => b.svc.dbNameOf({ company_uuid: 'co-1' })));
    ok('BEFORE: 10 simultaneous cold lookups cost 10 Company.findOne', b.counters.company, 10);

    const a = load(after);
    await Promise.all(Array.from({ length: 10 }, () => a.svc.dbNameOf({ company_uuid: 'co-1' })));
    atMost('AFTER: the same 10 cost at most ONE', a.counters.company, 1);
    ok('and it still resolves the right schema', await a.svc.dbNameOf({ company_uuid: 'co-1' }), 'mcm_test');
  }

  /* ---------------------------------------------------------------- */
  console.log(`\n${checks} checks, ${failed} failed`);
  if (MUTANT) {
    if (failed === 0) { console.log('MUTANT RUN PASSED — this harness cannot tell the difference. That is a failure.'); process.exit(1); }
    console.log('MUTANT RUN FAILED as required.');
    rmSync(scratch, { recursive: true, force: true });
    process.exit(1);
  }
  rmSync(scratch, { recursive: true, force: true });
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => { console.error('REFUSED:', error && error.stack); process.exit(2); });
