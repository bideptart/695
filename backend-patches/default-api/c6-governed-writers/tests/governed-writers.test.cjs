/* The C6 guard, and the PATCHED handler, driven.
 *
 * -----------------------------------------------------------------------------
 * WHAT IS REAL HERE AND WHAT IS A STAND-IN
 *
 * REAL: the guard module the patchers install (compiled from
 * `src/governedWriteGuard.ts` by `build-guard.sh`), and the live bytes of
 * `unassignDidNumber` off 181 with C5's patchers AND THIS PACKAGE'S OWN run
 * over them. The handler is cut out of the patched file and EXECUTED - not
 * read, not described.
 *
 * STAND-IN: the Sequelize models, the policy read and the audit writer are
 * fakes that record what they were asked for. The question this suite answers
 * is what the handler asks for, and a test that needs 181 is a test nobody runs.
 *
 * -----------------------------------------------------------------------------
 * EVERY CASE HAS A CONTROL OF THE SAME SHAPE
 *
 * The C5 audit's lesson: a guard that refuses everything passes a suite of
 * refusals. So every "an audit entry is written" is paired with the identical
 * run with the rule UNLOCKED and no entry, and both assert THE WRITE STILL
 * HAPPENED - C6's answer is "allowed, but not silent", and a guard that began
 * refusing admin actions would break number management.
 *
 * -----------------------------------------------------------------------------
 * THE MUTANT
 *
 * At the end the guard is reloaded with one line broken and the whole suite is
 * re-run against it. It MUST fail. A harness that passes against a broken guard
 * is evidence of nothing, so this file exits non-zero if the mutant survives.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Module = require('module');

const PKG = path.join(__dirname, '..');
const LIVE = path.join(PKG, 'live');
const C5 = path.join(PKG, '..', 'c5-settings-resolver');
const GUARD_PATH = path.join(PKG, 'src', 'governedWriteGuard.js');

const OP = { in: Symbol('in'), not: Symbol('not') };

/* ---- scoring ----------------------------------------------------------- */

const makeScore = (quiet) => {
  const score = {
    passed: 0,
    failed: 0,
    ok(name, condition) {
      if (condition) score.passed += 1;
      else {
        score.failed += 1;
        if (!quiet) console.error(`FAIL ${name}`);
      }
    },
    is(name, actual, expected) {
      const a = JSON.stringify(actual);
      const b = JSON.stringify(expected);
      if (a === b) score.passed += 1;
      else {
        score.failed += 1;
        if (!quiet) console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
      }
    },
  };
  return score;
};

/* ---- the fake world ---------------------------------------------------- */

const world = ({ people = [], numbers = [], locked = false, policyThrows = false } = {}) => {
  const state = {
    people: people.map((p) => ({ ...p })),
    numbers: numbers.map((n) => ({ ...n })),
    writes: [],
    audits: [],
    warnings: [],
  };
  const deps = {
    User: {
      findAll: async (options) => {
        const where = (options && options.where) || {};
        return state.people.filter((person) => {
          if (where.company_uuid && person.company_uuid !== where.company_uuid) return false;
          if (where.uuid && person.uuid !== where.uuid) return false;
          const callerId = where.caller_id;
          if (callerId && typeof callerId === 'object') {
            return (callerId[OP.in] || []).includes(String(person.caller_id ?? ''));
          }
          return true;
        });
      },
      findOne: async () => state.people[0] || null,
      update: async (values, options) => {
        state.writes.push({ uuid: options.where.uuid, values });
        const person = state.people.find((p) => p.uuid === options.where.uuid);
        if (person) Object.assign(person, values);
        return [1];
      },
    },
    DIDNumber: {
      findOne: async (options) => {
        const where = (options && options.where) || {};
        /* Two query shapes reach this model: "is this number ours?" (a plain
           did_number) and "what else does this person hold?" (a user_uuid with
           the released number excluded). Both are answered, because the lifted
           handler asks the first before it asks the second. */
        if (typeof where.did_number === 'string') {
          return state.released === where.did_number
            ? null
            : { did_number: where.did_number, user_uuid: state.people[0] ? state.people[0].uuid : null };
        }
        const excluded = [].concat((where.did_number && where.did_number[OP.not]) || []);
        return (
          state.numbers.find((n) => n.user_uuid === where.user_uuid && !excluded.includes(String(n.did_number))) || null
        );
      },
      update: async () => [1],
    },
    Company: { findOne: async () => ({ uuid: 'company-1', db_name: 'tenant_one' }) },
    readPolicy: async () => {
      if (policyThrows) throw new Error('tenant-api is unreachable');
      return { source: 'company', settings: { locked } };
    },
    lockedFieldsIn: (settings) => (settings && settings.locked ? ['display_number'] : []),
    record: async (actor, event) => {
      state.audits.push({ actor, event });
    },
    Op: OP,
    warn: (message, detail) => state.warnings.push(`${message} ${detail || ''}`),
  };
  return { state, deps };
};

/* ---- loading the guard, optionally broken ------------------------------ */

const loadGuard = (transform) => {
  let source = fs.readFileSync(GUARD_PATH, 'utf8');
  if (transform) {
    const changed = transform(source);
    if (changed === source) throw new Error('the mutant transform changed nothing - it would prove nothing');
    source = changed;
  }
  const module_ = new Module(GUARD_PATH, null);
  module_.filename = GUARD_PATH;
  module_.paths = Module._nodeModulePaths(path.dirname(GUARD_PATH));
  module_._compile(source, GUARD_PATH);
  return module_.exports;
};

/* ---- the patched controller, from the real live bytes ------------------ */

const patchedDidController = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'c6-lift-'));
  fs.mkdirSync(path.join(root, 'dist/controllers/DID'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/services'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/middlewares'), { recursive: true });
  fs.mkdirSync(path.join(root, 'dist/helpers'), { recursive: true });
  fs.copyFileSync(path.join(LIVE, 'DidController.live.js'), path.join(root, 'dist/controllers/DID/DidController.js'));
  /* C5's resolver patcher needs its own two files present; without them the
     chain this suite depends on cannot be reproduced. */
  fs.copyFileSync(path.join(C5, 'live/CompanyPolicyLock.live.js'), path.join(root, 'dist/middlewares/CompanyPolicyLock.js'));
  fs.copyFileSync(path.join(C5, 'live/companyRuleFlags.live.js'), path.join(root, 'dist/helpers/companyRuleFlags.js'));
  for (const script of [
    path.join(C5, 'patch_c5_settings_resolver.py'),
    path.join(C5, 'patch_c5_did_caller_id.py'),
    path.join(PKG, 'patchers', 'patch_c6_did_controller.py'),
  ]) {
    execFileSync('python3', [script, '--root', root, '--apply'], { stdio: 'ignore' });
  }
  const text = fs.readFileSync(path.join(root, 'dist/controllers/DID/DidController.js'), 'utf8');
  fs.rmSync(root, { recursive: true, force: true });
  return text;
};

/**
 * Cut `unassignDidNumber` out of the patched file and make it callable.
 *
 * Cut by its own declaration and the next top-level `const`, so what runs is
 * the bytes on disk between them - no re-typing and no paraphrase.
 */
const liftUnassign = (text, guard, deps) => {
  const start = text.indexOf('const unassignDidNumber = (did_number) =>');
  if (start < 0) throw new Error('unassignDidNumber is not in the patched file');
  const end = text.indexOf('\nconst ', start + 10);
  if (end < 0) throw new Error('the end of unassignDidNumber could not be found');
  const body = text.slice(start, end);
  if (!body.includes('MCM_C6_GOVERNED_WRITE')) {
    throw new Error('the lifted handler does not carry the C6 marker - the wrong bytes were cut');
  }

  const awaiter = `function __awaiter(thisArg, _arguments, P, generator) {
      function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
      return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
      });
    }`;

  const context = {
    console,
    Promise,
    Object,
    String,
    Array,
    Set,
    Error,
    Symbol,
    governedWriteGuard_1: guard,
    c6Deps: () => deps,
    sequelize_1: { Op: OP },
    CommonHelper_1: { default: { sanitizePhoneNumber: (n) => String(n) } },
    User_1: { default: deps.User },
    DIDNumber_1: { default: deps.DIDNumber },
    module: { exports: {} },
  };
  vm.createContext(context);
  vm.runInContext(`${awaiter}\n${body}\nmodule.exports = unassignDidNumber;`, context);
  return context.module.exports;
};

/* ======================================================================== */
/*  THE SUITE                                                               */
/* ======================================================================== */

const runSuite = async (guard, label, patchedDid, quiet) => {
  const { ok, is } = makeScore(quiet);
  const score = makeScore(quiet);
  void ok;
  void is;

  /* 1. RELEASE, locked: the write happens AND an entry is recorded. */
  {
    const { state, deps } = world({
      people: [
        { uuid: 'p1', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: { incoming_calls: { keep: 'me' } } },
      ],
      locked: true,
    });
    const outcome = await guard.releaseCallerId({ didNumber: '+441234', companyUuid: 'company-1', action: 'release' }, deps);
    score.is(`${label} release/locked: the write was NOT refused`, state.writes.length, 1);
    score.is(`${label} release/locked: caller_id cleared`, state.writes[0].values.caller_id, null);
    score.is(
      `${label} release/locked: the SECOND home was written too`,
      state.writes[0].values.call_forwarding.outgoing_calls.default_caller_id,
      null,
    );
    score.is(
      `${label} release/locked: the rest of call_forwarding survived`,
      state.writes[0].values.call_forwarding.incoming_calls,
      { keep: 'me' },
    );
    score.is(`${label} release/locked: one audit entry`, state.audits.length, 1);
    score.is(`${label} release/locked: named as a release`, state.audits[0].event.action, 'number.release.locked_caller_id');
    score.is(`${label} release/locked: it names both values`, state.audits[0].event.changes.caller_id, {
      from: '+441234',
      to: null,
    });
    score.is(`${label} release/locked: reported as audited`, outcome.changed, [
      { uuid: 'p1', from: '+441234', to: null, audited: true },
    ]);
  }

  /* CONTROL: identical, rule UNLOCKED. */
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} }],
      locked: false,
    });
    await guard.releaseCallerId({ didNumber: '+441234', companyUuid: 'company-1', action: 'release' }, deps);
    score.is(`${label} CONTROL release/unlocked: the write still happened`, state.writes.length, 1);
    score.is(`${label} CONTROL release/unlocked: and NO audit entry`, state.audits.length, 0);
  }

  /* 2. RELEASE re-resolves rather than always writing null. */
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} }],
      numbers: [{ did_number: '+449999', user_uuid: 'p1' }],
      locked: true,
    });
    await guard.releaseCallerId({ didNumber: '+441234', companyUuid: 'company-1', action: 'release' }, deps);
    score.is(`${label} release: the person keeps a number they still hold`, state.writes[0].values.caller_id, '+449999');
    score.is(
      `${label} release: and the second home follows it`,
      state.writes[0].values.call_forwarding.outgoing_calls.default_caller_id,
      '+449999',
    );
  }

  /* 3. RELEASE is scoped to a company, with the unscoped control. */
  {
    const { state, deps } = world({
      people: [
        { uuid: 'mine', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} },
        { uuid: 'theirs', company_uuid: 'company-2', caller_id: '+441234', call_forwarding: {} },
      ],
    });
    await guard.releaseCallerId({ didNumber: '+441234', companyUuid: 'company-1', action: 'release' }, deps);
    score.is(`${label} release: only this company's person was touched`, state.writes.map((w) => w.uuid), ['mine']);
  }
  {
    const { state, deps } = world({
      people: [
        { uuid: 'mine', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} },
        { uuid: 'theirs', company_uuid: 'company-2', caller_id: '+441234', call_forwarding: {} },
      ],
    });
    await guard.releaseCallerId({ didNumber: '+441234', action: 'release' }, deps);
    score.is(`${label} CONTROL: with no company both are reached`, state.writes.map((w) => w.uuid), ['mine', 'theirs']);
  }

  /* 4. A value that does not move writes nothing. */
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: null, call_forwarding: {} }],
      locked: true,
    });
    await guard.releaseCallerId({ didNumber: '', companyUuid: 'company-1', action: 'release' }, deps);
    score.is(`${label} an empty number reaches nobody`, state.writes.length, 0);
    score.is(`${label} and records nothing`, state.audits.length, 0);
  }

  /* 5. SET: a number assigned, locked and unlocked. */
  {
    const { state, deps } = world({
      people: [
        { uuid: 'p1', company_uuid: 'company-1', caller_id: '+440000', call_forwarding: { outgoing_calls: { other: 1 } } },
      ],
      locked: true,
    });
    const result = await guard.applyCallerIdSet({ userUuid: 'p1', next: '+441111', action: 'create' }, deps);
    score.ok(`${label} set/locked: handled, not refused`, result.handled === true);
    score.is(`${label} set/locked: caller_id written`, state.writes[0].values.caller_id, '+441111');
    score.is(
      `${label} set/locked: second home written`,
      state.writes[0].values.call_forwarding.outgoing_calls.default_caller_id,
      '+441111',
    );
    score.is(
      `${label} set/locked: the rest of outgoing_calls survived`,
      state.writes[0].values.call_forwarding.outgoing_calls.other,
      1,
    );
    score.is(`${label} set/locked: one audit entry`, state.audits.length, 1);
    score.is(`${label} set/locked: named as a create`, state.audits[0].event.action, 'number.create.locked_caller_id');
  }
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: '+440000', call_forwarding: {} }],
      locked: false,
    });
    await guard.applyCallerIdSet({ userUuid: 'p1', next: '+441111', action: 'create' }, deps);
    score.is(`${label} CONTROL set/unlocked: the write still happened`, state.writes.length, 1);
    score.is(`${label} CONTROL set/unlocked: and NO audit entry`, state.audits.length, 0);
  }

  /* 6. PURGE: the person is gone, the override is still recorded. */
  {
    const { state, deps } = world({ locked: true });
    const recorded = await guard.noteGovernedOverwrite(
      { action: 'purge', person: { uuid: 'gone', company_uuid: 'company-1' }, before: '+441234', after: null },
      deps,
    );
    score.ok(`${label} purge/locked: recorded`, recorded === true);
    score.is(`${label} purge/locked: named as a purge`, state.audits[0].event.action, 'person.purge.locked_caller_id');
  }
  {
    const { state, deps } = world({ locked: true });
    const recorded = await guard.noteGovernedOverwrite(
      { action: 'purge', person: { uuid: 'gone', company_uuid: 'company-1' }, before: null, after: null },
      deps,
    );
    score.ok(`${label} CONTROL purge: an unchanged value records nothing`, recorded === false && state.audits.length === 0);
  }

  /* 7. The policy read fails: fail OPEN, and say so. */
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} }],
      policyThrows: true,
    });
    await guard.releaseCallerId({ didNumber: '+441234', companyUuid: 'company-1', action: 'release' }, deps);
    score.is(`${label} policy unreadable: the release still happened`, state.writes.length, 1);
    score.is(`${label} policy unreadable: and it was recorded anyway`, state.audits.length, 1);
    score.is(`${label} policy unreadable: marked unknown, not locked`, state.audits[0].event.changes.lock, 'unknown');
    score.ok(`${label} policy unreadable: and it was reported`, state.warnings.length > 0);
  }

  /* 8. THE LIFTED HANDLER: the patched unassignDidNumber, executed. */
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} }],
      numbers: [{ did_number: '+449999', user_uuid: 'p1' }],
      locked: true,
    });
    const handler = liftUnassign(patchedDid, guard, deps);
    await handler('+441234');
    score.is(`${label} LIFTED unassign: re-pointed, not blanked`, state.writes.length ? state.writes[0].values.caller_id : null, '+449999');
    score.is(`${label} LIFTED unassign: an audit entry was recorded`, state.audits.length, 1);
    score.is(
      `${label} LIFTED unassign: named as an unassign`,
      state.audits.length ? state.audits[0].event.action : null,
      'number.unassign.locked_caller_id',
    );
  }
  {
    const { state, deps } = world({
      people: [{ uuid: 'p1', company_uuid: 'company-1', caller_id: '+441234', call_forwarding: {} }],
      numbers: [{ did_number: '+449999', user_uuid: 'p1' }],
      locked: false,
    });
    const handler = liftUnassign(patchedDid, guard, deps);
    await handler('+441234');
    score.is(
      `${label} CONTROL LIFTED unassign: still re-pointed`,
      state.writes.length ? state.writes[0].values.caller_id : null,
      '+449999',
    );
    score.is(`${label} CONTROL LIFTED unassign: and NO audit entry`, state.audits.length, 0);
  }

  return score;
};

/* ======================================================================== */

(async () => {
  const patchedDid = patchedDidController();

  const real = await runSuite(loadGuard(), 'real', patchedDid, false);

  /* THE MUTANT. One line broken: `call_forwarding.outgoing_calls` is still
     shaped correctly but the caller id never lands in it, so the SECOND home of
     display_number silently stops being written. That is precisely the defect
     C6 exists to fix, which makes it the right thing to break. Nothing else
     changes. The suite MUST notice. Its output is suppressed, because a wall of
     expected failures hides a real one. */
  const mutant = await runSuite(
    loadGuard((source) => source.replace('blob.outgoing_calls = outgoing;', 'blob.outgoing_calls = blob.outgoing_calls || {};')),
    'mutant',
    patchedDid,
    true,
  );

  let failed = real.failed;
  if (mutant.failed === 0) {
    console.error('FAIL the mutant guard survived the suite - this harness proves nothing');
    failed += 1;
  } else {
    console.log(`  the mutant guard failed ${mutant.failed} of ${mutant.passed + mutant.failed} assertions, as it must`);
  }

  console.log(`c6 governed writers: ${real.passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
})();
