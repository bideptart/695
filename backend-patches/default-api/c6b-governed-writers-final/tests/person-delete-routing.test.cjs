/* R-2's own finding, PATCHED and EXECUTED, with its control and its mutant.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE
 *
 * The whole chain is run over copies of the real live bytes off 181 —
 * `patch_c6b_user_controller.py`, then C7's `patch_c7_delete_keeps_routing.py`,
 * then `patch_c6b_person_delete_routing.py` — and the colleague-forwarding loop
 * is CUT OUT of the result and EXECUTED. The guard it calls is the real
 * `governedWriteGuard.js` that the patcher installs.
 *
 * STAND-IN: the Sequelize query runner, the lock reader and the audit writer
 * are fakes that record what they were asked for.
 *
 * -----------------------------------------------------------------------------
 * THE PAIR
 *
 *   LOCKED   the routing IS rewritten (removing somebody must be able to
 *            re-point routing that named them) AND exactly one audit row is
 *            written, naming who, whose, which rule, and old -> new.
 *   UNLOCKED the routing is rewritten just the same and NO row is written.
 *
 * Both halves assert the WRITE, because the failure this could introduce is a
 * guard that started refusing removals. A suite that only checked the audit row
 * would pass for a patch that broke person deletion.
 *
 * -----------------------------------------------------------------------------
 * THE MUTANT: the audit call is removed from the patched bytes and the suite is
 * re-run. It MUST fail.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const PKG = path.join(__dirname, '..');
const C6 = path.join(PKG, '..', 'c6-governed-writers');
const C5 = path.join(PKG, '..', 'c5-settings-resolver');
const C7 = path.join(PKG, '..', 'c7-delete-keeps-routing');
const LIVE = path.join(C6, 'live');

const MARKER = 'MCM_C6B_ROUTING_AUDIT';

const makeScore = (quiet) => {
  const state = { passed: 0, failed: 0 };
  const ok = (name, condition) => {
    if (condition) state.passed += 1;
    else {
      state.failed += 1;
      if (!quiet) console.error(`FAIL ${name}`);
    }
  };
  const is = (name, actual, expected) =>
    ok(`${name} (got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)})`,
      JSON.stringify(actual) === JSON.stringify(expected));
  return { state, ok, is };
};

const loadCjs = (file, mutate) => {
  let source = fs.readFileSync(file, 'utf8');
  if (mutate) source = mutate(source);
  const module_ = new Module(file, null);
  module_.filename = file;
  module_.paths = Module._nodeModulePaths(path.dirname(file));
  module_._compile(source, file);
  return module_.exports;
};

/* ---- the whole chain, over the real live bytes ------------------------- */

const patchedUserController = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c6b-routing-'));
  for (const dir of ['dist/controllers', 'dist/controllers/DID', 'dist/services', 'dist/middlewares', 'dist/helpers', 'dist/models']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  fs.copyFileSync(path.join(LIVE, 'UserController.live.js'), path.join(root, 'dist/controllers/UserController.js'));
  fs.copyFileSync(path.join(PKG, 'live/DIDNumber.live.js'), path.join(root, 'dist/models/DIDNumber.js'));
  fs.copyFileSync(path.join(C5, 'live/CompanyPolicyLock.live.js'), path.join(root, 'dist/middlewares/CompanyPolicyLock.js'));
  fs.copyFileSync(path.join(C5, 'live/companyRuleFlags.live.js'), path.join(root, 'dist/helpers/companyRuleFlags.js'));

  /* C7 first — RC2 section 3 Step 5b, then both C6b rungs at Step 7. */
  execFileSync('python3', [path.join(C7, 'patch_c7_delete_keeps_routing.py'),
    '--target', path.join(root, 'dist/controllers/UserController.js'), '--apply'], { stdio: 'ignore' });
  execFileSync('python3', [path.join(PKG, 'patchers/patch_c6b_user_controller.py'), '--root', root, '--apply'], { stdio: 'ignore' });
  execFileSync('python3', [path.join(PKG, 'patchers/patch_c6b_person_delete_routing.py'), '--root', root, '--apply'], { stdio: 'ignore' });

  const text = fs.readFileSync(path.join(root, 'dist/controllers/UserController.js'), 'utf8');
  fs.rmSync(root, { recursive: true, force: true });
  return text;
};

const AWAITER = `function __awaiter(thisArg, _arguments, P, generator) {
  function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
  return new (P || (P = Promise))(function (resolve, reject) {
    function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
    function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
    function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
    step((generator = generator.apply(thisArg, _arguments || [])).next());
  });
}`;

/**
 * Cut the colleague-forwarding loop out of the patched file and make it
 * callable.
 *
 * Cut between two fixed points in C7's output, so what runs is the bytes on
 * disk between them — no re-typing and no paraphrase. The whole `delete` method
 * is not lifted because it opens a transaction, deletes DID rows, re-derives
 * owners and calls three services; the loop is the part this patch touches and
 * the part whose behaviour is in question.
 */
const liftLoop = (text, context, mutate) => {
  const start = text.indexOf('                    for (const user of users) {');
  if (start < 0) throw new Error('the colleague-forwarding loop is not in the patched file');
  const endNeedle = '\n                }\n                if (routingCleared.length) {';
  const end = text.indexOf(endNeedle, start);
  if (end < 0) throw new Error('the end of the loop could not be found');
  let body = text.slice(start, end);
  if (!body.includes(MARKER)) {
    throw new Error('the lifted loop does not carry the C6b routing marker — the wrong bytes were cut');
  }
  if (mutate) body = mutate(body);

  const scope = Object.assign({
    console, Promise, Object, String, Array, Set, Error, Symbol, JSON, Number, Boolean,
    module: { exports: {} },
  }, context);
  vm.createContext(scope);
  vm.runInContext(
    `${AWAITER}\nconst __run = function (users, uuid, company_uuid, req, transaction, extension) { return __awaiter(this, void 0, void 0, function* () {\n${body}\n}); };\nmodule.exports = __run;`,
    scope,
  );
  return scope.module.exports;
};

/* ---- the fake world ---------------------------------------------------- */

const world = ({ locked, known = true } = {}) => {
  const state = { writes: [], audits: [], lockAsked: [] };
  const guard = loadCjs(path.join(C6, 'src', 'governedWriteGuard.js'));
  const deps = {
    /* The real guard, the fake lock answer. `lockDecisionFor` has its own pair
       tests in governed-field-guard.test.cjs; what is in question here is
       whether this call site asks and what it records. */
    isFeatureLocked: (feature) => {
      state.lockAsked.push(feature);
      return Promise.resolve({ locked, known });
    },
    record: (actor, event) => { state.audits.push({ actor, event }); return Promise.resolve(true); },
    warn: () => {},
  };
  return { state, guard, deps };
};

/** A colleague whose closed-hours action points at the person being removed. */
const colleague = () => ({
  uuid: 'colleague-1',
  first_name: 'Ada',
  last_name: 'Lovelace',
  extension: '201',
  site_uuid: 'site-1',
  settings: { operational_hours: { closed_hour_action: { type: 'EXTENSION', value: '900' } } },
  call_forwarding: {
    status: 'online',
    outgoing_calls: { default_caller_id: '+441111' },
    incoming_calls: { closed_hour_action: { type: 'EXTENSION', value: '900', label: 'Leaving Person' } },
  },
});

/** What `stripExtensionFromPersonForwarding` really does to that blob, standing
    in for the helper: the slot goes back to the colleague's OWN voicemail. */
const stripStub = (blob, extension, owner) => {
  const next = JSON.parse(JSON.stringify(blob));
  const action = next && next.incoming_calls && next.incoming_calls.closed_hour_action;
  if (!action || String(action.value) !== String(extension)) return { changed: false, value: next, cleared: [] };
  next.incoming_calls.closed_hour_action = {
    type: 'VOICEMAIL',
    value: String(owner.extension),
    label: `${owner.first_name} ${owner.last_name}`,
  };
  return { changed: true, value: next, cleared: ['incoming_calls.closed_hour_action'] };
};

const scopeFor = (guard, state, deps) => ({
  governedWriteGuard_1: guard,
  governedFieldGuard_1: { lockDecisionFor: () => Promise.resolve({ locked: false, known: true }) },
  c6bDeps: () => ({}),
  c6bRoutingDeps: () => deps,
  C6B_ROUTING_SLOTS: ['incoming_calls.closed_hour_action'],
  removalRouting_1: { stripExtensionFromPersonForwarding: stripStub },
  database_1: {
    sequelize: {
      query: (sql, options) => { state.writes.push({ sql, options }); return Promise.resolve([]); },
    },
  },
  sequelize_1: { QueryTypes: { UPDATE: 'UPDATE', SELECT: 'SELECT' } },
  routingCleared: [],
});

/* ======================================================================== */

const runSuite = async (patched, quiet, mutate) => {
  const { state: score, ok, is } = makeScore(quiet);

  /* ---- 1. LOCKED: rewritten AND recorded ------------------------------ */
  {
    const { state, guard, deps } = world({ locked: true });
    const run = liftLoop(patched, scopeFor(guard, state, deps), mutate);
    await run([colleague()], 'leaving-person', 'acme', { auth: { uuid: 'admin-9', company_uuid: 'acme', role: 'ADMIN' } }, 'txn', '900');

    is('LOCKED: the routing was still rewritten', state.writes.length, 1);
    ok('LOCKED: and it is the company-scoped UPDATE users',
      /UPDATE users/.test(state.writes[0].sql) && /company_uuid = :company_uuid/.test(state.writes[0].sql));
    const written = JSON.parse(state.writes[0].options.replacements.call_forwarding);
    is('LOCKED: the slot really moved to the colleague’s own voicemail',
      written.incoming_calls.closed_hour_action.type, 'VOICEMAIL');

    is('LOCKED: exactly one audit row', state.audits.length, 1);
    if (state.audits.length === 1) {
      const { actor, event } = state.audits[0];
      is('LOCKED: the action name', event.action, 'person.remove.locked_routing_rewritten');
      is('LOCKED: WHO did it', actor.actor_uuid, 'admin-9');
      is('LOCKED: and in which company', actor.company_uuid, 'acme');
      is('LOCKED: WHOSE rule moved — the colleague, not the leaver', event.entity_uuid, 'colleague-1');
      is('LOCKED: WHICH rule was locked', event.changes.locked_rule, 'business_hours');
      is('LOCKED: and which sub-path', event.changes.slots, ['incoming_calls.closed_hour_action']);
      is('LOCKED: whose removal caused it', event.changes.removed_person, 'leaving-person');
      is('LOCKED: the OLD destination', event.changes.destination['incoming_calls.closed_hour_action'].from.value, '900');
      is('LOCKED: the NEW destination', event.changes.destination['incoming_calls.closed_hour_action'].to.value, '201');
      is('LOCKED: and it says the lock was known', event.changes.lock, 'locked');
    }
    is('LOCKED: the lock was asked about the right feature', state.lockAsked, ['business_hours']);
  }

  /* ---- 2. THE CONTROL — UNLOCKED: rewritten, NOT recorded -------------- */
  {
    const { state, guard, deps } = world({ locked: false });
    const run = liftLoop(patched, scopeFor(guard, state, deps), mutate);
    await run([colleague()], 'leaving-person', 'acme', { auth: { uuid: 'admin-9', company_uuid: 'acme', role: 'ADMIN' } }, 'txn', '900');

    is('UNLOCKED CONTROL: the routing was rewritten just the same', state.writes.length, 1);
    const written = JSON.parse(state.writes[0].options.replacements.call_forwarding);
    is('UNLOCKED CONTROL: and the slot really moved',
      written.incoming_calls.closed_hour_action.type, 'VOICEMAIL');
    is('UNLOCKED CONTROL: and NOTHING was recorded', state.audits.length, 0);
  }

  /* ---- 3. A colleague whose routing does not name the leaver ----------- */
  {
    const { state, guard, deps } = world({ locked: true });
    const untouched = colleague();
    untouched.call_forwarding.incoming_calls.closed_hour_action.value = '777';
    const run = liftLoop(patched, scopeFor(guard, state, deps), mutate);
    await run([untouched], 'leaving-person', 'acme', { auth: { uuid: 'admin-9', company_uuid: 'acme', role: 'ADMIN' } }, 'txn', '900');
    is('nobody else’s routing is touched', state.writes.length, 0);
    is('and nothing is recorded for them either', state.audits.length, 0);
  }

  /* ---- 4. An unreadable policy is not "not locked" --------------------- */
  {
    const { state, guard, deps } = world({ locked: false, known: false });
    const run = liftLoop(patched, scopeFor(guard, state, deps), mutate);
    await run([colleague()], 'leaving-person', 'acme', { auth: { uuid: 'admin-9', company_uuid: 'acme', role: 'ADMIN' } }, 'txn', '900');
    is('an unreadable policy still records a line', state.audits.length, 1);
    is('and marks the lock unknown rather than absent',
      state.audits[0] && state.audits[0].event.changes.lock, 'unknown');
    is('and the removal still went ahead', state.writes.length, 1);
  }

  /* ---- 5. The audit never breaks the removal --------------------------- */
  {
    const { state, guard } = world({ locked: true });
    const deps = {
      isFeatureLocked: () => Promise.resolve({ locked: true, known: true }),
      record: () => Promise.reject(new Error('audit table down')),
      warn: () => {},
    };
    const run = liftLoop(patched, scopeFor(guard, state, deps), mutate);
    let threw = false;
    try {
      await run([colleague()], 'leaving-person', 'acme', { auth: { uuid: 'admin-9', company_uuid: 'acme', role: 'ADMIN' } }, 'txn', '900');
    } catch (error) {
      threw = true;
    }
    ok('an audit writer that throws does not break the removal', !threw);
    is('and the routing was still rewritten', state.writes.length, 1);
  }

  return score;
};

/* ======================================================================== */

(async () => {
  const patched = patchedUserController();

  /* The chain really did run, in the order the README states. */
  const { ok, is, state: chain } = makeScore(false);
  ok('the patched file carries C6b/user’s marker', patched.includes('MCM_C6B_GOVERNED_FIELD'));
  ok('and C7’s marker', patched.includes('MCM_C7_DELETE_KEEPS_ROUTING_V1'));
  ok('and this patch’s own marker', patched.includes(MARKER));
  is('the audit call is in the file exactly once', patched.split('noteRoutingRewrite(').length - 1, 1);

  const real = await runSuite(patched, false);
  const total = { passed: real.passed + chain.passed, failed: real.failed + chain.failed };
  console.log(`c6b person-delete routing: ${total.passed} passed, ${total.failed} failed`);

  /* ---- THE MUTANT: the audit call removed from the patched bytes ------- */
  const broken = await runSuite(patched, true, (body) =>
    body.replace(/yield governedWriteGuard_1\.noteRoutingRewrite\(\{[\s\S]*?\}, c6bRoutingDeps\(req\.auth, user\)\);/, ';'));
  console.log(`  the mutant: ${broken.passed} passed, ${broken.failed} failed (it MUST fail)`);

  if (total.failed > 0) process.exitCode = 1;
  if (broken.failed === 0) {
    console.error('FAIL the mutant survived. A harness that passes with the audit call removed proves nothing.');
    process.exitCode = 1;
  }
})();
