#!/usr/bin/env node
// Auditor's adversarial harness: real express + json/urlencoded parsers + real joi validators, host bytes patched vs bare.
'use strict';
const path = require('path');
const Module = require('module');
const http = require('http');

const HERE = process.env.ADV_DIR || __dirname;
const NM = process.env.ADV_NODE_MODULES || '/home/ucaas/wt-platform-api-pa8-ops/node_modules';
const express = require(path.join(NM, 'express'));
const Joi = require(path.join(NM, 'joi'));
const TENANT = path.join(HERE, 'tenant', 'dist');

let pass = 0, gap = 0, fail = 0;
const results = [];
function expect(kind, name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  const tag = ok ? (kind === 'GAP' ? 'GAP ' : 'ok  ') : 'FAIL';
  if (ok && kind === 'GAP') gap++; else if (ok) pass++; else fail++;
  results.push({ tag, name });
  console.log(`  ${tag}  ${name}${ok ? '' : `\n          got  ${JSON.stringify(got)}\n          want ${JSON.stringify(want)}`}`);
}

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
const passThrough = () => (req, res, next) => next();
const authStub = (req, res, next) => { const u = W.users[req.headers['x-test-user']]; if (!u) return res.status(401).json({ m: 'no auth' }); req.auth = { uuid: u.uuid, company_uuid: u.company_uuid, role: u.role, db_name: 'mcm_t', first_name: 'T', last_name: 'U' }; next(); };

// ---- world: a MySQL-like users table (utf8mb4_general_ci: case-insensitive, trailing spaces ignored)
const ci = (v) => String(v === undefined || v === null ? '' : v).replace(/ +$/, '').toLowerCase();
function makeWorld() {
  return { users: {}, roles: {}, updates: [], deviceWhere: [], tenantCalls: [], resolverThrows: false, tenantRows: {}, tenantShape: 'real' };
}
let W = makeWorld();

function userModel() {
  const find = (where) => Object.values(W.users).find((u) => ci(u.uuid) === ci(where.uuid) && (!where.company_uuid || ci(u.company_uuid) === ci(where.company_uuid)));
  const rowOf = (u) => {
    const stored = u.settings_raw;
    let settings = stored;
    try { settings = stored && typeof stored === 'string' ? JSON.parse(stored) : stored; } catch (e) { settings = stored; }
    return { ...JSON.parse(JSON.stringify({ ...u, settings_raw: undefined })), settings };
  };
  return {
    findOne: async ({ where }) => { const u = find(where); return u ? rowOf(u) : null; },
    update: async (payload, { where }) => {
      const u = find(where);
      W.updates.push({ where, payload });
      if (u && Object.prototype.hasOwnProperty.call(payload, 'settings')) {
        const v = payload.settings;
        u.settings_raw = typeof v === 'string' ? v : JSON.stringify(v); // Sequelize JSON column: JSON.stringify drops prototype properties
      }
      return [u ? 1 : 0];
    },
    findAll: async () => [],
    count: async () => 0,
    destroy: async () => 0,
  };
}

function tenantApiStub() {
  class TenantApiError extends Error { constructor(m, s) { super(m); this.statusCode = s; } }
  return {
    TenantApiError,
    TenantApiService: {
      callTenantApi: async (db, endpoint, method, body, auth) => {
        W.tenantCalls.push({ endpoint, body });
        const Ctl = require(path.join(TENANT, 'controllers', 'CompanySettingsController.js')).CompanySettingsController;
        const ctl = new Ctl();
        if (process.env.DBG) { const f = ctl.fail.bind(ctl); ctl.fail = (e, r) => { console.log('tenant fail:', e); return f(e, r); }; }
        const name = endpoint.split('/').pop();
        let status = 200, sent = null;
        const res = { status(s) { status = s; return res; }, send(b) { sent = JSON.parse(JSON.stringify(b)); return res; }, json(b) { sent = JSON.parse(JSON.stringify(b)); return res; } };
        try {
          await ctl[name]({ body: body || {}, headers: { 'x-user-name': 'Test User' }, tenantDbName: db, user: { roles: auth && auth.role, userUuid: auth && auth.uuid } }, res);
        } catch (e) { if (process.env.DBG) console.log('tenant ctl threw', e); throw e; }
        if (process.env.DBG) console.log('tenant', name, status, JSON.stringify(sent).slice(0, 200));
        if (status !== 200) throw new TenantApiError((sent && sent.error && sent.error.message) || 'tenant error', status);
        if (W.tenantShape === 'array') sent.data.result.sections = Object.values(sent.data.result.sections || {});
        return { status, data: sent };
      },
    },
  };
}

function repoStub() {
  class CompanySettingsError extends Error { constructor(m, s, c) { super(m); this.status = s; this.current = c; } }
  const rows = () => W.tenantRows;
  return {
    CompanySettingsError,
    CompanySettingsRepository: {
      list: async () => ({ sections: JSON.parse(JSON.stringify(rows())), migrated_from_template: false }),
      get: async (db, section) => (rows()[section] ? JSON.parse(JSON.stringify(rows()[section])) : null),
      history: async (db, section) => (rows()[section] ? [JSON.parse(JSON.stringify(rows()[section]))] : []),
      save: async (db, section, settings) => ({ section, settings, version: 9 }),
      effective: async () => {
        const settings = {};
        Object.values(rows()).forEach((r) => { settings[r.section] = r.settings; });
        return { source: 'company_settings', settings, greetings: {} };
      },
    },
  };
}

function installShim(roots) {
  const orig = Module._load;
  const REAL = ['/helpers/settingsPrivilege', '/helpers/roleGuard', '/middlewares/CompanySettingsReadGuard', '/middlewares/validator',
    '/validators/AuthValidator', '/middlewares/CompanyPolicyLock', '/middlewares/VoicemailPinPolicy', '/helpers/responseHelper',
    '/BaseController', '/controllers/Tenant/TenantCompanySettingsController', '/utils/request', '/helpers/adminScope',
    '/responses/globalResponse', '/lib/companySection',
    // tenant-api side
    '/controllers/CompanySettingsController', '/helpers/companySettingsSections', '/helpers/companyRuleFlags', '/ResponseModel',
    '/ApiErrors'];
  Module._load = function (request, parent) {
    const from = parent && parent.filename;
    if (!from || !roots.some((r) => from.startsWith(r))) return orig.apply(this, arguments);
    const bare = request.replace(/^node:/, '');
    if (Module.builtinModules.includes(bare)) return orig.apply(this, arguments);
    if (request === 'express') return express;
    if (request === 'joi') return Joi;
    if (request === 'winston') return { __esModule: true, default: { createLogger: () => ({ info() {}, error() {}, warn() {} }), format: permissive('fmt'), transports: { File: class {} , Console: class {} } } };
    if (request.endsWith('/models/User')) return { __esModule: true, default: userModel() };
    if (request.endsWith('/models/DeviceSecurityModel')) return { __esModule: true, default: { findAll: async (o) => { W.deviceWhere.push(o.where); return []; }, destroy: async (o) => { W.deviceWhere.push(o.where); return 0; }, count: async () => 0 } };
    if (request.endsWith('/services/RoleResolverService')) {
      const svc = {
        resolveCaller: async (auth) => { if (W.resolverThrows) throw new Error('resolver down'); const u = Object.values(W.users).find((x) => x.uuid === (auth && auth.uuid)); return { uuid: auth && auth.uuid, systemRole: u ? W.roles[u.uuid] || null : null, status: 'ACTIVE' }; },
        resolveIdentity: async (row) => ({ uuid: row.uuid, systemRole: W.roles[row.uuid] || null, status: 'ACTIVE' }),
        resolveRequestedRole: async () => ({ ok: true, role: null }),
      };
      return { __esModule: true, default: svc };
    }
    if (request.endsWith('/services/CompanyPolicyService')) return { __esModule: true, default: { lockedViolations: async () => [], readPolicy: async () => ({ source: 'none', settings: {} }) } };
    if (request.endsWith('/services/TenantApiService')) return tenantApiStub();
    if (request.endsWith('/repositories/CompanySettingsRepository')) return repoStub();
    if (request.endsWith('/middlewares/AuthMiddleware')) return { __esModule: true, default: authStub };
    if (request.endsWith('/middlewares/PermissionGuard')) return { RequirePermission: passThrough, RequireInScope: passThrough };
    if (request.endsWith('/middlewares/CompanySettingsSectionGuard')) return { RequireCompanySectionPermission: passThrough };
    if (REAL.some((s) => request.endsWith(s))) return orig.apply(this, arguments);
    return permissive(request);
  };
  return () => { Module._load = orig; };
}

function buildApp(dist) {
  const restore = installShim([dist, TENANT]);
  Object.keys(require.cache).filter((k) => k.startsWith(dist) || k.startsWith(TENANT)).forEach((k) => delete require.cache[k]);
  const Auth = require(path.join(dist, 'controllers/AuthController.js')).default;
  const User = require(path.join(dist, 'controllers/UserController.js')).default;
  const { validate } = require(path.join(dist, 'middlewares/validator.js'));
  const V = require(path.join(dist, 'validators/AuthValidator.js'));
  const { catchErrors } = require(path.join(dist, 'helpers/responseHelper.js'));
  const { CompanyPolicyLock } = require(path.join(dist, 'middlewares/CompanyPolicyLock.js'));
  const { VoicemailPinPolicy } = require(path.join(dist, 'middlewares/VoicemailPinPolicy.js'));
  const AuthMw = authStub;
  const settingsRouter = require(path.join(dist, 'routers/TenantRouter/tenantCompanySettings.js')).default;
  const auth = new Auth();
  const user = new User();
  const app = express();
  app.use(express.urlencoded({ limit: '5mb', extended: true }));
  app.use(express.json({ limit: '5mb' }));
  // the three chains exactly as routers/authRoute.js:168,180 and routers/userRoute.js:52 mount them on the host
  app.post('/api/logout', AuthMw, validate(V.logoutValidation), catchErrors(auth.logout.bind(auth)));
  app.post('/api/update-user-setting', validate(V.updateUserSettingValidation), AuthMw, CompanyPolicyLock, VoicemailPinPolicy, catchErrors(auth.updateUserSetting.bind(auth)));
  app.post('/api/user/update/:uuid?', AuthMw, passThrough(), CompanyPolicyLock, VoicemailPinPolicy, catchErrors(user.update.bind(user)));
  app.use('/api/tenant', settingsRouter);
  return { app, restore };
}

async function send(server, url, as, raw, type = 'application/json') {
  const { port } = server.address();
  const r = await fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', headers: { 'content-type': type, 'x-test-user': as }, body: raw });
  let body = null; const text = await r.text(); try { body = JSON.parse(text); } catch (e) { body = text; }
  return { status: r.status, body };
}

const CO = 'co-a', CO2 = 'co-b';
const AGENT = 'aaaaaaaa-0000-4000-8000-000000000001', COLL = 'aaaaaaaa-0000-4000-8000-000000000002';
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000003', MGR = 'aaaaaaaa-0000-4000-8000-000000000004';
const OUT = 'bbbbbbbb-0000-4000-8000-000000000001', FAKEADMIN = 'aaaaaaaa-0000-4000-8000-000000000005', GLOB = 'aaaaaaaa-0000-4000-8000-000000000006';
const SECURITY = { idle_timeout: { enabled: true, seconds: 900 }, provisioning: { scim: { token_hash: 'HASH-SECRET' } }, allowed_domains: ['example.test'], ip_allowlist: { entries: ['203.0.113.7'] } };

function seed(stored) {
  W = makeWorld();
  const mk = (uuid, co, role) => ({ uuid, company_uuid: co, role, settings_raw: JSON.stringify(stored || {}) });
  W.users = { [AGENT]: mk(AGENT, CO, 'AGENT'), [COLL]: mk(COLL, CO, 'AGENT'), [ADMIN]: mk(ADMIN, CO, 'ADMIN'), [MGR]: mk(MGR, CO, 'MANAGER'),
    [OUT]: mk(OUT, CO2, 'AGENT'), [FAKEADMIN]: mk(FAKEADMIN, CO, 'ADMIN'), [GLOB]: mk(GLOB, CO, 'GLOBAL') };
  // FAKEADMIN: the free-text users.role says ADMIN but the resolver says AGENT (a custom role named "ADMIN")
  W.roles = { [AGENT]: 'AGENT', [COLL]: 'AGENT', [ADMIN]: 'ADMIN', [MGR]: 'MANAGER', [OUT]: 'AGENT', [FAKEADMIN]: 'AGENT', [GLOB]: 'AGENT' };
  W.tenantRows = {
    company_security: { section: 'company_security', settings: JSON.parse(JSON.stringify(SECURITY)), version: 3, updated_by: ADMIN, updated_by_name: 'Jo' },
    break_reasons: { section: 'break_reasons', settings: { reasons: ['Lunch'] }, version: 1 },
    desk_phones: { section: 'desk_phones', settings: { admin_password: 'PHONE-SECRET', model: 'x' }, version: 1 },
  };
}
const stored = (uuid) => { const u = W.users[uuid]; try { return JSON.parse(u.settings_raw); } catch (e) { return u.settings_raw; } };
const loggedOut = () => [...new Set(W.deviceWhere.map((w) => w.user_uuid))];

async function withServer(dist, fn) {
  const { app, restore } = buildApp(dist);
  const server = await new Promise((r) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
  const origWarn = console.warn; const warns = []; console.warn = (...a) => warns.push(a.join(' '));
  const origErr = console.error; console.error = process.env.DBG ? origErr : () => {};
  try { await fn(server, warns); } finally { console.warn = origWarn; console.error = origErr; server.close(); restore(); }
}

(async () => {
  const PATCHED = path.join(HERE, 'patched', 'dist');
  const BARE = path.join(HERE, 'bare', 'dist');

  console.log('\n== A. controls on the UNPATCHED host bytes, through the real HTTP stack (proves the harness can see each hole) ==');
  await withServer(BARE, async (s) => {
    seed({ ringtone: 'old' });
    let r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: { admin_scope: { level: 'company' }, ringtone: 'new' } }));
    expect('PASS', 'bare /update-user-setting: agent writes admin_scope (hole open)', [r.status, stored(AGENT).admin_scope], [200, { level: 'company' }]);
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'all', user_uuid: COLL }));
    expect('PASS', "bare /logout: agent ends a colleague's sessions (hole open)", [r.status, loggedOut().includes(COLL)], [200, true]);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/list', AGENT, '{}');
    expect('PASS', 'bare list: agent receives the SCIM token hash (hole open)', r.body && r.body.data.result.sections.company_security.settings.provisioning.scim.token_hash, 'HASH-SECRET');
    r = await send(s, '/api/tenant/user/company-settings/get', AGENT, JSON.stringify({ section: 'company_security' }));
    expect('PASS', 'bare get company_security: agent receives it (hole open)', [r.status, !!(r.body && r.body.data && r.body.data.result.settings.allowed_domains)], [200, true]);
  });

  await withServer(PATCHED, async (s, warns) => {
    console.log('\n== B. D-1 adversarial (patched) ==');
    seed({ ringtone: 'old' });
    let r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: { admin_scope: { level: 'company' }, ringtone: 'new' } }));
    expect('PASS', 'baseline: admin_scope stripped over HTTP, ringtone saved', [r.status, stored(AGENT).admin_scope, stored(AGENT).ringtone], [200, undefined, 'new']);

    const adminScope = require(path.join(PATCHED, 'helpers/adminScope.js'));
    expect('PASS', 'control: the host reader scopeFromSettings DOES read a top-level admin_scope', !!adminScope.scopeFromSettings({ admin_scope: { level: 'company' } }), true);

    seed({ ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: { Admin_Scope: { level: 'company' }, IS_ADMIN: true, 'admin_scope ': { level: 'company' } } }));
    const cv = stored(AGENT);
    expect('GAP', 'case/whitespace variants (Admin_Scope, IS_ADMIN, "admin_scope ") are NOT stripped - stored as sent', [!!cv.Admin_Scope, cv.IS_ADMIN, !!cv['admin_scope ']], [true, true, true]);
    expect('PASS', '... but the host reader ignores them: scopeFromSettings(stored) is null', adminScope.scopeFromSettings(cv), null);

    seed({ ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: { prefs: { admin_scope: { level: 'company' } } } }));
    expect('PASS', 'nested admin_scope is stored nested and the reader ignores it', adminScope.scopeFromSettings(stored(AGENT)), null);

    seed({ ringtone: 'old' }); warns.length = 0;
    r = await send(s, '/api/update-user-setting', AGENT, '{"key":"settings","value":{"__proto__":{"admin_scope":{"level":"company"},"is_admin":true},"ringtone":"new"}}');
    expect('PASS', '__proto__ smuggling via /update-user-setting: nothing privileged reaches the stored blob', [r.status, stored(AGENT).admin_scope, stored(AGENT).is_admin, stored(AGENT).ringtone], [200, undefined, undefined, 'new']);
    expect('GAP', '... and the attempt is NOT logged (stripped list is empty, no settingsPrivilege warn)', warns.filter((w) => /settingsPrivilege/.test(w)).length, 0);
    expect('PASS', '... and Object.prototype is not polluted process-wide', ({}).admin_scope, undefined);

    seed({ ringtone: 'old' });
    r = await send(s, `/api/user/update/${AGENT}`, AGENT, '{"settings":{"__proto__":{"admin_scope":{"level":"company"}},"ringtone":"new"}}');
    expect('PASS', '__proto__ smuggling via /api/user/update: nothing privileged stored', [r.status, stored(AGENT).admin_scope, stored(AGENT).ringtone], [200, undefined, 'new']);

    seed({ ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: { constructor: { prototype: { admin_scope: { level: 'company' } } } } }));
    expect('PASS', 'constructor.prototype key: stored as a plain nested object, reader ignores it', [r.status, adminScope.scopeFromSettings(stored(AGENT))], [200, null]);

    seed({ ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: JSON.stringify({ admin_scope: { level: 'company' }, ringtone: 'new' }) }));
    expect('PASS', 'settings as a JSON STRING: admin_scope stripped, ringtone saved', [r.status, stored(AGENT).admin_scope, stored(AGENT).ringtone], [200, undefined, 'new']);

    seed({ ringtone: 'old', voicemail: { on: true } });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: JSON.stringify(JSON.stringify({ admin_scope: { level: 'company' } })) }));
    expect('PASS', 'double-encoded string: privileged key does not get through', stored(AGENT).admin_scope, undefined);
    expect('GAP', '... but the person\'s own settings are replaced by {} (a malformed save wipes the blob)', stored(AGENT), {});

    seed({ ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, 'key=settings&value[admin_scope][level]=company&value[ringtone]=new', 'application/x-www-form-urlencoded');
    expect('PASS', 'urlencoded body (the host also mounts urlencoded): admin_scope stripped', [r.status, stored(AGENT).admin_scope, stored(AGENT).ringtone], [200, undefined, 'new']);

    seed({ admin_scope: { level: 'company' }, ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'settings', value: { ringtone: 'new' } }));
    expect('GAP', 'a scope ALREADY planted before D-1 (no granted_by) is preserved by every later save', stored(AGENT).admin_scope, { level: 'company' });

    seed({ ringtone: 'old' });
    r = await send(s, '/api/update-user-setting', AGENT, JSON.stringify({ key: 'Settings', value: { admin_scope: { level: 'company' } } }));
    expect('PASS', 'key "Settings" (case variant of the column) is refused by the host validator', r.status, 422);

    console.log('\n== C. logout gate adversarial (patched) ==');
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'all', user_uuid: COLL }));
    expect('PASS', 'baseline: agent -> colleague 403, nobody signed out', [r.status, loggedOut()], [403, []]);
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'all', user_uuid: `  ${AGENT}\t` }));
    expect('PASS', 'own uuid with surrounding whitespace: allowed, acts on self only', [r.status, loggedOut()], [200, [AGENT]]);
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'all', user_uuid: AGENT.toUpperCase() }));
    expect('PASS', 'own uuid in UPPER case: refused 403 (fail closed; a false refusal, not a bypass)', [r.status, loggedOut()], [403, []]);
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'all', user_uuid: COLL.toUpperCase() }));
    expect('PASS', 'colleague uuid in UPPER case by an agent: 403', [r.status, loggedOut()], [403, []]);
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'all', user_uuid: [COLL] }));
    expect('PASS', 'user_uuid as an array: refused by the host validator 422', [r.status, loggedOut()], [422, []]);
    seed({});
    r = await send(s, '/api/logout', AGENT, JSON.stringify({ type: 'single', user_uuid: AGENT, device_securities: ['device-of-colleague'] }));
    expect('PASS', "type single with a colleague's device id but own uuid: the destroy is scoped to the caller", [r.status, loggedOut()], [200, [AGENT]]);
    seed({});
    r = await send(s, '/api/logout', ADMIN, JSON.stringify({ type: 'all', user_uuid: OUT.toUpperCase() }));
    expect('PASS', 'owner -> other company uuid in UPPER case (MySQL ci lookup): 403', [r.status, loggedOut()], [403, []]);
    seed({});
    r = await send(s, '/api/logout', ADMIN, JSON.stringify({ type: 'all', user_uuid: COLL }));
    expect('PASS', 'control: owner -> colleague in own company 200', [r.status, loggedOut()], [200, [COLL]]);
    seed({});
    r = await send(s, '/api/logout', FAKEADMIN, JSON.stringify({ type: 'all', user_uuid: COLL }));
    expect('PASS', 'users.role says ADMIN but the resolver says AGENT: 403 (resolver wins)', [r.status, loggedOut()], [403, []]);
    seed({});
    r = await send(s, '/api/logout', MGR, JSON.stringify({ type: 'all', user_uuid: COLL }));
    expect('PASS', 'manager -> colleague: 403', [r.status, loggedOut()], [403, []]);
    seed({});
    r = await send(s, '/api/logout', GLOB, JSON.stringify({ type: 'all', user_uuid: OUT }));
    expect('GAP', 'users.role = "GLOBAL" (free text, resolver says AGENT) ends sessions in ANOTHER company: 200', [r.status, loggedOut()], [200, [OUT]]);
    seed({}); W.resolverThrows = true;
    r = await send(s, '/api/logout', ADMIN, JSON.stringify({ type: 'all', user_uuid: COLL }));
    expect('PASS', 'resolver throws: 403 (fail closed)', [r.status, loggedOut()], [403, []]);

    console.log('\n== D. read guard adversarial (patched; tenant-api\'s real controller behind it) ==');
    const sec = async (as, section) => send(s, '/api/tenant/user/company-settings/get', as, JSON.stringify({ section }));
    for (const variant of [' company_security', 'company_security\n', 'COMPANY_SECURITY', 'Company_Security', 'company_security\u0000', 'company_security ']) {
      seed({});
      r = await sec(AGENT, variant);
      const leaked = !!(r.body && r.body.data && r.body.data.result && r.body.data.result.settings && r.body.data.result.settings.allowed_domains);
      expect('PASS', `get section ${JSON.stringify(variant)} by an agent: no secret returned (status ${r.status})`, leaked, false);
    }
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/get', AGENT, JSON.stringify({ section: ['company_security'] }));
    expect('PASS', 'section as an array: 403 at the guard', r.status, 403);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/history', AGENT, 'section=company_security', 'application/x-www-form-urlencoded');
    expect('PASS', 'history via urlencoded body: 403', r.status, 403);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/list', AGENT, JSON.stringify({ section: 'company_security' }));
    const ls = r.body.data.result.sections.company_security;
    expect('PASS', 'list with a section in the body: still redacted to idle_timeout', Object.keys(ls.settings), ['idle_timeout']);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/policy', AGENT, '{}');
    expect('PASS', 'policy (real tenant-api shape): company_security reduced to idle_timeout', Object.keys(r.body.data.result.settings.company_security), ['idle_timeout']);
    expect('PASS', 'policy: rules summary carries no secret', JSON.stringify(r.body.data.result.rules || {}).includes('HASH-SECRET'), false);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/list', AGENT, '{}');
    expect('PASS', 'control: desk_phones admin_password still redacted by tenant-api for an agent', JSON.stringify(r.body).includes('PHONE-SECRET'), false);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/list', MGR, '{}');
    expect('GAP', 'a MANAGER (not the owner) receives the full company_security incl. the SCIM token hash', r.body.data.result.sections.company_security.settings.provisioning.scim.token_hash, 'HASH-SECRET');
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/get', MGR, JSON.stringify({ section: 'company_security' }));
    expect('GAP', '... and via get', [r.status, !!r.body.data.result.settings.provisioning], [200, true]);
    seed({}); W.resolverThrows = true;
    r = await send(s, '/api/tenant/user/company-settings/list', ADMIN, '{}');
    expect('PASS', 'resolver throws for the owner: list redacted (fail closed), not a 500', [r.status, Object.keys(r.body.data.result.sections.company_security.settings)], [200, ['idle_timeout']]);
    seed({}); W.resolverThrows = true;
    r = await sec(ADMIN, 'company_security');
    expect('PASS', 'resolver throws for the owner: get company_security 403', r.status, 403);
    seed({}); W.tenantShape = 'array';
    r = await send(s, '/api/tenant/user/company-settings/list', AGENT, '{}');
    expect('GAP', 'if tenant-api ever returns sections as an ARRAY, redaction fails OPEN (secret passes through)', JSON.stringify(r.body).includes('HASH-SECRET'), true);
    seed({});
    W.tenantRows.company_security.settings = JSON.stringify(SECURITY);
    r = await send(s, '/api/tenant/user/company-settings/list', AGENT, '{}');
    expect('PASS', 'company_security stored as a JSON STRING: still redacted', JSON.stringify(r.body).includes('HASH-SECRET'), false);
    seed({});
    r = await send(s, '/api/tenant/user/company-settings/save', AGENT, JSON.stringify({ section: 'COMPANY_SECURITY', settings: {} }));
    expect('PASS', 'save with an upper-case section: never reaches a write (tenant-api refuses a non-admin first)', [r.status >= 400], [true]);
  });

  console.log(`\n${pass} holds, ${gap} gaps demonstrated, ${fail} unexpected`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
