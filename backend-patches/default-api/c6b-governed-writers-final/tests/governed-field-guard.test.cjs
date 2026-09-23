/* C6b — the five writers, PATCHED and EXECUTED, each with its control.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE AND WHAT IS A STAND-IN
 *
 * REAL: the guard module the patchers install (compiled from
 * `src/governedFieldGuard.ts` by `build-guard.sh`), and the live bytes of the
 * five handlers off 181 with the whole patch chain run over them — C5, then C6,
 * then this package. Each handler is CUT OUT of the patched file and EXECUTED.
 * Nothing here is a paraphrase of what the patch is supposed to have done.
 *
 * STAND-IN: the Sequelize models, the two policy services, the carrier client
 * and the audit writer are fakes that record what they were asked for. The
 * question this suite answers is what the handler asks for and what it writes,
 * and a test that needs 181 is a test nobody runs.
 *
 * -----------------------------------------------------------------------------
 * EVERY ATTACK HAS A CONTROL OF THE SAME SHAPE
 *
 * A 403 on its own does not mean a lock was honoured; it can equally mean the
 * endpoint was broken. So every refusal is paired with the IDENTICAL request
 * with the lock lifted, and that pair asserts a 200 AND the write. A guard that
 * refused everything would fail this suite, which is the only reason its
 * refusals are worth anything.
 *
 * -----------------------------------------------------------------------------
 * THE MUTANT
 *
 * At the end the guard is reloaded with three lines broken — the refusal never
 * fires, the second home never lands, and the preserved sub-paths are dropped —
 * and the whole suite is re-run against it. It MUST fail. A harness that passes
 * against a broken guard is evidence of nothing, so this file exits non-zero if
 * the mutant survives.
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
const LIVE = path.join(C6, 'live');
const GUARD_PATH = path.join(PKG, 'src', 'governedFieldGuard.js');

const OP = { in: Symbol.for('in'), not: Symbol.for('not') };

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

/* ---- the guard, loadable with a line broken ---------------------------- */

/* Compiled rather than `require`d: this repository's package.json says
   "type": "module", so a plain require of a .js CommonJS file fails on the
   extension. It is also what lets the mutant below exist at all. */
const loadCjs = (file, mutate) => {
  let source = fs.readFileSync(file, 'utf8');
  if (mutate) source = mutate(source);
  const module_ = new Module(file, null);
  module_.filename = file;
  module_.paths = Module._nodeModulePaths(path.dirname(file));
  module_._compile(source, file);
  return module_.exports;
};

const loadGuard = (mutate) => loadCjs(GUARD_PATH, mutate);

/* ---- the patched files, from the real live bytes ----------------------- */

const patchedTree = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c6b-lift-'));
  fs.mkdirSync(path.join(root, 'dist/controllers/DID'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/services'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/middlewares'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/helpers'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/models'), { recursive: true });
  fs.copyFileSync(path.join(LIVE, 'DidController.live.js'), path.join(root, 'dist/controllers/DID/DidController.js'));
  fs.copyFileSync(path.join(LIVE, 'UserController.live.js'), path.join(root, 'dist/controllers/UserController.js'));
  fs.copyFileSync(path.join(C5, 'live/CompanyPolicyLock.live.js'), path.join(root, 'dist/middlewares/CompanyPolicyLock.js'));
  fs.copyFileSync(path.join(C5, 'live/companyRuleFlags.live.js'), path.join(root, 'dist/helpers/companyRuleFlags.js'));
  fs.copyFileSync(path.join(PKG, 'live/DIDNumber.live.js'), path.join(root, 'dist/models/DIDNumber.js'));
  /* C7 goes on UserController.js first — RC2 section 3 Step 5b, then Step 7. */
  execFileSync('python3', [path.join(PKG, '..', 'c7-delete-keeps-routing', 'patch_c7_delete_keeps_routing.py'),
    '--target', path.join(root, 'dist/controllers/UserController.js'), '--apply'], { stdio: 'ignore' });
  for (const script of [
    path.join(C5, 'patch_c5_settings_resolver.py'),
    path.join(C5, 'patch_c5_did_caller_id.py'),
    path.join(C6, 'patchers', 'patch_c6_did_controller.py'),
    path.join(PKG, 'patchers', 'patch_c6b_did_controller.py'),
    path.join(PKG, 'patchers', 'patch_c6b_user_controller.py'),
  ]) {
    execFileSync('python3', [script, '--root', root, '--apply'], { stdio: 'ignore' });
  }
  const out = {
    did: fs.readFileSync(path.join(root, 'dist/controllers/DID/DidController.js'), 'utf8'),
    user: fs.readFileSync(path.join(root, 'dist/controllers/UserController.js'), 'utf8'),
  };
  fs.rmSync(root, { recursive: true, force: true });
  return out;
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
 * Cut a class METHOD out of the patched file and make it callable.
 *
 * Cut by its own declaration at four-space indent and the next declaration at
 * the same indent, so what runs is the bytes on disk between them — no
 * re-typing and no paraphrase. The `_super` block is the one thing rewritten:
 * `super.sendError` outside a class is a syntax error, so it becomes a stub
 * that records what the handler answered.
 */
const liftMethod = (text, name, signature, context) => {
  const head = `    ${name}(${signature}) {\n`;
  const start = text.indexOf(head);
  if (start < 0) throw new Error(`${name} is not in the patched file`);
  const end = text.indexOf('\n    ', text.indexOf('\n    }\n', start));
  const body = text.slice(start, text.indexOf('\n    }\n', start) + '\n    }\n'.length);
  void end;
  if (!body.includes('MCM_C6B_GOVERNED_FIELD')) {
    throw new Error(`the lifted ${name} does not carry the C6b marker — the wrong bytes were cut`);
  }
  const callable = body
    .replace(head, `const ${name} = function (${signature}) {\n`)
    .replace(/const _super = Object\.create\(null, \{[\s\S]*?\n        \}\);/,
      'const _super = { sendError: { call: (t, ...a) => __answer("error", a) }, sendSuccess: { call: (t, ...a) => __answer("success", a) } };');
  const scope = Object.assign({ console, Promise, Object, String, Array, Set, Error, Symbol, JSON, Number, Boolean, Date, setImmediate: () => {}, module: { exports: {} } }, context);
  vm.createContext(scope);
  vm.runInContext(`${AWAITER}\n${callable}\nmodule.exports = ${name};`, scope);
  return scope.module.exports;
};

/* ---- the fake world ----------------------------------------------------- */

/**
 * `lockedFor` is the set of features the company/office has locked. The fake
 * policy services answer the same question the real ones answer — "which locked
 * features would this save move" — so the guard's probe is exercised for real.
 */
const world = ({ lockedFor = [], officeLocked = [], dids = [], person = {}, didThrows = false } = {}) => {
  const state = { updates: [], audits: [], answers: [], seeded: null };
  const row = Object.assign({
    uuid: 'me', company_uuid: 'acme', site_uuid: 'site-1',
    caller_id: '+441111', settings: {}, call_forwarding: { status: 'offline', outgoing_calls: { default_caller_id: '+441111' } },
  }, person);

  const violations = (locked) => (...args) => {
    const [stored, incoming] = args.slice(-2);
    return Promise.resolve(locked.filter((field) => JSON.stringify(stored && stored[field]) !== JSON.stringify(incoming && incoming[field])));
  };

  const deps = {
    companyLockedViolations: violations(lockedFor),
    siteLockedViolations: violations(officeLocked),
    DIDNumber: {
      findOne: (options) => {
        if (didThrows) return Promise.reject(new Error('did table down'));
        const wanted = options.where.did_number[OP.in] || [];
        return Promise.resolve(dids.find((d) => wanted.indexOf(d.did_number) !== -1
          && (!options.where.company_uuid || d.company_uuid === options.where.company_uuid)) || null);
      },
    },
    Op: OP,
    record: (actor, event) => { state.audits.push({ actor, event }); return Promise.resolve(true); },
    env: { COMPANY_POLICY_LOCK: 'enforce', OFFICE_POLICY_LOCK: 'enforce' },
    warn: () => {},
  };
  return { state, row, deps };
};

const userModel = (state, row) => ({
  findOne: () => Promise.resolve(row),
  findAll: () => Promise.resolve([row]),
  update: (values, options) => { state.updates.push({ values, options }); return Promise.resolve([1]); },
});

/* ======================================================================== */
/*  THE SUITE                                                               */
/* ======================================================================== */

const runSuite = async (guard, patched, quiet) => {
  const { state: score, ok, is } = makeScore(quiet);

  /* Read out of the patched file rather than re-typed here: the list the
     handler really uses is the list this suite must test against. */
  const governedKeys = JSON.parse(
    /const C6B_GOVERNED_SETTINGS = (\[[^\]]*\]);/.exec(patched.user)[1].replace(/'/g, '"'),
  );

  const liftUser = (name, signature, extra) => {
    const answers = [];
    const scope = Object.assign({
      C6B_GOVERNED_SETTINGS: governedKeys,
      __answer: (kind, args) => { answers.push({ kind, args }); return { kind, args }; },
      governedFieldGuard_1: guard,
      sequelize_1: { Op: OP },
      CommonHelper_1: { default: { sanitizePhoneNumber: (n) => String(n === null || n === undefined ? '' : n).replace(/[^\d+]/g, ''), profileAndRoleUpdates: () => Promise.resolve() } },
      utils_1: { isValidJson: () => true, sanitizeNumber: (n) => String(n).replace(/[^\d+]/g, '') },
      AuthValidator_1: { userStatus: { validate: () => ({ error: null }) } },
      QueueAgentModel_1: { default: { updateMany: () => Promise.resolve() } },
    }, extra);
    return { handler: liftMethod(patched.user, name, signature, scope), answers };
  };

  /* ==================================================================== */
  /*  1. POST /api/user/update-caller-id                                   */
  /* ==================================================================== */

  /* 1a. THE ATTACK. The company has LOCKED the number people show. The person
     owns the number and is changing it. It must be refused with 403 and the
     column must not move. */
  {
    const { state, row, deps } = world({
      lockedFor: ['display_number'],
      dids: [{ did_number: '+442222', company_uuid: 'acme', user_uuid: 'me' }],
    });
    const status = [];
    const { handler, answers } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { caller_id: '+442222' } },
      { status: (code) => ({ json: (payload) => { status.push({ code, payload }); return payload; } }) });
    is('update-caller-id ATTACK: refused with 403', status[0] && status[0].code, 403);
    is('update-caller-id ATTACK: and it names the locked rule', status[0] && status[0].payload.locked_fields, ['display_number']);
    is('update-caller-id ATTACK: the column did not move', state.updates.length, 0);
    is('update-caller-id ATTACK: no success was sent', answers.filter((a) => a.kind === 'success').length, 0);
  }

  /* 1b. THE CONTROL. The IDENTICAL request with the lock lifted. Without this
     a 403 could just as well mean the endpoint is broken. */
  {
    const { state, row, deps } = world({
      lockedFor: [],
      dids: [{ did_number: '+442222', company_uuid: 'acme', user_uuid: 'me' }],
    });
    const status = [];
    const { handler, answers } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { caller_id: '+442222' } },
      { status: (code) => ({ json: (payload) => { status.push({ code, payload }); return payload; } }) });
    is('update-caller-id CONTROL: not refused', status.length, 0);
    is('update-caller-id CONTROL: it was saved', state.updates.length, 1);
    is('update-caller-id CONTROL: and answered success', answers.filter((a) => a.kind === 'success').length, 1);
    const values = state.updates[0] && state.updates[0].values;
    is('update-caller-id CONTROL: home one, users.caller_id', values && values.caller_id, '+442222');
    is('update-caller-id CONTROL: home two, the forwarding blob',
      values && values.call_forwarding.outgoing_calls.default_caller_id, '+442222');
    ok('update-caller-id CONTROL: the rest of the blob is kept',
      values && values.call_forwarding.status === 'offline');
    is('update-caller-id CONTROL: the write is company scoped',
      state.updates[0] && state.updates[0].options.where.company_uuid, 'acme');
  }

  /* 1c. THE OTHER ATTACK: a number that is not yours. Nothing in the live
     handler asked this, so any signed-in person could present any number. */
  {
    const { state, row, deps } = world({
      lockedFor: [],
      dids: [{ did_number: '+443333', company_uuid: 'acme', user_uuid: 'somebody-else' }],
    });
    const { handler, answers } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { caller_id: '+443333' } },
      { status: () => ({ json: (p) => p }) });
    is('update-caller-id ATTACK 2: a colleague’s number is refused', state.updates.length, 0);
    ok('update-caller-id ATTACK 2: and the refusal says why',
      answers.some((a) => a.kind === 'error' && /somebody else/i.test(String(a.args[1]))));
  }

  /* 1d. And a number belonging to nobody at all — another company's. */
  {
    const { state, row, deps } = world({ lockedFor: [], dids: [] });
    const { handler } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { caller_id: '+449999' } },
      { status: () => ({ json: (p) => p }) });
    is('update-caller-id ATTACK 3: a number off the account is refused', state.updates.length, 0);
  }

  /* 1e. SELF ONLY. A uuid in the body must be ignored: the row written is the
     one from the token. */
  {
    const { state, row, deps } = world({
      lockedFor: [],
      dids: [{ did_number: '+442222', company_uuid: 'acme', user_uuid: 'me' }],
    });
    const { handler } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { caller_id: '+442222', uuid: 'victim', user_uuid: 'victim' } },
      { status: () => ({ json: (p) => p }) });
    is('update-caller-id: a uuid in the body is ignored',
      state.updates[0] && state.updates[0].options.where.uuid, 'me');
  }

  /* 1f. A save that moves nothing is never refused, even under a lock. This is
     what keeps a locked person's own page saveable. */
  {
    const { state, row, deps } = world({
      lockedFor: ['display_number'],
      dids: [{ did_number: '+441111', company_uuid: 'acme', user_uuid: 'me' }],
    });
    const status = [];
    const { handler } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { caller_id: '+441111' } },
      { status: (code) => ({ json: (p) => { status.push(code); return p; } }) });
    is('update-caller-id: a no-op save under a lock is allowed', status.length, 0);
  }

  /* 1g. An ADMIN is not subject to the lock — the deployed middleware lets one
     through before it reads anything, and this guard copies that. */
  {
    const { state, row, deps } = world({
      lockedFor: ['display_number'],
      dids: [{ did_number: '+442222', company_uuid: 'acme', user_uuid: 'me' }],
    });
    const status = [];
    const { handler } = liftUser('updateCallerId', 'request, response', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: deps.DIDNumber },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'ADMIN' }, body: { caller_id: '+442222' } },
      { status: (code) => ({ json: (p) => { status.push(code); return p; } }) });
    is('update-caller-id: an ADMIN is not refused', status.length, 0);
    is('update-caller-id: and the admin’s change is saved', state.updates.length, 1);
  }

  /* ==================================================================== */
  /*  2. POST /api/user/update-status                                      */
  /* ==================================================================== */

  /* 2a. THE ATTACK, which is a race rather than a request: the blob this
     handler read still shows a number that has since been released. The write
     must carry the FRESH governed value, not the stale one. */
  {
    const { state, deps } = world({});
    const stale = { status: 'offline', outgoing_calls: { default_caller_id: '+441111' }, incoming_calls: { closed_hour_action: 'voicemail' } };
    const fresh = { status: 'offline', outgoing_calls: { default_caller_id: null }, incoming_calls: { closed_hour_action: 'forward' } };
    let call = 0;
    const model = {
      findOne: () => Promise.resolve(call++ === 0
        ? { uuid: 'me', call_forwarding: stale }
        : { uuid: 'me', call_forwarding: fresh }),
      update: (values, options) => { state.updates.push({ values, options }); return Promise.resolve([1]); },
    };
    const { handler } = liftUser('updateUserStatus', 'request, response', {
      User_1: { default: model },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { socket_status: 'online' } }, {});
    const written = state.updates[0] && state.updates[0].values.call_forwarding;
    is('update-status ATTACK: the released number is not resurrected',
      written && written.outgoing_calls.default_caller_id, null);
    is('update-status ATTACK: nor the stale closed-hours action',
      written && written.incoming_calls.closed_hour_action, 'forward');
    is('update-status ATTACK: and the status this writer IS for still lands',
      written && written.status, 'online');
  }

  /* 2b. THE CONTROL. Nothing moved underneath it, so the blob is unchanged
     apart from `status`. Without this, 2a would pass for a handler that threw
     the whole column away. */
  {
    const { state, deps } = world({});
    const blob = { status: 'offline', outgoing_calls: { default_caller_id: '+441111' }, incoming_calls: { closed_hour_action: 'voicemail' }, other: { kept: true } };
    const model = {
      findOne: () => Promise.resolve({ uuid: 'me', call_forwarding: JSON.parse(JSON.stringify(blob)) }),
      update: (values, options) => { state.updates.push({ values, options }); return Promise.resolve([1]); },
    };
    const { handler } = liftUser('updateUserStatus', 'request, response', {
      User_1: { default: model },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { socket_status: 'online' } }, {});
    const written = state.updates[0] && state.updates[0].values.call_forwarding;
    is('update-status CONTROL: the governed number is kept',
      written && written.outgoing_calls.default_caller_id, '+441111');
    is('update-status CONTROL: the governed closed-hours action is kept',
      written && written.incoming_calls.closed_hour_action, 'voicemail');
    ok('update-status CONTROL: and so is everything ungoverned',
      written && written.other && written.other.kept === true);
    is('update-status CONTROL: status is what changed', written && written.status, 'online');
  }

  /* ==================================================================== */
  /*  3. POST /api/user/assign-role-bulk-users                             */
  /* ==================================================================== */

  /* 3a. A person has CHOSEN a recording setting. A bulk role change must move
     their role and nothing else — the rule src/lib/role-templates.ts applies on
     the website, here on the server. */
  {
    const { state, deps } = world({});
    const stored = { recording: { value: 'none' }, voicemail_pin: { value: '1234' }, role: { label: 'Agent', value: 'r1' } };
    const model = {
      findAll: () => Promise.resolve([{ uuid: 'them', settings: JSON.parse(JSON.stringify(stored)), role: 'AGENT', role_uuid: 'r1', custom_role_uuid: null }]),
      update: (values, options) => { state.updates.push({ values, options }); return Promise.resolve([1]); },
    };
    const { handler, answers } = liftUser('assignBulkRoleToUser', 'req, res', {
      User_1: { default: model },
      c6bDeps: () => deps,
      RoleResolverService_1: { default: {
        resolveRequestedRole: () => Promise.resolve({ ok: true, role: { label: 'Supervisor', systemRole: 'SUPERVISOR', roleUuid: 'r2', customRoleUuid: null } }),
        resolveCaller: () => Promise.resolve({ role: 'ADMIN' }),
        resolveIdentity: () => Promise.resolve({ role: 'AGENT' }),
      } },
      roleGuard_1: { decideRoleChange: () => ({ ok: true, apply: true }) },
    });
    await handler({ auth: { uuid: 'boss', company_uuid: 'acme', role: 'ADMIN' }, body: { role_uuid: 'r2', users: ['them'] } }, {});
    const written = state.updates[0] && state.updates[0].values.settings;
    is('bulk-role: the role moved', written && written.role.label, 'Supervisor');
    is('bulk-role: the chosen recording setting did NOT', written && written.recording, { value: 'none' });
    is('bulk-role: nor the voicemail rule', written && written.voicemail_pin, { value: '1234' });
    is('bulk-role: the write is company scoped',
      state.updates[0] && state.updates[0].options.where.company_uuid, 'acme');
    is('bulk-role: ONE audit entry for the run, not one per person', state.audits.length, 1);
    /* skipped_chosen is 0 and SHOULD be: the live endpoint applies no settings
       template at all, so there is nothing for the rule to skip today. The rule
       is in place so that a template added later cannot overwrite a choice. The
       pair below proves it really does keep one when there IS something to
       keep — without that, this zero would mean nothing. */
    is('bulk-role: and it counts what the run did', state.audits[0] && state.audits[0].event.changes.counts,
      { applied: 1, skipped_locked: 0, skipped_chosen: 0 });
    {
      const clobbered = guard.preserveGovernedPaths(
        { recording: { value: 'none' }, role: { label: 'Agent' } },
        { recording: { value: 'all' }, role: { label: 'Supervisor' } },
        governedKeys,
      );
      is('bulk-role: ATTACK — a template that tried to overwrite a choice is stopped',
        clobbered.recording, { value: 'none' });
      is('bulk-role: CONTROL — and `role`, which is not in the list, still moves',
        clobbered.role, { label: 'Supervisor' });
    }
    is('bulk-role: it answered success', answers.filter((a) => a.kind === 'success').length, 1);
  }

  /* 3b. THE CONTROL for 3a: the harness CAN see a settings key move. Without
     it, "recording did not change" would also pass for a handler that wrote
     nothing at all. */
  {
    const { state, deps } = world({});
    const model = {
      findAll: () => Promise.resolve([{ uuid: 'them', settings: { role: { label: 'Agent', value: 'r1' } }, role: 'AGENT' }]),
      update: (values, options) => { state.updates.push({ values, options }); return Promise.resolve([1]); },
    };
    const { handler } = liftUser('assignBulkRoleToUser', 'req, res', {
      User_1: { default: model },
      c6bDeps: () => deps,
      RoleResolverService_1: { default: {
        resolveRequestedRole: () => Promise.resolve({ ok: true, role: { label: 'Supervisor', systemRole: 'SUPERVISOR', roleUuid: 'r2', customRoleUuid: null } }),
        resolveCaller: () => Promise.resolve({ role: 'ADMIN' }),
        resolveIdentity: () => Promise.resolve({ role: 'AGENT' }),
      } },
      roleGuard_1: { decideRoleChange: () => ({ ok: true, apply: true }) },
    });
    await handler({ auth: { uuid: 'boss', company_uuid: 'acme', role: 'ADMIN' }, body: { role_uuid: 'r2', users: ['them'] } }, {});
    const written = state.updates[0] && state.updates[0].values.settings;
    is('bulk-role CONTROL: a key the run IS for really does move', written && written.role.value, 'r2');
    ok('bulk-role CONTROL: one entry was recorded for the run', state.audits.length === 1);
    ok('bulk-role CONTROL: and it carries the counts',
      state.audits.length === 1 && state.audits[0].event.changes.counts.applied === 1);
  }

  /* ==================================================================== */
  /*  4. POST /api/did/set-default-did                                     */
  /* ==================================================================== */

  const liftDid = (name, signature, extra) => {
    const answers = [];
    const scope = Object.assign({
      __answer: (kind, args) => { answers.push({ kind, args }); return { kind, args }; },
      governedFieldGuard_1: guard,
      governedWriteGuard_1: loadCjs(path.join(C6, "src", "governedWriteGuard.js")),
      sequelize_1: { Op: OP },
      CommonHelper_1: { default: { sanitizePhoneNumber: (n) => String(n).replace(/[^\d+]/g, '') } },
      utils_1: { sanitizeNumber: (n) => String(n).replace(/[^\d+]/g, '') },
    }, extra);
    return { handler: liftMethod(patched.did, name, signature, scope), answers };
  };

  /* 4a. THE ATTACK. The person owns the number — setDefaultDid already checks
     that — but the company has locked the displayed number. */
  {
    const { state, row, deps } = world({ lockedFor: ['display_number'] });
    const status = [];
    const { handler } = liftDid('setDefaultDid', 'req, res', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: { findOne: () => Promise.resolve({ did_number: '+442222', user_uuid: 'me' }) } },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { did_number: '+442222' } },
      { status: (code) => ({ json: (payload) => { status.push({ code, payload }); return payload; } }) });
    is('set-default-did ATTACK: refused with 403', status[0] && status[0].code, 403);
    is('set-default-did ATTACK: and it names the locked rule', status[0] && status[0].payload.locked_fields, ['display_number']);
    is('set-default-did ATTACK: the column did not move', state.updates.length, 0);
  }

  /* 4b. THE CONTROL: the same request, lock lifted. */
  {
    const { state, row, deps } = world({ lockedFor: [] });
    const status = [];
    const { handler, answers } = liftDid('setDefaultDid', 'req, res', {
      User_1: { default: userModel(state, row) },
      DIDNumber_1: { default: { findOne: () => Promise.resolve({ did_number: '+442222', user_uuid: 'me' }) } },
      c6bDeps: () => deps,
    });
    await handler({ auth: { uuid: 'me', company_uuid: 'acme', role: 'USER' }, body: { did_number: '+442222' } },
      { status: (code) => ({ json: (p) => { status.push(code); return p; } }) });
    is('set-default-did CONTROL: not refused', status.length, 0);
    is('set-default-did CONTROL: it was saved', state.updates.length, 1);
    is('set-default-did CONTROL: and answered success', answers.filter((a) => a.kind === 'success').length, 1);
    const values = state.updates[0] && state.updates[0].values;
    is('set-default-did CONTROL: home one', values && values.caller_id, '+442222');
    is('set-default-did CONTROL: home two, which the live code never wrote',
      values && values.call_forwarding.outgoing_calls.default_caller_id, '+442222');
    is('set-default-did CONTROL: company scoped',
      state.updates[0] && state.updates[0].options.where.company_uuid, 'acme');
  }

  /* ==================================================================== */
  /*  5. The guard's own rules, where a lifted handler cannot reach        */
  /* ==================================================================== */

  /* 5a. `buyVirtualDid` places a carrier order and opens a transaction before
     it writes, so it is exercised at the level the patch changes rather than by
     running the purchase. THE STATIC HALF: the patched bytes really do carry
     each of the three changes. */
  {
    const region = patched.did.slice(patched.did.indexOf('buyVirtualDid(req, res)'));
    ok('buy-virtual-did: the seeder runs over the generated settings',
      /seedNewUserSettings/.test(region.slice(0, 12000)));
    ok('buy-virtual-did: the write uses the seeded blob',
      /settings: c6bSeeded/.test(region.slice(0, 20000)));
    ok('buy-virtual-did: and writes the second home too',
      /call_forwarding: governedFieldGuard_1\.withDefaultCallerId\(callForwarding/.test(region.slice(0, 20000)));
    ok('buy-virtual-did: the write is company scoped',
      /where: \{ uuid, company_uuid \}, transaction/.test(region.slice(0, 20000)));
  }

  /* 5b. THE BEHAVIOURAL HALF, on the decision the patch inserted: a locked
     company keeps the stored number, an unlocked one takes the new one. */
  {
    const { deps } = world({ lockedFor: ['display_number'] });
    const locked = await guard.lockDecisionFor(
      { feature: 'display_number', settingsPath: 'display_number', auth: { uuid: 'u', company_uuid: 'acme', role: 'SYSTEM' }, storedSettings: {}, siteUuid: 's' }, deps);
    ok('buy-virtual-did ATTACK: the lock is seen', locked.locked && locked.enforced);
    const { deps: open } = world({ lockedFor: [] });
    const unlocked = await guard.lockDecisionFor(
      { feature: 'display_number', settingsPath: 'display_number', auth: { uuid: 'u', company_uuid: 'acme', role: 'SYSTEM' }, storedSettings: {}, siteUuid: 's' }, open);
    ok('buy-virtual-did CONTROL: an unlocked company is not reported as locked', !unlocked.locked);
  }

  /* 5c. The OFFICE tier, which is the one that ENFORCES by default. */
  {
    const { deps } = world({ lockedFor: [], officeLocked: ['display_number'] });
    const decision = await guard.lockDecisionFor(
      { feature: 'display_number', settingsPath: 'display_number', auth: { uuid: 'u', company_uuid: 'acme', role: 'USER' }, storedSettings: {}, siteUuid: 's' }, deps);
    is('an office lock is seen, and named as the office', decision.tiers, ['office']);
  }

  /* 5d. `role` is never enforced, because the deployed middleware filters it
     out of both its lists. Answering differently here would refuse saves the
     settings page allows. */
  {
    const { deps } = world({ lockedFor: ['role'] });
    const decision = await guard.lockDecisionFor(
      { feature: 'role', settingsPath: 'role', auth: { uuid: 'u', company_uuid: 'acme', role: 'USER' }, storedSettings: {}, siteUuid: 's' }, deps);
    ok('role is never enforced, as the deployed middleware decides', !decision.enforced);
  }

  /* 5e. FAIL OPEN, and say so. A policy read that throws must not take the
     caller-id page down, but it must not read as "not locked" either. */
  {
    const { deps } = world({});
    deps.companyLockedViolations = () => Promise.reject(new Error('tenant-api down'));
    const decision = await guard.lockDecisionFor(
      { feature: 'display_number', settingsPath: 'display_number', auth: { uuid: 'u', company_uuid: 'acme', role: 'USER' }, storedSettings: {}, siteUuid: 's' }, deps);
    ok('a policy read that throws does not refuse', !decision.enforced);
    ok('but it is not called "known" either', decision.known === false);
  }

  /* 5f. The ownership question FAILS CLOSED when the DID table cannot be read
     for a CHANGING value, and stays open for a no-op. */
  {
    const { row, deps } = world({ didThrows: true });
    const refused = await guard.numberBelongsToPerson({ person: row, companyUuid: 'acme', next: '+442222', changes: true }, deps);
    ok('an unreadable DID table refuses a change', !refused.ok && refused.known === false);
    const allowed = await guard.numberBelongsToPerson({ person: row, companyUuid: 'acme', next: '+441111', changes: false }, deps);
    ok('CONTROL: and still allows a save that moves nothing', allowed.ok);
  }

  /* 5g. The starter-template rule, twinned with the website's own. Both
     implementations are run over the same cases and compared, so the two halves
     cannot drift apart silently. */
  {
    const starter = { recording: { value: 'all' }, transcription: { value: 'on' }, voicemail_pin: { value: '0000' } };
    const cases = [
      { name: 'nothing held, nothing locked', current: {}, locked: [] },
      { name: 'one held', current: { recording: { value: 'none' } }, locked: [] },
      { name: 'one held as false', current: { transcription: false }, locked: [] },
      { name: 'one held as null is not an answer', current: { recording: null }, locked: [] },
      { name: 'a VALUELESS lock is still a lock', current: {}, locked: ['recording'] },
      { name: 'locked and held', current: { recording: { value: 'none' } }, locked: ['recording'] },
    ];
    for (const item of cases) {
      const mine = guard.applyStarterSettings({
        storedSettings: item.current, starter, isLocked: (key) => item.locked.indexOf(key) !== -1,
      });
      is(`starter rule, ${item.name}: applied`, mine.applied.sort(),
        Object.keys(starter).filter((k) => item.locked.indexOf(k) === -1
          && (item.current[k] === undefined || item.current[k] === null)).sort());
      is(`starter rule, ${item.name}: skipped because locked`, mine.skippedLocked.sort(),
        Object.keys(starter).filter((k) => item.locked.indexOf(k) !== -1).sort());
      is(`starter rule, ${item.name}: skipped because chosen`, mine.skippedChosen.sort(),
        Object.keys(starter).filter((k) => item.locked.indexOf(k) === -1
          && item.current[k] !== undefined && item.current[k] !== null).sort());
    }
    /* THE CONTROL for the whole block: the lock is asked BEFORE the value, so a
       valueless lock is skipped rather than filled. That ordering was R-9. */
    const r9 = guard.applyStarterSettings({ storedSettings: {}, starter, isLocked: (key) => key === 'recording' });
    ok('R-9: a valueless lock is NOT treated as safe to fill', r9.applied.indexOf('recording') === -1);
    ok('R-9 CONTROL: an unlocked valueless key still IS filled', r9.applied.indexOf('transcription') !== -1);
  }

  return score;
};

/* ======================================================================== */

(async () => {
  const guard = loadGuard();
  const patched = patchedTree();

  const real = await runSuite(guard, patched, false);
  console.log(`c6b governed field guard: ${real.passed} passed, ${real.failed} failed`);

  /* ---- THE MUTANT ------------------------------------------------------ */
  const mutant = loadGuard((source) => source
    /* the refusal never fires */
    .replace('if (!changes || !lock.enforced)', 'if (true)')
    /* the second home never lands */
    .replace('outgoing.default_caller_id = next;', 'outgoing.default_caller_id = outgoing.default_caller_id;')
    /* the preserved sub-paths are dropped */
    .replace('if (from === undefined)\n      return;', 'if (true)\n      return;')
    .replace('if (from === undefined) return;', 'if (true) return;'));

  const broken = await runSuite(mutant, patched, true);
  console.log(`  the mutant: ${broken.passed} passed, ${broken.failed} failed (it MUST fail)`);

  if (real.failed > 0) process.exitCode = 1;
  if (broken.failed === 0) {
    console.error('FAIL the mutant survived the suite. A harness that passes against a broken guard proves nothing.');
    process.exitCode = 1;
  }
})();
