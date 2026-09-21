/* The control for scripts/sweep-unauthenticated-routes.mjs.
 *
 * A sweep that reports "these N routes have no guard" is worth nothing until
 * the same sweep is shown to find a route everyone agrees IS guarded and a
 * route everyone agrees is NOT. Both controls are taken from the real live
 * bytes of default-api on 104.194.8.181, read 21 Sep 2026 and kept in
 * backend-patches/live-bytes-181/20260921T1830Z/.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert';
import { sweepDist, sweepRouter, stripComments, splitArgs } from '../scripts/sweep-unauthenticated-routes.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tarball = join(root, 'backend-patches/live-bytes-181/20260921T1830Z/default-api-and-tenant-api-dist.tgz');

let checks = 0;
let failed = 0;
const ok = (name, fn) => {
  checks += 1;
  try { fn(); console.log(`  ok   ${name}`); }
  catch (err) { failed += 1; console.log(`  FAIL ${name}\n       ${err.message}`); }
};

const scratch = mkdtempSync(join(tmpdir(), 'unauth-sweep-'));
try {
  execFileSync('tar', ['xzf', tarball, '-C', scratch, 'default-api/dist'], { stdio: 'pipe' });
  const dist = join(scratch, 'default-api/dist');
  const rows = sweepDist(dist);
  const byRoute = (r, method) => rows.find((x) => x.route === r && (!method || x.method === method));

  console.log('1. the sweep found something at all');
  ok('1.1  more than 500 routes were parsed', () => assert.ok(rows.length > 500, `${rows.length}`));

  console.log('2. POSITIVE CONTROL - a route everyone agrees IS guarded');
  ok('2.1  POST /api/contact/activity/list is seen, and seen as guarded', () => {
    const row = byRoute('/api/contact/activity/list', 'POST');
    assert.ok(row, 'the route was not found at all');
    assert.equal(row.open, false);
    assert.ok(row.guards.includes('AuthMiddleware_1.default'));
  });
  ok('2.2  POST /api/video/get-event is seen as guarded by PrivateCallAuth', () => {
    const row = byRoute('/api/video/get-event', 'POST');
    assert.ok(row, 'the route was not found at all');
    assert.equal(row.open, false);
    assert.ok(row.guards.includes('PrivateCallAuth_1.PrivateCallAuth'));
  });

  console.log('3. POSITIVE CONTROL - routes everyone agrees are NOT guarded');
  ok('3.1  POST /api/login is open and public by design', () => {
    assert.equal(byRoute('/api/login', 'POST').open, true);
  });
  ok('3.2  the five §9 write routes are all found and all open', () => {
    for (const r of ['/api/contact/activity-call/save', '/api/contact/activity-call-transcription/save',
      '/api/video/prosody/events', '/api/video/save-recording',
      '/api/v1/webhook/meeting/save-recording', '/api/v1/webhook/send-voicemail']) {
      const row = byRoute(r, 'POST');
      assert.ok(row, `${r} was not found`);
      assert.equal(row.open, true, `${r} was not reported open`);
      assert.equal(row.writes, true, `${r} was not reported as a write`);
    }
  });
  ok('3.3  the routes owned by other lanes are found too (did/list, plan/list, info/via/email)', () => {
    assert.equal(byRoute('/api/did/list', 'GET').open, true);
    assert.equal(byRoute('/api/plan/list', 'GET').open, true);
    assert.equal(byRoute('/api/user/info/via/email', 'POST').open, true);
  });

  console.log('4. NEGATIVE CONTROL - a route that does not exist is not invented');
  ok('4.1  a made-up path is absent', () => assert.equal(byRoute('/api/zzqq/not-a-real-route'), undefined));

  console.log('5. THE TRAP: commented-out registrations must not be counted');
  ok('5.1  a commented registration is ignored', () => {
    const src = 'const r = express_1.default.Router();\n'
      + '// r.post("/ghost", (0, responseHelper_1.catchErrors)(h));\n'
      + 'r.post("/real", (0, responseHelper_1.catchErrors)(h));\n';
    const found = sweepRouter(stripComments(src), 'r', '/api/x').map((x) => x.route);
    assert.deepEqual(found, ['/api/x/real']);
  });
  ok('5.2  CONTROL: without stripping, the ghost WOULD be counted', () => {
    const src = '// r.post("/ghost", (0, responseHelper_1.catchErrors)(h));\n';
    assert.equal(sweepRouter(src, 'r', '/api/x').length, 1);
  });
  ok('5.3  a real path is not eaten by the comment stripper', () => {
    assert.ok(stripComments('const u = "https://x/y";').includes('https://x/y'));
  });

  console.log('6. the chain is split, not string-matched');
  ok('6.1  a nested call stays one argument', () => {
    assert.deepEqual(splitArgs('"/p", A, (0, B)(c, d), (0, E)(f)'), ['"/p"', 'A', '(0, B)(c, d)', '(0, E)(f)']);
  });
  ok('6.2  a guard named only inside the HANDLER does not count as a guard', () => {
    const src = 'const r = express_1.default.Router();\n'
      + 'r.post("/x", (0, responseHelper_1.catchErrors)(async (q) => { AuthMiddleware_1.default; }));\n';
    // The guard string is present in the file, so a grep would call this guarded.
    assert.ok(src.includes('AuthMiddleware_1.default'));
    // The sweep looks at the chain, which here is just catchErrors.
    assert.equal(sweepRouter(src, 'r', '/api/x')[0].open, true);
  });

  console.log('7. the checked-in table agrees with the sweep');
  const doc = readFileSync(join(root, 'docs/UNAUTHENTICATED-ROUTES-181-2026-09-21.md'), 'utf8');
  const open = rows.filter((r) => r.open);
  ok('7.1  the document states the same open count the sweep produces', () => {
    assert.ok(doc.includes(`${open.length} of ${rows.length}`),
      `the document does not contain "${open.length} of ${rows.length}"`);
  });
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

if (failed === 0) { console.log(`UNAUTHENTICATED SWEEP OK. ${checks} checks, 0 failed.`); process.exit(0); }
console.log(`UNAUTHENTICATED SWEEP FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
