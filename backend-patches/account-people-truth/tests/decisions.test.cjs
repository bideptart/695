/* The three server decisions in this package, driven without a database.
 *
 * `decideRevoke`, `wouldChangeRole`, `targetsOf` and `sameVersion` were pulled
 * out of their middlewares precisely so this file could exist: every branch
 * that decides whether a request is refused is pure, and a decision nobody can
 * test without MySQL is a decision nobody tests.
 *
 * What this does NOT prove, said plainly: the database reads around these are
 * untested, the middlewares have never been mounted on a running Express, and
 * nothing here has met 104.194.8.181. This is the logic, and the logic only.
 *
 * Every section carries its PAIR — the refusal and the permission — because a
 * guard that refuses everything passes a refusal test perfectly.
 */

/* The three files require `sequelize` and the API's own models, neither of
   which exists in this repository — they exist on the box these files are
   copied to. So each is loaded with a `require` that answers those four names
   with stubs and nothing else.
 *
 * The stubs are deliberately inert: a model whose `findOne` throws, so a test
 * that accidentally reached the database half of a middleware would fail
 * loudly rather than pass against a fake. Only the pure decisions are
 * exercised, and that is the claim this file makes. */
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const throwingModel = new Proxy({}, {
  get: (_t, prop) => {
    if (prop === 'default') return throwingModel;
    return () => { throw new Error(`this test must not reach the database (${String(prop)})`); };
  },
});

/* Everything the audit recorder was handed, so its SHAPE can be asserted
   without a database. PE-4-b: a typo in an action name or an entity is
   invisible until somebody reads the log a year later. */
const AUDIT_CALLS = [];

const loadDistFile = (relative) => {
  const path = join(__dirname, '..', 'default-api', 'dist', relative);
  const source = readFileSync(path, 'utf8');
  const stubRequire = (name) => {
    if (name === 'sequelize') return { Op: { gt: Symbol('gt'), in: Symbol('in') } };
    if (name.endsWith('/models/User') || name.endsWith('/models/UserInvite')) return throwingModel;
    if (name.endsWith('/UserInviteService')) {
      class UserInviteError extends Error {
        constructor(message, status) { super(message); this.status = status; }
      }
      return { default: { ensureTable: () => { throw new Error('no database here'); } }, UserInviteError };
    }
    if (name.endsWith('/AuditLogService')) {
      return { default: { record: (actor, event) => { AUDIT_CALLS.push({ actor, event }); return Promise.resolve(); } } };
    }
    if (name.endsWith('/CommonHelper')) {
      return { default: { getClientIp: () => Promise.resolve('203.0.113.9') } };
    }
    throw new Error(`unexpected require in ${relative}: ${name}`);
  };
  const module = { exports: {} };
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', '__filename', '__dirname', source)(
    module.exports, stubRequire, module, path, join(path, '..'),
  );
  return module.exports;
};

const { decideRevoke, auditEventFor } = loadDistFile('services/inviteRevoke.js');
const { wouldChangeRole, targetsOf, REFUSAL } = loadDistFile('middlewares/PendingRoleGuard.js');
const { sameVersion, versionSent, STALE_MESSAGE } = loadDistFile('middlewares/IfUpdatedAt.js');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

/* ---- Revoke -------------------------------------------------------------- */

{
  const pending = { uuid: 'u1', status: 'PENDING', email: 'a@b.c' };
  const active = { uuid: 'u2', status: 'ACTIVE', email: 'd@e.f' };
  const openInvite = { accepted_at: null, expires_at: '2026-09-30T00:00:00Z' };
  const acceptedInvite = { accepted_at: '2026-09-10T00:00:00Z' };

  /* THE PAIR: an unaccepted invite may be taken back; an accepted one may not. */
  is('R.1 an open invite on a pending person is revocable', decideRevoke(pending, openInvite).ok, true);
  is('R.2 an accepted invite is not', decideRevoke(pending, acceptedInvite).ok, false);
  is('R.3 and says so with 409', decideRevoke(pending, acceptedInvite).status, 409);
  ok('R.4 in words that name the alternative', decideRevoke(pending, acceptedInvite).message.includes('Suspend or remove'));

  /* An ACTIVE person with an open invite row IS revocable: that is precisely
     the population scripts/report-invited-but-active.cjs found 2 of on 181 —
     rows created before the invite flow wrote PENDING. Refusing them would
     leave the only people who need this without it. */
  is('R.5 an ACTIVE person with an open invite is still revocable', decideRevoke(active, openInvite).ok, true);

  /* An ACTIVE person with no invite has a password by some other route. */
  is('R.6 an active person with no invite has nothing to take back', decideRevoke(active, null).ok, false);
  is('R.7 with 409, not 404 — they exist, there is just nothing to do', decideRevoke(active, null).status, 409);

  /* A PENDING person with no invite row: the invite was sent before the table
     existed, or the row was pruned. They still cannot sign in, so letting the
     revoke through is harmless and the alternative is a dead-end row. */
  is('R.8 a pending person with no invite row is revocable', decideRevoke(pending, null).ok, true);

  is('R.9 nobody is a 404', decideRevoke(null, null).status, 404);
  is('R.10 CONTROL and not every answer is a refusal', decideRevoke(pending, openInvite).ok, true);
}

/* ---- No role change while invited ---------------------------------------- */

{
  const person = { uuid: 'p1', status: 'PENDING', role: 'AGENT', role_uuid: 'r-agent', custom_role_uuid: null };

  /* THE PAIR the brief asks for: a body that changes the role is refused, and a
     body that does not is allowed straight through. */
  is('P.1 a different role_uuid is a role change', wouldChangeRole({ role_uuid: 'r-manager' }, person), true);
  is('P.2 the SAME role_uuid is not', wouldChangeRole({ role_uuid: 'r-agent' }, person), false);

  /* This is the row that keeps an invited person editable. /api/user/update has
     no partial mode, so a rename posts the whole record including the role. */
  is('P.3 a rename that carries the unchanged role is not a role change', wouldChangeRole({ first_name: 'New', role_uuid: 'r-agent' }, person), false);
  is('P.4 a body with no role at all is not a role change', wouldChangeRole({ first_name: 'New' }, person), false);
  is('P.5 an empty role is not a role change', wouldChangeRole({ role_uuid: '' }, person), false);
  is('P.6 a null role is not a role change', wouldChangeRole({ role_uuid: null }, person), false);

  /* The third door. `settings.role.label` is read by the update handler and was
     once copied straight into users.role. */
  is('P.7 settings.role.label is watched too', wouldChangeRole({ settings: { role: { label: 'ADMIN' } } }, person), true);
  is('P.8 and the same label is not a change', wouldChangeRole({ settings: { role: { label: 'AGENT' } } }, person), false);
  is('P.9 case does not make it a change', wouldChangeRole({ settings: { role: { label: 'agent' } } }, person), false);

  /* A custom role held, a custom role sent. */
  const custom = { uuid: 'p2', status: 'PENDING', role: 'AGENT', role_uuid: 'r-agent', custom_role_uuid: 'c-1' };
  is('P.10 a custom role held is what is compared against', wouldChangeRole({ custom_role_uuid: 'c-1' }, custom), false);
  is('P.11 and a different one is a change', wouldChangeRole({ custom_role_uuid: 'c-2' }, custom), true);

  /* Who the request acts on. */
  is('P.12 the path uuid is the target', targetsOf({ params: { uuid: 'x' }, body: {}, auth: { uuid: 'me' } }), ['x']);
  is('P.13 no path uuid means myself', targetsOf({ params: {}, body: {}, auth: { uuid: 'me' } }), ['me']);
  is('P.14 the bulk list is every uuid in it', targetsOf({ params: {}, body: { users: ['a', 'b'] }, auth: { uuid: 'me' } }), ['a', 'b']);
  is('P.15 objects in the bulk list are read too', targetsOf({ params: {}, body: { users: [{ uuid: 'a' }] }, auth: { uuid: 'me' } }), ['a']);
  is('P.16 blanks in the bulk list are dropped', targetsOf({ params: {}, body: { users: ['a', '', null] }, auth: { uuid: 'me' } }), ['a']);

  ok('P.17 the refusal says what to do instead', REFUSAL.includes('signed in once'));
  ok('P.18 and offers the other way out', REFUSAL.includes('take the invite back'));

  /* CONTROL: the frontend and the server must refuse for the same reason in
     the same words, or an administrator gets two different explanations for
     one rule. The frontend's copy is src/lib/people-screen.ts. */
  const frontend = readFileSync(join(__dirname, '..', '..', '..', 'src', 'lib', 'people-screen.ts'), 'utf8');
  ok('P.19 CONTROL the frontend file was really read', frontend.includes('ROLE_CHANGE_WHILE_INVITED_REASON'));
  ok('P.20 the two refusals open with the same sentence', frontend.includes('This person has not accepted their invite yet, so their role cannot be changed.'));
  ok('P.21 and so does the server\'s', REFUSAL.startsWith('This person has not accepted their invite yet, so their role cannot be changed.'));
}

/* ---- The optional version ------------------------------------------------ */

{
  /* THE BACKWARD-COMPATIBILITY PROMISE, tested rather than asserted in a
     README: a body with no version is not checked at all. */
  is('V.1 no version sent means no check', versionSent({ key: 'settings', value: {} }), null);
  is('V.2 an empty version is no version', versionSent({ if_updated_at: '   ' }), null);
  is('V.3 a null version is no version', versionSent({ if_updated_at: null }), null);
  is('V.4 CONTROL a real version is read', versionSent({ if_updated_at: '2026-09-21T09:00:00Z' }), '2026-09-21T09:00:00Z');

  /* THE PAIR: the version it was read at passes; an older one does not. */
  const stored = new Date('2026-09-21T09:00:05Z');
  is('V.5 the version the row holds passes', sameVersion('2026-09-21T09:00:05Z', stored), true);
  is('V.6 an older version does not', sameVersion('2026-09-21T09:00:00Z', stored), false);
  is('V.7 a newer one does not either — that is not a version we gave out', sameVersion('2026-09-21T09:00:09Z', stored), false);

  /* Shapes the driver and the browser really produce. */
  is('V.8 milliseconds the driver added are not a difference', sameVersion('2026-09-21T09:00:05.000Z', stored), true);
  is('V.9 a MySQL-shaped string compares equal', sameVersion(String(stored), stored), true);
  is('V.10 a Date on the stored side is handled', sameVersion(stored.toISOString(), stored), true);

  /* "Cannot tell" ALLOWS. A check that refuses when it is confused makes
     saving impossible for a reason nobody can see. */
  is('V.11 nonsense from the caller allows the save', sameVersion('not a date', stored), true);
  is('V.12 nonsense in the column allows the save', sameVersion('2026-09-21T09:00:05Z', 'not a date'), true);
  is('V.13 no version at all allows the save', sameVersion(null, stored), true);

  ok('V.14 the refusal tells the person nothing was altered', STALE_MESSAGE.includes('Nothing was altered'));
  ok('V.15 and that the current version comes back with it', STALE_MESSAGE.includes('current version is included'));
}

/* ---- A · The audit line for a revoke (PE-4-b) ---------------------------- *
 *
 * Revoking takes somebody's access away before they ever had it, which is
 * exactly the kind of thing an administrator is asked about later. The event is
 * built by a pure function so its shape can be checked here rather than being
 * discovered wrong when somebody reads the log.
 */
{
  const took = auditEventFor({ uuid: 'p-1', email: 'sam@example.com', revoked: 2 });
  is('A.1 the action sits in the people family, beside people.restore', took.action, 'people.invite.revoke');
  is('A.2 the entity is the person', took.entity_type, 'person');
  is('A.3 and it is their uuid, not their e-mail', took.entity_uuid, 'p-1');
  ok('A.4 the summary says what happened in plain words', took.summary.includes('Took back the invite for sam@example.com'));
  is('A.5 and how many links stopped working', took.changes.invite_links_expired.to, 2);

  /* A revoke that found nothing is still worth a line: "I tried" and "it was
     already gone" are different facts from "it never happened". */
  const nothing = auditEventFor({ uuid: 'p-2', email: 'kim@example.com', revoked: 0 });
  is('A.6 a no-op revoke is still recorded', nothing.action, 'people.invite.revoke');
  ok('A.7 and says there was no live link', nothing.summary.includes('there was no live link'));
  is('A.8 with a count of zero rather than a missing count', nothing.changes.invite_links_expired.to, 0);

  /* CONTROL: the two summaries must actually differ, or A.7 is passed by a
     constant string. */
  ok('A.9 CONTROL the two outcomes read differently', took.summary !== nothing.summary);
  /* CONTROL: the action name is one a log reader can filter on. */
  ok('A.10 CONTROL the action is prefixed people. so the audit filter finds it', took.action.startsWith('people.'));
}

console.log(`account-people-truth backend decisions: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
