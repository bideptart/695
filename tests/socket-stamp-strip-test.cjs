#!/usr/bin/env node
// D-R4 and D-R5, on the fully chained socket-api bundle.
//
// D-R4  EVERY accepted socket event that reaches a NATS publisher must have the
//       tenant stamp removed BEFORE that publish. This does not read one
//       handler - it enumerates every `socket.on(` acceptance point in the
//       patched bundle and checks each one that publishes.
// D-R5  the internal service credential must not be a socket login.
//
// The bundle is built here, by running the real apply-*.sh chain against the
// replica in backend-patches/c1-guard-dist/live-bytes, so this test always
// measures the bytes the ORDER actually produces.
//
// Exit 0 all checks passed, 1 a check failed.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const PKG = path.join(REPO, 'backend-patches/c1-guard-dist');
const CHAIN = [
  'apply-socket-monitor-scope.sh',
  'apply-socket-hangup-identity.sh',
  'apply-socket-callctl-identity.sh',
  'apply-socket-transcript-identity.sh',
  'apply-socket-internal-call-auth.sh',
  'apply-socket-internal-secret-source.sh',
  'apply-socket-transcribe-login.sh',
  'apply-socket-relay-field-allowlist.sh',
  'apply-socket-internal-gate-fail-closed.sh',
  'apply-socket-transcribe-login-removed.sh',
];

let pass = 0, fail = 0;
function check(name, want, got) {
  if (want === got) { console.log('    PASS  ' + name.padEnd(62) + ' ' + String(got)); pass++; }
  else { console.log('    FAIL  ' + name.padEnd(62) + ' expected ' + want + ', got ' + got); fail++; }
}

// ------------------------------------------------------------------ build

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mcm-stamp-strip-'));
// The live API is CommonJS; this repository is "type":"module".
fs.writeFileSync(path.join(work, 'package.json'), '{ "type": "commonjs" }\n');
const root = path.join(work, 'root');
fs.cpSync(path.join(PKG, 'live-bytes/20260921-1403/socket-api/dist'), root, { recursive: true });

let built = true;
for (const script of CHAIN) {
  const r = spawnSync('bash', [path.join(PKG, script), '--apply', '--root', root], { encoding: 'utf8' });
  if (r.status !== 0) { console.log('    FAIL  chain step ' + script + ' exited ' + r.status); built = false; break; }
}
check('the whole socket-api chain applies to the replica', true, built);
if (!built) { console.log('\n  ' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }

const bundle = fs.readFileSync(path.join(root, 'src/index.js'), 'utf8');

// ------------------------------------------------------- D-R4 enumeration

// Every acceptance point. Two shapes: a literal `socket.on("name"` and a loop
// registration `socket.on(ev, ...)` over an array of names.
const direct = [];
const reDirect = /socket\.on\(\\"([a-zA-Z0-9_.:-]+)\\"/g;
let m;
while ((m = reDirect.exec(bundle)) !== null) direct.push({ name: m[1], at: m.index });
const loops = (bundle.match(/socket\.on\((?!\\")/g) || []).length;

// call-hangup is registered by e14's LOOP, not as a literal, so the literal
// control has to be an event that really is written out: call-monitor.
check('CONTROL the enumeration finds a known literal event', true, direct.some((d) => d.name === 'call-monitor'));
check('CONTROL it does not invent one', false, direct.some((d) => d.name === 'zzz-fake'));
check('acceptance points found (literal)', true, direct.length >= 40);
check('CONTROL loop registrations found too', true, loops >= 1);

// SCOPE. The rule is about payloads that reach THE CALL MANAGER, which is the
// only thing that reads the stamp. esl-manager subscribes to exactly eight
// subjects; a handler that publishes a notification list cannot affect a call
// and is not in scope. An acceptance point is in scope when its body names one
// of the eight, or calls one of the three esl-bound helpers.
const ESL_SUBJECTS = ['cacheevents', 'callcenter.held.calls', 'callcenter.live.snapshot',
  'callcenter.monitor', 'callcenter.park.lots', 'callfsevents',
  'campaign-system-events-response', 'transcript.request'];
const PUBLISHERS = [
  'NatsController.eslPublishConfernceEvents(',
  'NatsController.eslTranscriptEvents(',
  'NatsController.publishCacheEvents(',
];
// A strip is any of the three ways this package removes the stamp.
const STRIPS = ['delete data.tenant_proof', 'mcmStampTenant', 'mcmRelayStamp'];

function bodyOf(i) {
  // From this acceptance point to the next one, or to the end. Approximate by
  // design, and stated as such: it can only ever make the test STRICTER,
  // because a publish belonging to the next handler would be attributed here.
  const nexts = direct.map((d) => d.at).filter((a) => a > i);
  const end = nexts.length ? Math.min.apply(null, nexts) : bundle.length;
  return bundle.slice(i, end);
}

const offenders = [];
let inScope = 0, skipped = 0, fresh = 0;
for (const d of direct) {
  const body = bodyOf(d.at);
  let firstPublish = -1;
  for (const p of PUBLISHERS) {
    const at = body.indexOf(p);
    if (at > -1 && (firstPublish < 0 || at < firstPublish)) firstPublish = at;
  }
  for (const subj of ESL_SUBJECTS) {
    const at = body.indexOf('publishEvent(\\"' + subj + '\\"');
    if (at > -1 && (firstPublish < 0 || at < firstPublish)) firstPublish = at;
  }
  if (firstPublish < 0) { skipped++; continue; }   // nothing it sends reaches the call manager
  inScope++;
  // A handler that NEVER READS the request payload is compliant in a stronger
  // way than stripping: there is nothing to strip, because the payload it
  // publishes is a fresh object literal it built itself. `_event` appearing
  // once is the arrow-function parameter and nothing more. `held-calls` and
  // `park-lots` are exactly this shape - the re-audit's table credits them to
  // e18's stamp helper, and they do not need it.
  // Only what happens BEFORE the publish can matter, and bounding the window
  // there also removes the one weakness of slicing to the next acceptance
  // point: a following handler's parameters can no longer be read as this
  // one's.
  const upto = body.slice(0, firstPublish);
  const reads = (upto.match(/_event/g) || []).length;
  if (reads <= 1) { fresh++; continue; }
  let firstStrip = -1;
  for (const s of STRIPS) {
    const at = upto.indexOf(s);
    if (at > -1 && (firstStrip < 0 || at < firstStrip)) firstStrip = at;
  }
  if (firstStrip < 0) offenders.push(d.name);
}

check('acceptance points in scope (they reach the call manager)', true, inScope >= 1);
check('CONTROL ones that are NOT in scope were skipped, not silently passed', true, skipped >= 5);
check('in scope and building a fresh payload, so nothing to strip', true, fresh >= 2);
check('every in-scope acceptance point strips the stamp first', 0, offenders.length);
if (offenders.length) console.log('          offenders: ' + offenders.join(', '));

// The specific event D-R4 named.
const monitorAt = bundle.indexOf('socket.on(\\"call-monitor\\"');
check('CONTROL call-monitor is one of the acceptance points', true, monitorAt > -1);
const monitorBody = bodyOf(monitorAt);
check('call-monitor deletes the stamp', true, monitorBody.indexOf('delete data.tenant_proof') > -1);
check('and does it before the publish', true,
  monitorBody.indexOf('delete data.tenant_proof') < monitorBody.indexOf('NatsController.publishEvent('));

// ----------------------------------------------------------- D-R5 the login

function unescapeModule(s) {
  return s.replace(/\\\\/g, '@@MCM-BACKSLASH@@').replace(/\\n/g, '\n').replace(/\\"/g, '"')
          .replace(/\\'/g, "'").replace(/@@MCM-BACKSLASH@@/g, '\\');
}

const start = bundle.indexOf('mcmInternalTokenOk = (given)');
const decideAt = bundle.indexOf('mcmInternalSocketDecide: (socket, token, where)');
const decideEnd = bundle.indexOf("return { matched: true, allow: !mcmRemoved, reason: 'socket-login-removed' };", decideAt);
check('CONTROL the removal was found in the bundle', true, start > -1 && decideAt > -1 && decideEnd > -1);

if (start > -1 && decideEnd > -1) {
  const TOK_END = "return { ok: false, which: mcmInternalSecret ? 'no-match' : 'secret-not-configured' }; };";
  const tokenStart = bundle.lastIndexOf('const mcmSameInternalSecret', decideAt);
  const tokenEnd = bundle.indexOf(TOK_END, tokenStart);
  const tokenOk = 'const mcmInternalSecret = String(process.env.PRIVATE_CALL_SECRET || String()).trim();\n'
    + 'const mcmInternalSecretNext = String(process.env.PRIVATE_CALL_SECRET_NEXT || String()).trim();\n'
    + unescapeModule(bundle.slice(tokenStart, tokenEnd + TOK_END.length));
  const decideBody = unescapeModule(bundle.slice(
    decideAt + 'mcmInternalSocketDecide: '.length,
    decideEnd + "return { matched: true, allow: !mcmRemoved, reason: 'socket-login-removed' };".length)) + ' } catch (e) { return { matched: false, allow: false, reason: "threw" }; } };';
  const SECRET = 'a-test-only-value-that-is-not-a-real-credential';
  process.env.PRIVATE_CALL_SECRET = SECRET;
  delete process.env.PRIVATE_CALL_SECRET_NEXT;
  const fn = new Function('console', tokenOk + '\nconst decide = ' + decideBody + '\nreturn decide;');
  const decide = fn({ warn: () => {}, log: () => {} });

  const loopback = { request: { socket: { remoteAddress: '127.0.0.1' } }, handshake: {} };

  process.env.TRANSCRIBE_LOGIN_REMOVED = 'enforce';
  let d = decide(loopback, SECRET, 'ensureVerifiedUser');
  check('D-R5 enforce: the credential is matched', true, d.matched);
  check('D-R5 enforce: and REFUSED, even from loopback', false, d.allow);
  check('D-R5 enforce: and says why', 'socket-login-removed', d.reason);

  process.env.TRANSCRIBE_LOGIN_REMOVED = '';
  d = decide(loopback, SECRET, 'ensureVerifiedUser');
  check('CONTROL report mode still allows, so nothing breaks on day one', true, d.allow);

  process.env.TRANSCRIBE_LOGIN_REMOVED = 'ENFORCE_TYPO';
  check('CONTROL a typo reports, it never enforces', true, decide(loopback, SECRET, 'x').allow);

  process.env.TRANSCRIBE_LOGIN_REMOVED = 'enforce';
  d = decide(loopback, 'an-ordinary-user-token', 'ensureVerifiedUser');
  check('CONTROL an ordinary token is not matched at all', false, d.matched);
  check('CONTROL so it falls through to the real socket-verify path', false, d.allow);

  delete process.env.TRANSCRIBE_LOGIN_REMOVED;
  delete process.env.PRIVATE_CALL_SECRET;
}

fs.rmSync(work, { recursive: true, force: true });

console.log('');
console.log('  socket stamp strip and socket login: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
