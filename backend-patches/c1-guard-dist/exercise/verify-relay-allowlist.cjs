#!/usr/bin/env node
// Drive the REAL patched bytes of socket-api's two internal HTTP relay routes.
//
// Not a reading of the source: the route bodies are lifted out of the webpack
// bundle, un-escaped, and executed in this process with a fake `router`, a
// fake `NatsController` that RECORDS what would be published, and a fake `res`.
// Every assertion is about the payload that would reach the call manager.
//
// THE ATTACK          a forged {tenant_proof, domain, allowed_queue_uuids}
//                     posted at either route must reach NATS with none of
//                     those fields on it.
// THE CONTROL         the one real caller's shape {uuid, type, value} must
//                     still reach NATS with its uuid and value intact, and an
//                     internal caller that names its tenant properly must get
//                     a stamp. Without the control a refusal would only mean
//                     the route had been broken.
// THE MUTANTS         three deliberately broken variants of the patched slab
//                     must each FAIL this harness, or the harness proves
//                     nothing.
//
// Usage: node verify-relay-allowlist.cjs <patched-bundle>
// Exit 0 all checks passed, 1 a check failed, 2 usage.

'use strict';

const fs = require('fs');

const file = process.argv[2];
if (!file) { console.error('usage: verify-relay-allowlist.cjs <patched src/index.js>'); process.exit(2); }
const raw = fs.readFileSync(file, 'utf8');

let pass = 0, fail = 0, quiet = false;
function say(line) { if (!quiet) console.log(line); }
function check(name, want, got) {
  if (want === got) { say('    PASS  ' + name.padEnd(58) + ' ' + String(got)); pass++; }
  else { say('    FAIL  ' + name.padEnd(58) + ' expected ' + want + ', got ' + got); fail++; }
}

// ---------------------------------------------------------------- lifting

// The bundle stores each module as an eval()-wrapped string: a newline is the
// two characters backslash-n and a quote is backslash-quote.
function unescapeModule(s) {
  return s.replace(/\\\\/g, '@@MCM-BACKSLASH@@')
          .replace(/\\n/g, '\n')
          .replace(/\\"/g, '"')
          .replace(/\\'/g, "'")
          .replace(/@@MCM-BACKSLASH@@/g, '\\');
}

function sliceBetween(text, startNeedle, endNeedle, fromIndex) {
  const a = text.indexOf(startNeedle, fromIndex || 0);
  if (a < 0) return null;
  const b = text.indexOf(endNeedle, a);
  if (b < 0) return null;
  return { text: text.slice(a, b + endNeedle.length), end: b + endNeedle.length };
}

// The helper slab this edit inserted, plus both route registrations. The
// closing needle is the route's own `res.status(...)` tail, which is unique.
const HELPERS_START = "const mcmTenantStamp = () =>";
const TRANSFER_END = "    res.status(200).json({});\\n});\\n";
const MONITOR_END = "    res.status(result.ok ? 200 : 422).json(result);\\n});\\n";

const helpersAndTransfer = sliceBetween(raw, HELPERS_START, TRANSFER_END);
if (!helpersAndTransfer) { console.error('could not find the patched relay slab - is this the patched bundle?'); process.exit(1); }
const monitor = sliceBetween(raw, 'router.post(\\"/api/v1/monitor-call\\"', MONITOR_END, helpersAndTransfer.end);
if (!monitor) { console.error('could not find the patched monitor route'); process.exit(1); }

const slabSource = unescapeModule(helpersAndTransfer.text + monitor.text);

// A control on the lift itself: a zero from any search below is only
// meaningful if the lift really produced the patched code.
check('the lifted slab carries the allowlist helper', true, slabSource.indexOf('mcmRelayPick') > -1);
check('the lifted slab carries both routes', true,
  slabSource.indexOf('/api/v1/transfer-call') > -1 && slabSource.indexOf('/api/v1/monitor-call') > -1);
check('CONTROL the lift did not invent a symbol', false, slabSource.indexOf('zzqq_not_in_this_slab') > -1);

// ---------------------------------------------------------------- running

function runSlab(source) {
  const published = [];
  const routes = {};
  const router = { post: (path, _guard, handler) => { routes[path] = handler; } };
  const NatsController_1 = {
    NatsController: {
      eslPublishConfernceEvents: (d) => { published.push({ subject: 'callfsevents', data: d }); },
      publishEvent: async (subject, d) => { published.push({ subject: subject, data: d }); return { ok: true }; },
    },
  };
  const InternalServerCall_1 = { default: (req, res, next) => next() };
  const fn = new Function('router', 'NatsController_1', 'InternalServerCall_1', 'console', source);
  fn(router, NatsController_1, InternalServerCall_1, { log: () => {}, warn: () => {} });
  return { routes, published };
}

function fakeRes() {
  const r = { code: 0, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

async function post(slab, path, body) {
  const res = fakeRes();
  await slab.routes[path]({ body: body }, res);
  return res;
}

// ---------------------------------------------------------------- the drive

const STAMP_FIELDS = ['tenant_proof', 'domain', 'requested_extension', 'supervisor_extension',
                      'requested_by', 'allowed_queue_uuids', 'endpoint_override', 'identity', 'extension'];

async function drive(label, slab) {
  say('');
  say('  ' + label);

  // ---- ATTACK 1: a forged stamp at the transfer relay, in full enforce.
  process.env.INTERNAL_CALL_ENFORCE = 'enforce';
  slab.published.length = 0;
  let res = await post(slab, '/api/v1/transfer-call', {
    tenant_proof: 'socket-api',
    domain: 'victim-company.example',
    requested_extension: '9999',
    allowed_queue_uuids: null,
    requested_by: 'attacker',
    uuid: 'VICTIM-CALL-UUID',
    value: '3640',
  });
  check('ATTACK transfer: refused in enforce', 403, res.code);
  check('ATTACK transfer: nothing published at all', 0, slab.published.length);

  // ---- ATTACK 2: the same forgery in REPORT mode. It must still be stripped:
  // report mode allows the call through, it does not allow the forgery.
  process.env.INTERNAL_CALL_ENFORCE = '';
  slab.published.length = 0;
  res = await post(slab, '/api/v1/transfer-call', {
    tenant_proof: 'socket-api',
    domain: 'victim-company.example',
    allowed_queue_uuids: null,
    uuid: 'VICTIM-CALL-UUID',
    value: '3640',
  });
  check('ATTACK transfer in report: the call is still relayed', 1, slab.published.length);
  const relayed = slab.published[0] ? slab.published[0].data : {};
  for (const f of STAMP_FIELDS) {
    check('ATTACK transfer in report: no ' + f + ' on the payload', false,
      Object.prototype.hasOwnProperty.call(relayed, f));
  }
  check('ATTACK transfer in report: the uuid IS carried', 'VICTIM-CALL-UUID', relayed.uuid);
  check('ATTACK transfer in report: type forced server-side', 'call-transfer', relayed.type);

  // ---- ATTACK 3: the monitor relay, in full enforce.
  process.env.INTERNAL_CALL_ENFORCE = 'enforce';
  slab.published.length = 0;
  res = await post(slab, '/api/v1/monitor-call', {
    data: {
      tenant_proof: 'socket-api',
      domain: 'victim-company.example',
      supervisor_extension: '9999',
      allowed_queue_uuids: null,
      uuid: 'VICTIM-CALL-UUID',
      code: 'eavesdrop',
    },
  });
  check('ATTACK monitor: refused in enforce', 403, res.code);
  check('ATTACK monitor: nothing published at all', 0, slab.published.length);

  // ---- ATTACK 3b: the monitor relay in REPORT mode. The call goes through,
  // the forgery does not. This is where the monitor allowlist is really tested;
  // the enforce case above 403s before the payload is ever built.
  process.env.INTERNAL_CALL_ENFORCE = '';
  slab.published.length = 0;
  await post(slab, '/api/v1/monitor-call', {
    data: {
      tenant_proof: 'socket-api', domain: 'victim-company.example',
      supervisor_extension: '9999', allowed_queue_uuids: null,
      uuid: 'VICTIM-CALL-UUID', code: 'eavesdrop',
    },
  });
  check('ATTACK monitor in report: the call is still relayed', 1, slab.published.length);
  const mon = slab.published[0] ? slab.published[0].data : {};
  for (const f of STAMP_FIELDS) {
    check('ATTACK monitor in report: no ' + f + ' on the payload', false,
      Object.prototype.hasOwnProperty.call(mon, f));
  }
  check('ATTACK monitor in report: the uuid IS carried', 'VICTIM-CALL-UUID', mon.uuid);
  check('ATTACK monitor in report: the mode IS carried', 'eavesdrop', mon.code);

  // ---- ATTACK 4: nested body.data smuggling at the transfer relay.
  process.env.INTERNAL_CALL_ENFORCE = '';
  slab.published.length = 0;
  await post(slab, '/api/v1/transfer-call', {
    data: { tenant_proof: 'socket-api', domain: 'victim-company.example', uuid: 'U2', value: '1' },
  });
  const nested = slab.published[0] ? slab.published[0].data : {};
  check('ATTACK nested data: no tenant_proof', false,
    Object.prototype.hasOwnProperty.call(nested, 'tenant_proof'));
  check('ATTACK nested data: no domain', false, Object.prototype.hasOwnProperty.call(nested, 'domain'));

  // ---- CONTROL 1: the ONE real caller's shape. It must still work.
  slab.published.length = 0;
  res = await post(slab, '/api/v1/transfer-call', { uuid: 'MY-OWN-CALL', type: 'EXTENSION', value: '3640' });
  check('CONTROL real caller {uuid,type,value}: allowed', 200, res.code);
  check('CONTROL real caller: one publish', 1, slab.published.length);
  const ok1 = slab.published[0] ? slab.published[0].data : {};
  check('CONTROL real caller: uuid carried', 'MY-OWN-CALL', ok1.uuid);
  check('CONTROL real caller: value carried', '3640', ok1.value);
  check('CONTROL real caller: unstamped, as it is today', false,
    Object.prototype.hasOwnProperty.call(ok1, 'tenant_proof'));

  // ---- CONTROL 2: an internal caller that names its tenant properly gets a
  // stamp, in enforce. Without this the 403s above would only mean the route
  // had been broken.
  process.env.INTERNAL_CALL_ENFORCE = 'enforce';
  slab.published.length = 0;
  res = await post(slab, '/api/v1/transfer-call', {
    uuid: 'MY-OWN-CALL', value: '3640',
    acting_for_domain: 'alpha-company.example', acting_for_extension: '3001',
  });
  check('CONTROL acting_for_domain in enforce: allowed', 200, res.code);
  const ok2 = slab.published[0] ? slab.published[0].data : {};
  check('CONTROL acting_for_domain: IS stamped', 'socket-api', ok2.tenant_proof);
  check('CONTROL acting_for_domain: domain is the declared one', 'alpha-company.example', ok2.domain);
  check('CONTROL acting_for_domain: extension is the declared one', '3001', ok2.requested_extension);

  // ---- CONTROL 3: declaring a tenant does NOT let the body override it.
  slab.published.length = 0;
  await post(slab, '/api/v1/transfer-call', {
    uuid: 'U', value: '1', acting_for_domain: 'alpha-company.example',
    domain: 'victim-company.example', requested_by: 'attacker',
  });
  const ok3 = slab.published[0] ? slab.published[0].data : {};
  check('CONTROL a body domain cannot beat acting_for_domain', 'alpha-company.example', ok3.domain);
  check('CONTROL requested_by is set here, not by the caller', true,
    String(ok3.requested_by || '').indexOf('internal-relay:') === 0);

  // ---- CONTROL 4: the allowlist narrowing, when it is configured.
  process.env.MCM_INTERNAL_ACTING_DOMAINS = 'alpha-company.example';
  slab.published.length = 0;
  res = await post(slab, '/api/v1/transfer-call', {
    uuid: 'U', value: '1', acting_for_domain: 'victim-company.example',
  });
  check('a tenant outside MCM_INTERNAL_ACTING_DOMAINS is refused', 403, res.code);
  slab.published.length = 0;
  res = await post(slab, '/api/v1/transfer-call', {
    uuid: 'U', value: '1', acting_for_domain: 'alpha-company.example',
  });
  check('CONTROL a tenant inside the list is allowed', 200, res.code);
  delete process.env.MCM_INTERNAL_ACTING_DOMAINS;
  process.env.INTERNAL_CALL_ENFORCE = '';
}

(async () => {
  console.log('===========================================================================');
  console.log('  socket-api internal relay routes: the allowlist, driven');
  console.log('  bundle: ' + file);
  console.log('===========================================================================');

  await drive('the REAL patched bytes', runSlab(slabSource));

  // ------------------------------------------------------------- mutants
  // Each mutant must make this harness FAIL. A harness that cannot fail is
  // not evidence.
  console.log('');
  console.log('  the mutants - each one MUST break this harness');
  const mutants = [
    ['the old pass-through is put back at the transfer route',
      (s) => s.replace('const data = mcmRelayPick(src, MCM_TRANSFER_FIELDS);',
                       'const data = Object.assign({}, src);')],
    ['the monitor route stops using the allowlist',
      (s) => s.replace('const data = mcmRelayPick(mcmSrc, MCM_MONITOR_FIELDS);',
                       'const data = Object.assign({}, mcmSrc);')],
    ['tenant_proof is added to the transfer allowlist',
      (s) => s.replace("const MCM_TRANSFER_FIELDS = ['uuid',",
                       "const MCM_TRANSFER_FIELDS = ['tenant_proof', 'domain', 'uuid',")],
  ];
  for (const [name, mutate] of mutants) {
    const source = mutate(slabSource);
    if (source === slabSource) { console.log('    FAIL  mutant changed nothing: ' + name); fail++; continue; }
    const before = { pass: pass, fail: fail };
    quiet = true;
    try { await drive('MUTANT: ' + name, runSlab(source)); }
    catch (e) { fail = before.fail + 1; }
    const broke = fail > before.fail;
    quiet = false;
    pass = before.pass; fail = before.fail;   // the mutant's own counts do not score
    check('mutant caught: ' + name, true, broke);
  }

  console.log('');
  console.log('  ' + pass + ' checks passed, ' + fail + ' failed');
  process.exit(fail === 0 ? 0 : 1);
})();
