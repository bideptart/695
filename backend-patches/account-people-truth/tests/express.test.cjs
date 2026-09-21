#!/usr/bin/env node
/* The three middlewares MOUNTED, and driven over a real HTTP socket.
 *
 * -----------------------------------------------------------------------------
 * THE GAP THIS CLOSES
 *
 * `tests/decisions.test.cjs` drives the pure decisions with the database stubbed
 * to throw. That is the right test for a decision and the wrong test for a
 * middleware: it says nothing about ORDER, about `req.auth` being populated by
 * the time the guard reads it, about a guard that answers instead of calling
 * `next()`, about a body surviving the JSON parser, or about the status code
 * that actually reaches a browser. The audit named exactly that:
 *
 *   "Everything about ordering, req.auth population and error propagation is
 *    untested until a deploy."
 *
 * So this file builds an app, mounts the REAL dist middlewares on it in the
 * order the patcher mounts them, starts a server on a loopback port, and sends
 * real requests. Every pair the brief names is driven both ways - the refusal
 * AND the permission - because a guard that refuses everything passes a test
 * that only checks refusals.
 *
 * -----------------------------------------------------------------------------
 * NO NEW DEPENDENCY
 *
 * `node:http` and `node:test` only. Express is used when it can be resolved
 * (the default-api repo has it), because "a real Express app" is the claim
 * worth making; when it cannot, the same middlewares are run through a
 * 12-line chain runner over the same real HTTP server. The mode is PRINTED, so
 * a reader always knows which claim this run supports. Both modes are real
 * sockets, real `req`/`res`, real ordering and real status codes.
 *
 * The models are in-memory fakes. They are NOT throwing stubs: these tests have
 * to reach the database half, which is the half decisions.test.cjs cannot.
 */

const assert = require('node:assert');
const http = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

let passed = 0;
let failed = 0;
const check = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${error.message}`);
  }
};

/* ---- the fake database --------------------------------------------------- */

const OP_GT = Symbol('gt');
const OP_IN = Symbol('in');

let DB;
const resetDb = () => {
  const hour = 3600 * 1000;
  const now = Date.now();
  DB = {
    users: [
      /* Invited, never signed in. The person every PE-4 refusal is about. */
      { uuid: 'u-invited', company_uuid: 'c-1', status: 'PENDING', role: 'AGENT',
        role_uuid: 'r-agent', custom_role_uuid: null, first_name: 'Ida', last_name: 'Vane',
        email: 'ida@example.com', updated_at: new Date(now - 10 * hour) },
      /* Signed in. The control for every one of them. */
      { uuid: 'u-active', company_uuid: 'c-1', status: 'ACTIVE', role: 'AGENT',
        role_uuid: 'r-agent', custom_role_uuid: null, first_name: 'Abe', last_name: 'Ross',
        email: 'abe@example.com', updated_at: new Date(now - 10 * hour) },
      /* A second invited person, so "the other person's link still works" has
         somebody to be about. */
      { uuid: 'u-other', company_uuid: 'c-1', status: 'PENDING', role: 'AGENT',
        role_uuid: 'r-agent', custom_role_uuid: null, first_name: 'Ola', last_name: 'Kerr',
        email: 'ola@example.com', updated_at: new Date(now - 10 * hour) },
      { uuid: 'u-admin', company_uuid: 'c-1', status: 'ACTIVE', role: 'ADMIN',
        role_uuid: 'r-admin', custom_role_uuid: null, first_name: 'Ann', last_name: 'Dey',
        email: 'ann@example.com', updated_at: new Date(now - 10 * hour) },
    ],
    invites: [
      /* Ida was invited twice - resent once - so revoke has to take back BOTH.
         A revoke that only expired the newest would leave a working link. */
      { id: 1, user_uuid: 'u-invited', accepted_at: null, expires_at: new Date(now + 40 * hour), created_at: new Date(now - 20 * hour) },
      { id: 2, user_uuid: 'u-invited', accepted_at: null, expires_at: new Date(now + 60 * hour), created_at: new Date(now - 2 * hour) },
      { id: 3, user_uuid: 'u-other', accepted_at: null, expires_at: new Date(now + 60 * hour), created_at: new Date(now - 2 * hour) },
    ],
    audit: [],
  };
};

const matches = (row, where) => {
  for (const [key, cond] of Object.entries(where || {})) {
    const value = row[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if (OP_IN in cond && !cond[OP_IN].includes(value)) return false;
      if (OP_GT in cond) {
        const a = value instanceof Date ? value.getTime() : new Date(value).getTime();
        const b = cond[OP_GT] instanceof Date ? cond[OP_GT].getTime() : new Date(cond[OP_GT]).getTime();
        if (!(a > b)) return false;
      }
      continue;
    }
    if (cond === null) {
      if (value !== null && value !== undefined) return false;
      continue;
    }
    if (value !== cond) return false;
  }
  return true;
};

const UserModel = {
  findOne: async ({ where }) => DB.users.find((u) => matches(u, where)) || null,
  findAll: async ({ where }) => DB.users.filter((u) => matches(u, where)),
};

const UserInviteModel = {
  findOne: async ({ where, order }) => {
    const rows = DB.invites.filter((i) => matches(i, where));
    if (order && order[0] && order[0][0] === 'created_at') {
      rows.sort((a, b) => b.created_at - a.created_at);
    }
    return rows[0] || null;
  },
  update: async (values, { where }) => {
    const rows = DB.invites.filter((i) => matches(i, where));
    for (const row of rows) Object.assign(row, values);
    return [rows.length];
  },
};

/* ---- load the real dist files, with working stubs ------------------------ */

const DIST = join(__dirname, '..', 'default-api', 'dist');

const loadDistFile = (relative) => {
  const path = join(DIST, relative);
  const source = readFileSync(path, 'utf8');
  const stubRequire = (name) => {
    if (name === 'sequelize') return { Op: { gt: OP_GT, in: OP_IN } };
    if (name.endsWith('/models/User')) return { default: UserModel, __esModule: true };
    if (name.endsWith('/models/UserInvite')) return { default: UserInviteModel, __esModule: true };
    if (name.endsWith('/UserInviteService')) {
      class UserInviteError extends Error {
        constructor(message, status) { super(message); this.status = status; }
      }
      return { default: { ensureTable: async () => undefined }, UserInviteError };
    }
    if (name.endsWith('/AuditLogService')) {
      return { default: { record: async (actor, event) => { DB.audit.push({ actor, event }); } }, __esModule: true };
    }
    if (name.endsWith('/CommonHelper')) {
      return { default: { getClientIp: async () => '203.0.113.9' }, __esModule: true };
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

const { PendingRoleGuard } = loadDistFile('middlewares/PendingRoleGuard.js');
const { IfUpdatedAt } = loadDistFile('middlewares/IfUpdatedAt.js');
const { revokeHandler } = loadDistFile('services/inviteRevoke.js');

/* ---- the app ------------------------------------------------------------- */

let express = null;
/* MCM_HTTP_RUNNER=1 forces the fallback even where express resolves, so the
   fallback is exercised on every machine rather than only on the one where
   express happens to be missing. An untested fallback is worse than none: it
   would silently report a pass the day it is the only path available. */
if (process.env.MCM_HTTP_RUNNER !== '1') {
  for (const candidate of [
    'express',
    process.env.MCM_EXPRESS_FROM ? require('path').join(process.env.MCM_EXPRESS_FROM, 'express') : null,
  ].filter(Boolean)) {
    try { express = require(candidate); break; } catch { /* try the next */ }
  }
}
const MODE = express ? 'real express' : 'node:http chain runner';

/* Stands in for AuthMiddleware: puts req.auth on the request exactly as the
   real one does. Mounted FIRST on every route below, because the whole point of
   this file is that the guards run after it and can read what it left. */
const fakeAuth = (uuid, company = 'c-1', role = 'ADMIN') => (req, _res, next) => {
  req.auth = { uuid, company_uuid: company, role };
  next();
};

const parseJsonBody = (req, res, next) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; }
    next();
  });
};

/* The whole fallback runner: run the chain, and if nothing answered, 404. This
   is the only thing express is doing for us that matters here. */
const runChain = (chain, req, res) => {
  let i = 0;
  const next = (err) => {
    if (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ success: false, message: String(err && err.message) }));
      return;
    }
    const fn = chain[i++];
    if (!fn) {
      res.statusCode = 404;
      res.end(JSON.stringify({ success: false, message: 'not found' }));
      return;
    }
    let out;
    try { out = fn(req, res, next); } catch (error) { next(error); return; }
    if (out && typeof out.catch === 'function') out.catch(next);
  };
  next();
};

/* Give the plain-node `res` the two methods the middlewares call. */
const dressResponse = (res) => {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); return res; };
  return res;
};

/* The PATHS matter, not just the chains. `/api/user/update/:uuid?` is the real
   route, and `targetsOf` reads the person from req.params.uuid - so a test that
   mounted it at a bare `/api/user/update` and put the uuid in the body would
   have the guard silently checking the CALLER instead of the target, and would
   report a pass for a guard that never fired. The website posts to
   `/api/user/update/${uuid}` (src/services/api/index.tsx:589 and :1437), which
   is why the param is where it is. */
const ROUTES = {
  /* The order the patcher mounts them in. */
  '/api/user/update/:uuid?': [fakeAuth('u-admin'), PendingRoleGuard, IfUpdatedAt,
    (req, res) => res.status(200).json({ success: 1, data: { message: 'saved', echo: req.body } })],
  '/api/user/assign-role-bulk-users': [fakeAuth('u-admin'), PendingRoleGuard,
    (_req, res) => res.status(200).json({ success: 1, data: { message: 'roles assigned' } })],
  '/api/invite/revoke': [fakeAuth('u-admin'), (req, res) => revokeHandler(req, res)],
  '/api/update-user-setting': [fakeAuth('u-active'), IfUpdatedAt,
    (req, res) => res.status(200).json({ success: 1, data: { message: 'setting saved', echo: req.body } })],
};

const buildServer = () => {
  if (express) {
    const app = express();
    app.use(express.json());
    for (const [path, chain] of Object.entries(ROUTES)) app.post(path, ...chain);
    app.use((_req, res) => res.status(404).json({ success: false, message: 'not found' }));
    return http.createServer(app);
  }
  return http.createServer((req, res) => {
    dressResponse(res);
    const path = req.url.split('?')[0];
    let chain = ROUTES[path];
    req.params = {};
    if (!chain) {
      /* One optional trailing param, which is all these routes use. */
      for (const pattern of Object.keys(ROUTES)) {
        const m = /^(.*)\/:([A-Za-z_]+)\?$/.exec(pattern);
        if (!m) continue;
        if (path === m[1]) { chain = ROUTES[pattern]; break; }
        if (path.startsWith(`${m[1]}/`)) {
          req.params[m[2]] = path.slice(m[1].length + 1);
          chain = ROUTES[pattern];
          break;
        }
      }
    }
    if (!chain || req.method !== 'POST') {
      res.statusCode = 404;
      res.end(JSON.stringify({ success: false, message: 'not found' }));
      return;
    }
    runChain([parseJsonBody, ...chain], req, res);
  });
};

const post = (port, path, body) =>
  new Promise((resolve, reject) => {
    const payload = JSON.stringify(body ?? {});
    const req = http.request(
      { host: '127.0.0.1', port, path, method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } },
      (res) => {
        let raw = '';
        res.on('data', (c) => { raw += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(raw); } catch { /* leave null */ }
          resolve({ status: res.statusCode, body: json, raw });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });

/* A link is "still valid" exactly as the accept path judges it: unaccepted and
   not yet expired. Same condition as UserInviteService.claim on 181. */
const linkStillValid = (userUuid) =>
  DB.invites.some((i) => i.user_uuid === userUuid && i.accepted_at === null && i.expires_at.getTime() > Date.now());

/* ---- the run ------------------------------------------------------------- */

(async () => {
  const server = buildServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  console.log(`  mounted on ${MODE}, listening on 127.0.0.1:${port}`);

  /* ---- 0 · the harness itself works ------------------------------------- */
  resetDb();
  const missing = await post(port, '/api/nothing-here', {});
  check('0.1 CONTROL an unmounted path answers 404, so a 200 below means the route ran', () => {
    assert.strictEqual(missing.status, 404);
  });
  const plain = await post(port, '/api/user/update/u-active', { first_name: 'Abe' });
  check('0.2 CONTROL an ordinary save reaches the handler', () => {
    assert.strictEqual(plain.status, 200);
    assert.strictEqual(plain.body.data.message, 'saved');
  });
  check('0.3 CONTROL the JSON body survived the parser and reached the handler', () => {
    assert.strictEqual(plain.body.data.echo.first_name, 'Abe');
  });

  /* ---- 1 · PAIR: role change while invited → 409, rename → 200 ---------- */
  resetDb();
  const roleChange = await post(port, '/api/user/update/u-invited', {
    first_name: 'Ida', last_name: 'Vane', role_uuid: 'r-supervisor',
  });
  check('1.1 changing an invited person\'s role is refused with 409', () => {
    assert.strictEqual(roleChange.status, 409);
  });
  check('1.2 and the refusal says why, in words a person can act on', () => {
    assert.match(roleChange.body.message, /not accepted their invite yet/);
    assert.match(roleChange.body.message, /take the invite back and add them again/);
  });
  check('1.3 and names who it was about', () => {
    assert.deepStrictEqual(roleChange.body.pending, [{ uuid: 'u-invited', name: 'Ida Vane' }]);
  });

  const rename = await post(port, '/api/user/update/u-invited', {
    first_name: 'Ida-May', last_name: 'Vane', role_uuid: 'r-agent',
  });
  check('1.4 THE PAIR: renaming the same invited person still works', () => {
    assert.strictEqual(rename.status, 200, `renaming an invited person was refused: ${rename.raw}`);
  });
  check('1.5 and the rename really reached the handler', () => {
    assert.strictEqual(rename.body.data.echo.first_name, 'Ida-May');
  });

  const activeRole = await post(port, '/api/user/update/u-active', {
    first_name: 'Abe', role_uuid: 'r-supervisor',
  });
  check('1.6 CONTROL the same role change on somebody who HAS signed in works', () => {
    assert.strictEqual(activeRole.status, 200);
  });

  const bulk = await post(port, '/api/user/assign-role-bulk-users', {
    users: ['u-active', 'u-invited'], role_uuid: 'r-supervisor',
  });
  check('1.7 a bulk role change carrying one invited person is refused', () => {
    assert.strictEqual(bulk.status, 409);
    assert.deepStrictEqual(bulk.body.pending.map((p) => p.uuid), ['u-invited']);
  });
  const bulkOk = await post(port, '/api/user/assign-role-bulk-users', {
    users: ['u-active', 'u-admin'], role_uuid: 'r-supervisor',
  });
  check('1.8 CONTROL the same bulk call without an invited person goes through', () => {
    assert.strictEqual(bulkOk.status, 200);
  });

  /* ---- 2 · PAIR: revoke → link invalid, other person's → still valid ---- */
  resetDb();
  check('2.0 CONTROL before revoking, both people have a working link', () => {
    assert.ok(linkStillValid('u-invited'), 'Ida has no working link to take away');
    assert.ok(linkStillValid('u-other'), 'Ola has no working link to compare with');
  });

  const revoke = await post(port, '/api/invite/revoke', { user_uuid: 'u-invited' });
  check('2.1 revoke answers 200', () => assert.strictEqual(revoke.status, 200));
  check('2.2 and says the link no longer works', () => {
    assert.match(revoke.body.data.message, /no longer works/);
  });
  check('2.3 THE DEFECT IT AVOIDS: BOTH of Ida\'s links were taken back, not just the newest', () => {
    assert.strictEqual(revoke.body.data.result.revoked, 2);
  });
  check('2.4 so Ida\'s link is no longer valid', () => {
    assert.ok(!linkStillValid('u-invited'));
  });
  check('2.5 THE PAIR: the other person\'s untouched link still works', () => {
    assert.ok(linkStillValid('u-other'), 'revoke reached somebody it was not about');
  });

  const again = await post(port, '/api/invite/revoke', { user_uuid: 'u-invited' });
  check('2.6 revoking twice is idempotent and says so honestly', () => {
    assert.strictEqual(again.status, 200);
    assert.strictEqual(again.body.data.result.revoked, 0);
    assert.match(again.body.data.message, /no live link to take back/);
  });

  const accepted = await post(port, '/api/invite/revoke', { user_uuid: 'u-active' });
  check('2.7 CONTROL somebody who already has a password cannot have an invite taken back', () => {
    assert.strictEqual(accepted.status, 409);
    assert.match(accepted.body.message, /already chosen a password|has a password already/);
  });
  const noBody = await post(port, '/api/invite/revoke', {});
  check('2.8 CONTROL a missing user_uuid is a 400, not a 500', () => {
    assert.strictEqual(noBody.status, 400);
  });
  const self = await post(port, '/api/invite/revoke', { user_uuid: 'u-admin' });
  check('2.9 CONTROL you cannot take back your own invite', () => {
    assert.strictEqual(self.status, 409);
  });

  /* The audit line, written through a real request rather than asserted on a
     pure function. PE-4-b. */
  check('2.10 the revoke was written to the audit log', () => {
    const row = DB.audit.find((a) => a.event.action === 'people.invite.revoke' && a.event.changes.invite_links_expired.to === 2);
    assert.ok(row, `no audit row: ${JSON.stringify(DB.audit.map((a) => a.event.action))}`);
    assert.strictEqual(row.event.entity_uuid, 'u-invited');
    assert.strictEqual(row.actor.actor_uuid, 'u-admin');
    assert.strictEqual(row.actor.company_uuid, 'c-1');
    assert.strictEqual(row.actor.client_ip, '203.0.113.9');
  });

  /* ---- 3 · PAIR: stale version → 409, no version → 200 ----------------- */
  resetDb();
  const noVersion = await post(port, '/api/update-user-setting', {
    key: 'notification_settings', value: { voicemail: true },
  });
  check('3.1 THE PAIR: a body with NO if_updated_at saves exactly as it does today', () => {
    assert.strictEqual(noVersion.status, 200, `an unversioned save was refused: ${noVersion.raw}`);
  });

  const stale = await post(port, '/api/update-user-setting', {
    key: 'notification_settings', value: { voicemail: true },
    if_updated_at: '2020-01-01T00:00:00.000Z',
  });
  check('3.2 a deliberately old version is refused with 409', () => {
    assert.strictEqual(stale.status, 409);
  });
  check('3.3 and the refusal hands back the current version to retry with', () => {
    assert.ok(stale.body.data.result.updated_at, 'no version came back with the 409');
    assert.strictEqual(stale.body.data.result.uuid, 'u-active');
  });
  check('3.4 and says nothing was altered', () => {
    assert.match(stale.body.message, /Nothing was altered/);
  });

  const current = DB.users.find((u) => u.uuid === 'u-active').updated_at.toISOString();
  const fresh = await post(port, '/api/update-user-setting', {
    key: 'notification_settings', value: { voicemail: false }, if_updated_at: current,
  });
  check('3.5 CONTROL the CURRENT version is accepted, so 3.2 is not "refuse everything"', () => {
    assert.strictEqual(fresh.status, 200, `a current version was refused: ${fresh.raw}`);
  });
  check('3.6 and if_updated_at was stripped before the handler saw the body', () => {
    assert.ok(!('if_updated_at' in fresh.body.data.echo),
      'if_updated_at reached the handler and would become an unknown column in an UPDATE');
  });

  const empty = await post(port, '/api/update-user-setting', {
    key: 'notification_settings', value: { voicemail: true }, if_updated_at: '',
  });
  check('3.7 an empty version is treated as none, not as a stale one', () => {
    assert.strictEqual(empty.status, 200);
  });

  /* Ordering: IfUpdatedAt sits AFTER auth and reads the person from the token.
     If it ran first it would have no req.auth and could not find a row. */
  /* No uuid in the path: this is the "editing myself" shape, so the version is
     resolved from req.auth - which only the auth middleware before it can set. */
  const onUpdate = await post(port, '/api/user/update', {
    first_name: 'Ann', role_uuid: 'r-admin',
    if_updated_at: '2020-01-01T00:00:00.000Z',
  });
  check('3.8 the same guard is live on /api/user/update too', () => {
    assert.strictEqual(onUpdate.status, 409);
  });
  check('3.9 ORDERING: it resolved the person from req.auth, which only auth could set', () => {
    assert.strictEqual(onUpdate.body.data.result.uuid, 'u-admin');
  });

  server.close();
  console.log(`account-people-truth express (${MODE}): ${passed} passed, ${failed} failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
