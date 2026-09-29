#!/usr/bin/env node
// Stage-1 re-cut for 104.131.68.96: drives the host's own compiled handlers, patched and unpatched.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Module = require('module');
const { spawnSync } = require('child_process');

const PKG = path.dirname(__dirname);
const LIVE = process.env.S1_LIVE_DIST || path.join(PKG, 'live-bytes');
const P = {
  logout: path.join(PKG, 'patch_s1_logout_gate.py'),
  d1: path.join(PKG, 'patch_s1_settings_privilege.py'),
  guard: path.join(PKG, 'patch_s1_company_settings_read_guard.py'),
};
const RB = {
  logout: path.join(PKG, 'rollback-s1-logout-gate.sh'),
  d1: path.join(PKG, 'rollback-s1-settings-privilege.sh'),
  guard: path.join(PKG, 'rollback-s1-company-settings-read-guard.sh'),
};
const USER = 'controllers/UserController.js';
const AUTH = 'controllers/AuthController.js';
const ROUTER = 'routers/TenantRouter/tenantCompanySettings.js';
const CTRL = 'controllers/Tenant/TenantCompanySettingsController.js';
const HELPER = 'helpers/settingsPrivilege.js';
const GUARD = 'middlewares/CompanySettingsReadGuard.js';
const PRE = {
  [USER]: '56b9c66779571c9c1b696daf698313b1',
  [AUTH]: '5c928afaa39be6c4b5ed08e7332c43d8',
  [ROUTER]: '505119ba506810fced05d2ba7d76fcb3',
  [CTRL]: 'ccaf353e8c6968ed7c728629b12fe40f',
  'helpers/roleGuard.js': 'c48a5f7f1438d4fe1100d6f9854d250d',
  'utils/request.js': '0230286950fcc95c340628ef7b82aedd',
};
const POST = {
  [USER]: '2c0eee66ebed8f6968eb90fdf41678b5',
  [AUTH]: 'ef681bbcf4f4c6af07d961993a4ee19e',
  [ROUTER]: 'b7d2c89734f1efc49e1991a569cb9f8a',
  [CTRL]: '8518f1de5988a45d355d1f1e7b654cc9',
  [HELPER]: '8ac25a2bd328d26375a69c4fae27267c',
};

let pass = 0;
const failures = [];
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { pass++; console.log(`  ok    ${name}`); }
  else { failures.push(name); console.log(`  FAIL  ${name}\n          got  ${JSON.stringify(got)}\n          want ${JSON.stringify(want)}`); }
};
const md5 = (p) => crypto.createHash('md5').update(fs.readFileSync(p)).digest('hex');
const scratchRoots = [];
process.on('exit', () => scratchRoots.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's1-104-131-'));
  scratchRoots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), '{"type":"commonjs"}');
  const dist = path.join(root, 'dist');
  for (const rel of Object.keys(PRE)) {
    fs.mkdirSync(path.dirname(path.join(dist, rel)), { recursive: true });
    fs.copyFileSync(path.join(LIVE, rel), path.join(dist, rel));
  }
  fs.mkdirSync(path.join(dist, 'helpers'), { recursive: true });
  fs.mkdirSync(path.join(dist, 'middlewares'), { recursive: true });
  return dist;
}
const run = (script, dist, ...args) => {
  const r = spawnSync(script.endsWith('.sh') ? 'bash' : 'python3', [script, dist, ...args],
    { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
};
const snapshot = (dist) => {
  const out = {};
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else out[path.relative(dist, p)] = md5(p);
  });
  walk(dist);
  return out;
};

// ---------------------------------------------------------------- the require shim
function permissive(name) {
  const fn = function () { return permissive(`${name}()`); };
  return new Proxy(fn, {
    get(t, prop) {
      if (prop === 'then') return undefined;
      if (prop === Symbol.toPrimitive) return () => `stub:${name}`;
      if (prop === '__esModule') return true;
      return permissive(`${name}.${String(prop)}`);
    },
    apply() { return permissive(`${name}()`); },
    construct() { return permissive(`${name}()`); },
  });
}
const tagged = (tag) => { const f = (req, res, next) => next(); f.tag = tag; return f; };

function makeWorld() {
  return { users: {}, roles: {}, userUpdates: [], logouts: [], tenantCalls: [], tenantReply: null, routes: {}, resolverThrows: false };
}

function installShim(dist, world) {
  const origLoad = Module._load;
  const REAL = ['/helpers/settingsPrivilege', '/helpers/roleGuard', '/middlewares/CompanySettingsReadGuard',
    '/controllers/Tenant/TenantCompanySettingsController', '/utils/request'];
  Module._load = function (request, parent) {
    if (!(parent && parent.filename && parent.filename.startsWith(dist))) return origLoad.apply(this, arguments);
    const bare = request.replace(/^node:/, '');
    if (Module.builtinModules.includes(bare)) return origLoad.apply(this, arguments);
    if (request.endsWith('/models/User')) {
      const model = {
        findOne: async ({ where }) => {
          const row = world.users[where.uuid];
          if (!row) return null;
          if (where.company_uuid && where.company_uuid !== row.company_uuid) return null;
          return JSON.parse(JSON.stringify(row));
        },
        update: async (payload) => { world.userUpdates.push(JSON.parse(JSON.stringify(payload))); return [1]; },
        findAll: async () => [],
      };
      return { __esModule: true, default: model };
    }
    if (request.endsWith('/models/DeviceSecurityModel')) return { __esModule: true, default: { findAll: async () => [], destroy: async () => 1 } };
    if (request.endsWith('/services/RoleResolverService')) {
      const role = (u) => world.roles[u && u.uuid] || null;
      const svc = {
        resolveCaller: async (auth) => { if (world.resolverThrows) throw new Error('resolver down'); return { uuid: auth.uuid, systemRole: role(auth), status: 'ACTIVE' }; },
        resolveIdentity: async (row) => ({ uuid: row.uuid, systemRole: role(row), status: 'ACTIVE' }),
        resolveRequestedRole: async () => ({ ok: true, role: null }),
      };
      return { __esModule: true, default: svc };
    }
    if (/\/BaseController$/.test(request)) {
      class Base {
        sendError(res, message, data, status) { res.__sent = { kind: 'error', status: status || 422, message }; return res.__sent; }
        sendSuccess(res, message, data) { res.__sent = { kind: 'success', status: 200, message, data }; return res.__sent; }
      }
      return { __esModule: true, default: Base };
    }
    if (request.endsWith('/helpers/responseHelper')) {
      return { sendSuccess: (res, message, data) => { res.__sent = { kind: 'success', status: 200, message, data }; return res.__sent; }, catchErrors: (fn) => fn };
    }
    if (request.endsWith('/services/TenantApiService')) {
      class TenantApiError extends Error {}
      return { TenantApiError, TenantApiService: { callTenantApi: async (db, endpoint, method, body) => { world.tenantCalls.push({ endpoint, body }); return { data: world.tenantReply(endpoint, body) }; } } };
    }
    if (request === 'express') {
      const router = { post: (p, ...handlers) => { world.routes[p] = handlers; } };
      return { __esModule: true, default: { Router: () => router } };
    }
    if (request.endsWith('/middlewares/AuthMiddleware')) return { __esModule: true, default: tagged('auth') };
    if (request.endsWith('/middlewares/PermissionGuard')) return { RequirePermission: (k) => tagged(`perm:${k}`) };
    if (request.endsWith('/middlewares/CompanySettingsSectionGuard')) return { RequireCompanySectionPermission: () => tagged('section') };
    if (REAL.some((s) => request.endsWith(s))) return origLoad.apply(this, arguments);
    return permissive(request);
  };
  return () => { Module._load = origLoad; };
}

function fresh(dist, world, rel) {
  const restore = installShim(dist, world);
  Object.keys(require.cache).filter((k) => k.startsWith(dist)).forEach((k) => delete require.cache[k]);
  const mod = require(path.join(dist, rel));
  return { mod, restore };
}
const fakeRes = () => { const r = { __sent: null }; r.status = (c) => { r.__status = c; return r; }; r.json = (b) => { r.__sent = { status: r.__status || 200, body: b }; return r; }; return r; };
const storedSettings = (world) => {
  const w = world.userUpdates.find((p) => Object.prototype.hasOwnProperty.call(p, 'settings'));
  if (!w) return null;
  return typeof w.settings === 'string' ? JSON.parse(w.settings) : w.settings;
};

// ---------------------------------------------------------------- drivers
const CO = 'co-a', CO2 = 'co-b';
const AGENT = 'aaaaaaaa-0000-0000-0000-000000000001', COLLEAGUE = 'aaaaaaaa-0000-0000-0000-000000000002';
const ADMIN = 'aaaaaaaa-0000-0000-0000-000000000003', MANAGER = 'aaaaaaaa-0000-0000-0000-000000000004';
const OUTSIDER = 'bbbbbbbb-0000-0000-0000-000000000001';
const GRANTED = { level: 'location', location_uuids: ['loc-1'], group_uuids: [], granted_by: 'owner-1', granted_at: '2026-09-21T00:00:00.000Z' };

function people(world, stored) {
  world.users = {
    [AGENT]: { uuid: AGENT, company_uuid: CO, role: 'AGENT', settings: stored, notification_settings: {} },
    [COLLEAGUE]: { uuid: COLLEAGUE, company_uuid: CO, role: 'AGENT', settings: {} },
    [ADMIN]: { uuid: ADMIN, company_uuid: CO, role: 'ADMIN', settings: {} },
    [MANAGER]: { uuid: MANAGER, company_uuid: CO, role: 'MANAGER', settings: {} },
    [OUTSIDER]: { uuid: OUTSIDER, company_uuid: CO2, role: 'AGENT', settings: {} },
  };
  world.roles = { [AGENT]: 'AGENT', [COLLEAGUE]: 'AGENT', [ADMIN]: 'ADMIN', [MANAGER]: 'MANAGER', [OUTSIDER]: 'AGENT' };
}

async function userUpdate(dist, { stored, body }) {
  const world = makeWorld(); people(world, stored);
  const { mod, restore } = fresh(dist, world, USER);
  try {
    const req = { params: { uuid: AGENT }, auth: { uuid: AGENT, company_uuid: CO, role: 'AGENT' }, body, header: () => undefined };
    await new mod.default().update(req, fakeRes());
  } catch (e) { if (process.env.S1_DEBUG) console.error(e); } finally { restore(); }
  return storedSettings(world);
}

async function updateUserSetting(dist, { stored, value }) {
  const world = makeWorld(); people(world, stored);
  const { mod, restore } = fresh(dist, world, AUTH);
  const res = fakeRes();
  try {
    await new mod.default().updateUserSetting({ auth: { uuid: AGENT, company_uuid: CO, role: 'AGENT' }, body: { key: 'settings', value } }, res);
  } catch (e) { if (process.env.S1_DEBUG) console.error(e); } finally { restore(); }
  return { saved: storedSettings(world), sent: res.__sent };
}

async function logout(dist, { caller, body, resolverThrows = false }) {
  const world = makeWorld(); people(world, {}); world.resolverThrows = resolverThrows;
  const { mod, restore } = fresh(dist, world, AUTH);
  mod.default.logOutUser = async (payload) => { world.logouts.push(payload.user_uuid); return { message: 'Logged out' }; };
  const res = fakeRes();
  try {
    const u = world.users[caller];
    await new mod.default().logout({ body, auth: { uuid: caller, company_uuid: u.company_uuid, role: u.role }, headers: {} }, res);
  } catch (e) { if (process.env.S1_DEBUG) console.error(e); } finally { restore(); }
  return { status: res.__sent && res.__sent.status, logouts: world.logouts };
}

const SECRET = {
  idle_timeout: { enabled: true, seconds: 900 },
  provisioning: { scim: { enabled: true, token_hash: 'zz-secret-token-hash' } },
  allowed_domains: ['example.test'],
  ip_allowlist: { entries: ['203.0.113.7'] },
};
function tenantReply(endpoint) {
  if (endpoint.endsWith('/list')) return { success: true, data: { message: 'Success', result: { sections: {
    company_security: { section: 'company_security', settings: JSON.parse(JSON.stringify(SECRET)), version: 4, updated_by: 'u-1', updated_by_name: 'Jo Admin' },
    break_reasons: { section: 'break_reasons', settings: { reasons: ['Lunch'] }, version: 2, updated_by_name: 'Jo Admin' },
  } } } };
  if (endpoint.endsWith('/policy')) return { success: true, data: { message: 'Success', result: { settings: { company_security: JSON.parse(JSON.stringify(SECRET)), duty_policy: { mode: 'x' } } } } };
  return { success: true, data: { message: 'Success', result: { section: 'x', settings: {} } } };
}

async function settingsCall(dist, { caller, method }) {
  const world = makeWorld(); people(world, {}); world.tenantReply = tenantReply;
  const { mod, restore } = fresh(dist, world, CTRL);
  const res = fakeRes();
  try {
    const u = world.users[caller];
    await new mod.default()[method]({ auth: { uuid: caller, company_uuid: u.company_uuid, role: u.role, db_name: 'mcm_test' }, body: {} }, res);
  } finally { restore(); }
  return res.__sent && res.__sent.body;
}

async function routeCall(dist, { caller, route, section }) {
  const world = makeWorld(); people(world, {}); world.tenantReply = tenantReply;
  const { restore } = fresh(dist, world, ROUTER);
  const res = fakeRes();
  const handlers = world.routes[`/user/company-settings/${route}`];
  try {
    const u = world.users[caller];
    const req = { auth: { uuid: caller, company_uuid: u.company_uuid, role: u.role, db_name: 'mcm_test' }, body: { section } };
    for (const h of handlers) {
      let advanced = false;
      await h(req, res, () => { advanced = true; });
      if (!advanced) break;
    }
  } finally { restore(); }
  return { count: handlers.length, status: res.__sent && res.__sent.status, reachedTenant: world.tenantCalls.length > 0 };
}

// ---------------------------------------------------------------- the run
(async () => {
  console.log('\n== 0. the inputs are the bytes read on 104.131.68.96 at 13:15:52Z ==');
  for (const [rel, want] of Object.entries(PRE)) check(`input md5 ${rel}`, md5(path.join(LIVE, rel)), want);

  const bare = tree();
  console.log('\n== 1. the holes are real on these bytes (unpatched controls; the attack assertions below can fail) ==');
  let s = await userUpdate(bare, { stored: { ringtone: 'old' }, body: { settings: { admin_scope: { level: 'company' }, ringtone: 'new' } } });
  check('UNPATCHED /user/update: an agent CAN write admin_scope into their own settings', s && s.admin_scope, { level: 'company' });
  let u = await updateUserSetting(bare, { stored: { ringtone: 'old' }, value: { admin_scope: { level: 'company' }, is_admin: true } });
  check('UNPATCHED /update-user-setting: an agent CAN write admin_scope and is_admin', [u.saved && u.saved.admin_scope, u.saved && u.saved.is_admin], [{ level: 'company' }, true]);
  let l = await logout(bare, { caller: AGENT, body: { type: 'all', user_uuid: COLLEAGUE } });
  check("UNPATCHED /logout: an agent CAN end a colleague's sessions", l.logouts, [COLLEAGUE]);
  let body = await settingsCall(bare, { caller: AGENT, method: 'list' });
  check('UNPATCHED list: an agent CAN read the sign-in token hash', body.data.result.sections.company_security.settings.provisioning.scim.token_hash, 'zz-secret-token-hash');
  let r = await routeCall(bare, { caller: AGENT, route: 'get', section: 'company_security' });
  check('UNPATCHED get company_security: an agent reaches tenant-api', r.reachedTenant, true);

  console.log('\n== 2. dry run is the default: no flag writes nothing ==');
  const before = snapshot(bare);
  for (const k of ['logout', 'd1', 'guard']) check(`${k}: dry run exits 0`, run(P[k], bare).status, 0);
  check('dry runs changed no byte and added no file', snapshot(bare), before);

  console.log('\n== 3. apply in order: logout gate, then D-1, then the read guard ==');
  const dist = tree();
  for (const k of ['logout', 'd1', 'guard']) {
    const res = run(P[k], dist, '--apply');
    check(`${k}: --apply exits 0`, res.status, 0);
  }
  for (const [rel, want] of Object.entries(POST)) check(`output md5 ${rel}`, md5(path.join(dist, rel)), want);
  check('guard middleware installed and carries its marker', fs.readFileSync(path.join(dist, GUARD), 'utf8').includes('MCM_COMPANY_SETTINGS_READ_GUARD_V1'), true);
  for (const rel of [USER, AUTH, ROUTER, CTRL, HELPER, GUARD]) {
    const c = spawnSync('node', ['--check', path.join(dist, rel)], { encoding: 'utf8' });
    check(`node --check ${rel}`, c.status, 0);
  }
  const applied = snapshot(dist);
  for (const k of ['logout', 'd1', 'guard']) check(`${k}: a second --apply says ALREADY APPLIED`, /ALREADY APPLIED/.test(run(P[k], dist, '--apply').out), true);
  check('the second run changed nothing', snapshot(dist), applied);

  console.log('\n== 4. D-1: attack refused, allowed writes still save ==');
  s = await userUpdate(dist, { stored: { ringtone: 'old' }, body: { settings: { admin_scope: { level: 'company' }, ringtone: 'new' } } });
  check('ATTACK /user/update: admin_scope did NOT reach the stored record', s && s.admin_scope, undefined);
  check('CONTROL same request: the ringtone DID save', s && s.ringtone, 'new');
  s = await userUpdate(dist, { stored: { admin_scope: GRANTED, ringtone: 'old' }, body: { settings: JSON.stringify({ admin_scope: { level: 'company' }, ringtone: 'new' }) } });
  check('ATTACK (string body): a scope granted by an owner is kept, not widened', s && s.admin_scope, GRANTED);
  check('CONTROL (string body): the ringtone saved', s && s.ringtone, 'new');
  u = await updateUserSetting(dist, { stored: { scim_external_id: 'idp-1', ringtone: 'old' }, value: { admin_scope: { level: 'company' }, role: { label: 'ADMIN', value: 'x' }, is_admin: true, is_account_owner: true, admin_office_ids: 'ALL', scim_external_id: 'hijack', ringtone: 'new' } });
  check('ATTACK /update-user-setting: admin_scope, role, is_admin, is_account_owner, admin_office_ids all stripped',
    ['admin_scope', 'role', 'is_admin', 'is_account_owner', 'admin_office_ids'].map((k) => u.saved && u.saved[k]), [undefined, undefined, undefined, undefined, undefined]);
  check('ATTACK /update-user-setting: scim_external_id stays at the stored value', u.saved && u.saved.scim_external_id, 'idp-1');
  check('ATTACK /update-user-setting: the request still answers success', u.sent && u.sent.kind, 'success');
  u = await updateUserSetting(dist, { stored: { ringtone: 'old' }, value: { ringtone: 'new', away: true, international_calling: { value: true } } });
  check('CONTROL an ordinary settings write saves exactly what was sent', u.saved, { ringtone: 'new', away: true, international_calling: { value: true } });

  console.log('\n== 5. logout gate: only yourself, or an owner inside their own company ==');
  l = await logout(dist, { caller: AGENT, body: { type: 'all', user_uuid: COLLEAGUE } });
  check("ATTACK agent -> colleague: 403 and nobody signed out", [l.status, l.logouts], [403, []]);
  l = await logout(dist, { caller: MANAGER, body: { type: 'all', user_uuid: COLLEAGUE } });
  check("ATTACK manager -> colleague: 403 and nobody signed out", [l.status, l.logouts], [403, []]);
  l = await logout(dist, { caller: ADMIN, body: { type: 'all', user_uuid: OUTSIDER } });
  check('ATTACK owner -> another company: 403 and nobody signed out', [l.status, l.logouts], [403, []]);
  l = await logout(dist, { caller: ADMIN, body: { type: 'all', user_uuid: COLLEAGUE }, resolverThrows: true });
  check('ATTACK role cannot be resolved: 403 (fail closed)', [l.status, l.logouts], [403, []]);
  l = await logout(dist, { caller: ADMIN, body: { type: 'all', user_uuid: COLLEAGUE } });
  check("CONTROL owner -> colleague in own company: 200 and the colleague is signed out", [l.status, l.logouts], [200, [COLLEAGUE]]);
  l = await logout(dist, { caller: AGENT, body: { type: 'except_himself', user_uuid: AGENT } });
  check('CONTROL agent signs out their own other devices: 200', [l.status, l.logouts], [200, [AGENT]]);
  l = await logout(dist, { caller: AGENT, body: { type: 'all' } });
  check('CONTROL agent signs out with no uuid (themselves): 200', [l.status, l.logouts], [200, [AGENT]]);

  console.log('\n== 6. read guard: secrets hidden from non-admins, every other screen unchanged ==');
  body = await settingsCall(dist, { caller: AGENT, method: 'list' });
  const sec = body.data.result.sections.company_security;
  check('ATTACK agent list: company_security keeps only idle_timeout', Object.keys(sec.settings), ['idle_timeout']);
  check('ATTACK agent list: who last changed it is dropped', [sec.updated_by, sec.updated_by_name], [undefined, undefined]);
  check('CONTROL agent list: idle_timeout still readable (every page needs it)', sec.settings.idle_timeout, SECRET.idle_timeout);
  check('CONTROL agent list: break_reasons untouched', body.data.result.sections.break_reasons.settings, { reasons: ['Lunch'] });
  body = await settingsCall(dist, { caller: ADMIN, method: 'list' });
  check('CONTROL owner list: the full security section', body.data.result.sections.company_security.settings, SECRET);
  body = await settingsCall(dist, { caller: MANAGER, method: 'list' });
  check('CONTROL manager list (an admin role): the full security section', body.data.result.sections.company_security.settings, SECRET);
  body = await settingsCall(dist, { caller: AGENT, method: 'policy' });
  check('ATTACK agent policy: company_security reduced to idle_timeout', body.data.result.settings.company_security, { idle_timeout: SECRET.idle_timeout });
  check('CONTROL agent policy: duty_policy untouched', body.data.result.settings.duty_policy, { mode: 'x' });
  body = await settingsCall(dist, { caller: ADMIN, method: 'policy' });
  check('CONTROL owner policy: full', body.data.result.settings.company_security, SECRET);
  for (const route of ['get', 'history', 'save']) {
    r = await routeCall(dist, { caller: AGENT, route, section: 'company_security' });
    check(`ATTACK agent ${route} company_security: 403 before tenant-api`, [r.status, r.reachedTenant], [403, false]);
    r = await routeCall(dist, { caller: ADMIN, route, section: 'company_security' });
    check(`CONTROL owner ${route} company_security: reaches tenant-api`, r.reachedTenant, true);
  }
  r = await routeCall(dist, { caller: AGENT, route: 'get', section: 'break_reasons' });
  check('CONTROL agent get break_reasons: reaches tenant-api', r.reachedTenant, true);
  for (const route of ['list', 'policy']) {
    r = await routeCall(dist, { caller: AGENT, route });
    check(`CONTROL ${route} is not gated (2 handlers, reaches tenant-api)`, [r.count, r.reachedTenant], [2, true]);
  }

  console.log('\n== 7. refusals: wrong order, foreign bytes, CA-Q13 ==');
  const ord = tree();
  check('D-1 alone on the unpatched tree: applies', run(P.d1, ord, '--apply').status, 0);
  const ordSnap = snapshot(ord);
  const late = run(P.logout, ord, '--apply');
  check('logout gate AFTER D-1: REFUSED exit 3', late.status, 3);
  check('... and says ORDERING', /ORDERING/.test(late.out), true);
  check('... and wrote nothing', snapshot(ord), ordSnap);
  check('D-1 rollback returns that tree to the read', run(RB.d1, ord, '--apply').status, 0);
  check('... AuthController back to the read', md5(path.join(ord, AUTH)), PRE[AUTH]);

  const foreign = tree();
  fs.appendFileSync(path.join(foreign, USER), '\n// one byte that is not the read\n');
  const fSnap = snapshot(foreign);
  const fr = run(P.d1, foreign, '--apply');
  check('a foreign UserController: REFUSED exit 3', fr.status, 3);
  check('... names the md5 it found', /md5 is [0-9a-f]{32}; this patcher accepts/.test(fr.out), true);
  check('... wrote nothing, installed nothing', snapshot(foreign), fSnap);

  const q = tree();
  for (const k of ['logout', 'd1']) run(P[k], q, '--apply');
  const lr = run(RB.logout, q, '--apply');
  check('rolling back the logout gate while D-1 is still on: REFUSED exit 3', lr.status, 3);
  check('... and names D-1 as the step to roll back first', /MCM_SETTINGS_PRIVILEGE_V1/.test(lr.out), true);
  fs.appendFileSync(path.join(q, USER), '\n// someone else edited this after --apply\n');
  const qSnap = snapshot(q);
  const cq = run(RB.d1, q, '--apply');
  check('CA-Q13: a live file changed after --apply: rollback REFUSED exit 3', cq.status, 3);
  check('... and it says so', /Something\s+changed it after --apply/.test(cq.out), true);
  check('... and wrote nothing (not even the other, unchanged file)', snapshot(q), qSnap);
  const live = md5(path.join(q, USER));
  check('CA-Q13 CONTROL: naming that exact md5 with --accept-md5 lets the rollback proceed', run(RB.d1, q, '--apply', '--accept-md5', live).status, 0);

  console.log('\n== 8. rollback in reverse order returns byte-identical files ==');
  const rep = run(RB.guard, dist);
  check('rollback report-only exits 0', rep.status, 0);
  check('report-only wrote nothing', snapshot(dist), applied);
  for (const k of ['guard', 'd1', 'logout']) check(`${k}: rollback --apply exits 0`, run(RB[k], dist, '--apply').status, 0);
  for (const [rel, want] of Object.entries(PRE)) check(`back to the read: ${rel}`, md5(path.join(dist, rel)), want);
  check('helper removed', fs.existsSync(path.join(dist, HELPER)), false);
  check('guard middleware removed', fs.existsSync(path.join(dist, GUARD)), false);
  check('a second rollback has nothing to do', /NOTHING TO ROLL BACK/.test(run(RB.d1, dist, '--apply').out), true);
  s = await userUpdate(dist, { stored: { ringtone: 'old' }, body: { settings: { admin_scope: { level: 'company' } } } });
  check('after rollback the unpatched behaviour is back (the harness still sees the hole)', s && s.admin_scope, { level: 'company' });

  console.log(`\n${pass} checks passed, ${failures.length} failed`);
  if (failures.length) { failures.forEach((f) => console.log(`  - ${f}`)); process.exit(1); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(2); });
