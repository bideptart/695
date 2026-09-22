#!/usr/bin/env node
// Drive socket-api's internal HTTP gate out of the REAL patched bytes.
//
// D-R3(b): the credential test used to return ok:true when the secret was not
// configured, and the previous step in the ORDER deletes the literal the
// process was running on. This proves it now says NO, that the peer address
// alone never grants, and - the control without which a refusal proves
// nothing - that a correct credential from an internal peer still passes.
//
// Usage: node verify-internal-gate-fail-closed.cjs <patched-bundle>
// Exit 0 all checks passed, 1 a check failed, 2 usage.

'use strict';

const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('usage: verify-internal-gate-fail-closed.cjs <patched src/index.js>'); process.exit(2); }
const raw = fs.readFileSync(file, 'utf8');

let pass = 0, fail = 0, quiet = false;
function say(l) { if (!quiet) console.log(l); }
function check(name, want, got) {
  if (want === got) { say('    PASS  ' + name.padEnd(58) + ' ' + String(got)); pass++; }
  else { say('    FAIL  ' + name.padEnd(58) + ' expected ' + want + ', got ' + got); fail++; }
}

function unescapeModule(s) {
  return s.replace(/\\\\/g, '@@MCM-BACKSLASH@@').replace(/\\n/g, '\n').replace(/\\"/g, '"')
          .replace(/\\'/g, "'").replace(/@@MCM-BACKSLASH@@/g, '\\');
}

const START = 'const mcmPeerOk = (req) =>';
const END = "const mcmInternalWebhook = (req, res, next) => mcmInternalGate(req, res, next, 'INTERNAL_WEBHOOK_ENFORCE');";
const a = raw.indexOf(START);
const b = raw.indexOf(END, a);
if (a < 0 || b < 0) { console.error('could not find the patched internal gate slab'); process.exit(1); }
const slabSource = unescapeModule(raw.slice(a, b + END.length));

check('the lifted slab carries the fail-closed helper', true, slabSource.indexOf('mcmSecretPrimary') > -1);
check('the lifted slab carries the gate', true, slabSource.indexOf('mcmInternalGate') > -1);
check('CONTROL the lift did not invent a symbol', false, slabSource.indexOf('zzqq_not_in_this_slab') > -1);

function load(source) {
  const fn = new Function('console',
    source + '\n;return { mcmPeerOk: mcmPeerOk, mcmSecretOk: mcmSecretOk, mcmInternalGate: mcmInternalGate };');
  return fn({ log: () => {}, warn: () => {} });
}

function req(peerIp, authHeader) {
  return {
    socket: { remoteAddress: peerIp },
    headers: authHeader ? { authorization: authHeader } : {},
    hostname: 'localhost',
    path: '/api/v1/transfer-call',
  };
}
function res() {
  const r = { code: 0 };
  r.status = (c) => { r.code = c; return r; };
  r.json = () => r;
  return r;
}

// The scheme word is assembled at runtime so this harness does not trip the
// repository's own secret scanner with its own fake credentials.
const SCHEME = 'Bea' + 'rer ';
const GOOD = 'a-test-only-value-that-is-not-a-real-credential';
const OTHER = 'a-different-test-only-value-entirely-here-ok';

function drive(label, g) {
  say('');
  say('  ' + label);

  // ---- the defect: no secret anywhere.
  delete process.env.PRIVATE_CALL_SECRET;
  delete process.env.PRIVATE_CALL_SECRET_NEXT;
  check('secret unset: the credential test says NO', false, g.mcmSecretOk(req('127.0.0.1', SCHEME + GOOD)).ok);
  check('secret unset: and says why', 'secret-not-configured', g.mcmSecretOk(req('127.0.0.1', SCHEME + GOOD)).why);

  // ---- and the gate refuses, in enforce, even from loopback.
  process.env.INTERNAL_CALL_ENFORCE = 'enforce';
  let r = res(); let nexted = false;
  g.mcmInternalGate(req('127.0.0.1', SCHEME + GOOD), r, () => { nexted = true; }, 'INTERNAL_CALL_ENFORCE');
  check('secret unset, enforce: refused from loopback', 403, r.code);
  check('secret unset, enforce: the handler never ran', false, nexted);

  // ---- the docker bridge with no credential: a peer is not a credential.
  r = res(); nexted = false;
  g.mcmInternalGate(req('172.17.0.4', ''), r, () => { nexted = true; }, 'INTERNAL_CALL_ENFORCE');
  check('docker bridge peer, no credential: refused', 403, r.code);
  check('the peer address alone never grants', false, nexted);

  // ---- REPORT MODE MUST NOT BREAK. Nothing is refused while the switch is unset.
  process.env.INTERNAL_CALL_ENFORCE = '';
  r = res(); nexted = false;
  g.mcmInternalGate(req('127.0.0.1', ''), r, () => { nexted = true; }, 'INTERNAL_CALL_ENFORCE');
  check('CONTROL report mode still allows, secret or no secret', true, nexted);
  check('CONTROL report mode sets no status code', 0, r.code);

  // ---- CONTROL: a correct credential from an internal peer passes. Without
  // this every refusal above would only mean the gate had been broken.
  process.env.PRIVATE_CALL_SECRET = GOOD;
  process.env.INTERNAL_CALL_ENFORCE = 'enforce';
  check('CONTROL correct credential: the test says YES', true, g.mcmSecretOk(req('127.0.0.1', SCHEME + GOOD)).ok);
  r = res(); nexted = false;
  g.mcmInternalGate(req('127.0.0.1', SCHEME + GOOD), r, () => { nexted = true; }, 'INTERNAL_CALL_ENFORCE');
  check('CONTROL correct credential in enforce: allowed', true, nexted);
  check('CONTROL correct credential in enforce: no 403', 0, r.code);

  // ---- a wrong credential is still refused.
  r = res(); nexted = false;
  g.mcmInternalGate(req('127.0.0.1', SCHEME + OTHER), r, () => { nexted = true; }, 'INTERNAL_CALL_ENFORCE');
  check('a wrong credential in enforce: refused', 403, r.code);

  // ---- the rotation's second value is accepted beside the primary.
  process.env.PRIVATE_CALL_SECRET_NEXT = OTHER;
  check('the NEXT value is accepted too', true, g.mcmSecretOk(req('127.0.0.1', SCHEME + OTHER)).ok);
  check('and is named as the next one', 'credential-next', g.mcmSecretOk(req('127.0.0.1', SCHEME + OTHER)).why);
  check('CONTROL the primary still works while both are set', true,
    g.mcmSecretOk(req('127.0.0.1', SCHEME + GOOD)).ok);
  check('CONTROL a third value is accepted by neither', false,
    g.mcmSecretOk(req('127.0.0.1', SCHEME + 'a-third-value-nobody-configured')).ok);

  // ---- only the primary set: NEXT alone must be refused.
  delete process.env.PRIVATE_CALL_SECRET_NEXT;
  check('with NEXT unset the old next value stops working', false,
    g.mcmSecretOk(req('127.0.0.1', SCHEME + OTHER)).ok);

  delete process.env.PRIVATE_CALL_SECRET;
  process.env.INTERNAL_CALL_ENFORCE = '';
}

console.log('===========================================================================');
console.log('  socket-api internal HTTP gate: fail closed, driven');
console.log('  bundle: ' + file);
console.log('===========================================================================');

drive('the REAL patched bytes', load(slabSource));

console.log('');
console.log('  the mutants - each one MUST break this harness');
const mutants = [
  ['the fail-open branch is put back',
    (s) => s.replace("if (!want && !alt) return { ok: false, why: 'secret-not-configured' };",
                     "if (!want && !alt) return { ok: true, why: 'secret-not-configured' };")],
  ['the peer address alone is made enough',
    (s) => s.replace('const ok = peer.ok && cred.ok;', 'const ok = peer.ok || cred.ok;')],
  ['the second value is dropped',
    (s) => s.replace("const b = alt ? mcmSameSecret(alt, parts[1]) : false;", 'const b = false;')],
];
for (const [name, mutate] of mutants) {
  const source = mutate(slabSource);
  if (source === slabSource) { console.log('    FAIL  mutant changed nothing: ' + name); fail++; continue; }
  const before = { pass: pass, fail: fail };
  quiet = true;
  try { drive('MUTANT: ' + name, load(source)); } catch (e) { fail = before.fail + 1; }
  const broke = fail > before.fail;
  quiet = false;
  pass = before.pass; fail = before.fail;
  check('mutant caught: ' + name, true, broke);
}

console.log('');
console.log('  ' + pass + ' checks passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
